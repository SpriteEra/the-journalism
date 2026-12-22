/**
 * Move img server files to R2 and point MongoDB at the CDN. File names stay the same:
 *   <IMG_URL>/image/news/2025-06-05/a.webp -> <R2_PUBLIC_URL>/news/2025-06-05/a.webp
 *   <IMG_URL>/videos/b.mp4                 -> <R2_PUBLIC_URL>/videos/b.mp4
 *
 *   node scripts/migrate-to-r2.js                      dry run: counts only, changes nothing
 *   node scripts/migrate-to-r2.js --upload             copy files to R2 (safe to repeat)
 *   node scripts/migrate-to-r2.js --rewrite            change urls in MongoDB (only for files already in R2)
 *   node scripts/migrate-to-r2.js --rollback=<file>    put the old urls back
 *
 * env: MONGO_URL, R2_*, R2_PUBLIC_URL=https://cdn.example.com, IMG_URL
 *      IMG_UPLOADS_DIR=/path/to/img/uploads
 *      OLD_IMG_URLS=http://old-host,http://localhost:8000   (other hosts found in old data, optional)
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { S3Client, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { putFile, publicUrl } from '../service/storage/r2.driver.js';

const { EJSON } = mongoose.mongo.BSON;
const args = process.argv.slice(2);
const UPLOAD = args.includes('--upload');
const REWRITE = args.includes('--rewrite');
const ROLLBACK = args.find((a) => a.startsWith('--rollback='))?.split('=')[1];

const need = (k) => { if (!process.env[k]) throw new Error(`${k} is missing in .env`); return process.env[k]; };

const SKIP_DIRS = new Set(['original-videos', 'original', 'temp', 'compressed', 'delete-queue']);
const TYPES = {
    '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml',
    '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.avi': 'video/x-msvideo', '.mkv': 'video/x-matroska',
};

async function* walkFiles(root, dir = '') {
    for (const e of await fs.promises.readdir(path.join(root, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) yield* walkFiles(root, rel); }
        else if (TYPES[path.extname(e.name).toLowerCase()]) yield rel;
    }
}

const listBucket = async () => {
    const s3 = new S3Client({
        region: 'auto', forcePathStyle: true,
        endpoint: process.env.R2_ENDPOINT || `https://${need('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId: need('R2_ACCESS_KEY_ID'), secretAccessKey: need('R2_SECRET_ACCESS_KEY') },
    });
    const found = new Map();
    let token;
    do {
        const page = await s3.send(new ListObjectsV2Command({ Bucket: need('R2_BUCKET'), ContinuationToken: token }));
        for (const o of page.Contents || []) found.set(o.Key, o.Size);
        token = page.NextContinuationToken;
    } while (token);
    return found;
};

const upload = async (inBucket) => {
    const root = path.resolve(need('IMG_UPLOADS_DIR'));
    const todo = [];
    let total = 0;
    for await (const rel of walkFiles(root)) {
        total++;
        const file = path.join(root, rel);
        if (inBucket.get(rel) !== (await fs.promises.stat(file)).size) todo.push({ rel, file });
    }
    console.log(`files: ${total}, not in R2 yet: ${todo.length}`);
    if (!UPLOAD) return;

    let next = 0; let done = 0; let failed = 0;
    await Promise.all(Array.from({ length: 5 }, async () => {
        while (next < todo.length) {
            const { rel, file } = todo[next++];
            try {
                const { size } = await putFile(rel, file, TYPES[path.extname(rel).toLowerCase()]);
                inBucket.set(rel, size);
                if (++done % 100 === 0) console.log(`uploaded ${done}/${todo.length}`);
            } catch (err) { failed++; console.error(`upload failed ${rel}: ${err.message}`); }
        }
    }));
    console.log(`uploaded: ${done}, failed: ${failed}`);
};

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const urlRewriter = (inBucket, stats) => {
    const bases = [process.env.IMG_URL, ...(process.env.OLD_IMG_URLS || '').split(',')]
        .map((b) => (b || '').trim().replace(/\/+$/, '')).filter(Boolean);
    if (!bases.length) throw new Error('IMG_URL is missing in .env');
    // stops at quotes, spaces and < > ) so urls inside HTML / JSON text are found too
    const pattern = new RegExp(`(?:${bases.map(escape).join('|')})/(image|videos)/([^\\s"'<>()?#\\\\]+)(\\?[^\\s"'<>()\\\\]*)?`, 'g');
    return (text) => text.replace(pattern, (old, type, rest) => {
        let name; try { name = decodeURIComponent(rest); } catch { name = rest; }
        const key = type === 'videos' ? `videos/${name}` : name.includes('/') ? name : `images/${name}`;
        if (!inBucket.has(key)) { stats.missing.add(old); return old; }
        stats.urls++;
        return encodeURI(publicUrl(key));
    });
};

/** Finds changed strings anywhere in a document. ObjectIds, Dates etc. are left alone. */
const findChanges = (value, fix, at, out) => {
    if (typeof value === 'string') {
        const next = fix(value);
        if (next !== value) out.push({ at, old: value, next });
    } else if (Array.isArray(value) || (value && Object.getPrototypeOf(value) === Object.prototype)) {
        for (const [k, v] of Object.entries(value)) if (k !== '_id') findChanges(v, fix, at ? `${at}.${k}` : k, out);
    }
    return out;
};

const rewrite = async (db, inBucket) => {
    const stats = { urls: 0, docs: 0, missing: new Set() };
    const fix = urlRewriter(inBucket, stats);
    const backup = `r2-backup-${Date.now()}.jsonl`;

    for (const { name, type } of await db.listCollections().toArray()) {
        if (type === 'view' || name.startsWith('system.') || name === 'videojobs') continue;
        for await (const doc of db.collection(name).find({})) {
            const changes = findChanges(doc, fix, '', []);
            if (!changes.length) continue;
            stats.docs++;
            if (!REWRITE) continue;
            fs.appendFileSync(backup, `${EJSON.stringify({ c: name, id: doc._id, old: Object.fromEntries(changes.map((c) => [c.at, c.old])) }, { relaxed: false })}\n`);
            await db.collection(name).updateOne({ _id: doc._id }, { $set: Object.fromEntries(changes.map((c) => [c.at, c.next])) });
        }
    }

    console.log(`documents ${REWRITE ? 'changed' : 'to change'}: ${stats.docs}, urls: ${stats.urls}, urls with no file in R2: ${stats.missing.size}`);
    if (stats.missing.size) {
        fs.writeFileSync('r2-missing.txt', [...stats.missing].join('\n'));
        console.log('see r2-missing.txt (these were left unchanged)');
    }
    if (!REWRITE) return;

    // uploaded videos now live in R2: record that, so deleting them works
    const videos = db.collection('shortvideos');
    const prefix = publicUrl('');
    for await (const v of videos.find({ sourceType: 'upload', videoUrl: { $regex: `^${escape(prefix)}` } })) {
        await videos.updateOne({ _id: v._id }, { $set: { storageProvider: 'cloudflare-r2', storageKey: decodeURIComponent(v.videoUrl.slice(prefix.length)) } });
    }
    if (stats.docs) console.log(`backup of old urls: ${backup}`);
};

const rollback = async (db, file) => {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    for (const line of lines) {
        const { c, id, old } = EJSON.parse(line);
        await db.collection(c).updateOne({ _id: id }, { $set: old });
    }
    console.log(`restored ${lines.length} documents`);
};

await mongoose.connect(need('MONGO_URL'));
try {
    const { db } = mongoose.connection;
    if (ROLLBACK) await rollback(db, ROLLBACK);
    else {
        need('R2_PUBLIC_URL');
        const inBucket = await listBucket();
        if (!REWRITE) await upload(inBucket);
        if (!UPLOAD) await rewrite(db, inBucket);
    }
} finally {
    await mongoose.disconnect();
}
