/**
 * One-time move to the status workflow.
 *
 *   node scripts/migrate-news-status.js                      dry run: counts only, writes nothing
 *   node scripts/migrate-news-status.js --apply              1) status + publishAt + firstPublishedAt for every existing news
 *                                                            2) every document of the old schedule collection becomes a News
 *   node scripts/migrate-news-status.js --apply --retire-legacy   ...and renames the old schedule collection (kept as a backup, never deleted)
 *   node scripts/migrate-news-status.js --indexes            prints which indexes would be created / dropped
 *   node scripts/migrate-news-status.js --indexes --apply    builds the new indexes and drops the old ones (run off-peak, see notes)
 *
 * Safe to run again: step 1 only touches news that have no status yet; step 2 skips a scheduled story that already exists as a News.
 * Step 1 runs on the database server (an update pipeline), so it does not pull millions of documents into Node.
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import News from '../model/news.models.js';
import UpdateStack from '../model/updatedstack.model.js';
import { flagsFor } from '../utils/newsStatus.js';
import { makeNewsSlug, pickPrimary } from '../utils/newsRoute.js';

const APPLY = process.argv.includes('--apply');
const RETIRE = process.argv.includes('--retire-legacy');
const INDEXES = process.argv.includes('--indexes');

await mongoose.connect(process.env.MONGO_URL);
console.log(`\n${APPLY ? 'APPLY' : 'DRY RUN'} - database: ${mongoose.connection.name}\n`);

// ───────────────────────── indexes ─────────────────────────
if (INDEXES) {
    const diff = await News.diffIndexes();
    console.log('indexes to create:', diff.toCreate.map((i) => i.name || JSON.stringify(i.key ?? i)).join(', ') || '-');
    console.log('indexes to drop  :', diff.toDrop.join(', ') || '-');
    if (APPLY) {
        // Big collection: the build runs in the background on the server and reads stay available. Do it when the site is quiet.
        await News.syncIndexes();
        console.log('indexes synced.');
    } else console.log('\nRun again with --indexes --apply to build / drop them.');
    await mongoose.disconnect();
    process.exit(0);
}

// ───────────────────────── 1. status for every existing news ─────────────────────────
// legacy flags -> status
//   need_approval                         -> PENDING_REVIEW
//   isPublished and not a draft           -> PUBLISHED
//   draft with a rejection                -> REJECTED
//   draft                                 -> DRAFT
//   nothing set but it was live once      -> ARCHIVED   (unpublished stories: hidden, edit-only from now on)
//   nothing set and never live            -> DRAFT
const STATUS_EXPR = {
    $switch: {
        branches: [
            { case: { $eq: ['$need_approval', true] }, then: 'PENDING_REVIEW' },
            { case: { $and: [{ $eq: ['$isPublished', true] }, { $ne: ['$draft', true] }] }, then: 'PUBLISHED' },
            { case: { $and: [{ $eq: ['$draft', true] }, { $ne: [{ $ifNull: ['$rejected_at', null] }, null] }] }, then: 'REJECTED' },
            { case: { $eq: ['$draft', true] }, then: 'DRAFT' },
            { case: { $ne: [{ $ifNull: ['$post_time', null] }, null] }, then: 'ARCHIVED' },
        ],
        default: 'DRAFT',
    },
};
const NO_STATUS = { status: { $exists: false } };

const buckets = await News.collection.aggregate([{ $match: NO_STATUS }, { $group: { _id: STATUS_EXPR, n: { $sum: 1 } } }, { $sort: { n: -1 } }]).toArray();
console.log('step 1 - news without a status:');
for (const b of buckets) console.log(`   ${String(b._id).padEnd(15)} ${b.n}`);
if (!buckets.length) console.log('   (none, already migrated)');

if (APPLY && buckets.length) {
    const live = { $in: ['$status', ['PUBLISHED', 'ARCHIVED']] };
    const res = await News.collection.updateMany(NO_STATUS, [
        { $set: { status: STATUS_EXPR } },
        {
            $set: {
                // the publish date of a live story IS its post_time; firstPublishedAt locks its URL for good
                publishAt: { $cond: [live, { $ifNull: ['$post_time', '$createdAt'] }, '$$REMOVE'] },
                firstPublishedAt: { $cond: [live, { $ifNull: ['$post_time', '$createdAt'] }, '$$REMOVE'] },
                post_time: { $cond: [live, { $ifNull: ['$post_time', '$createdAt'] }, '$post_time'] },
                statusLog: [],
                draft: { $in: ['$status', ['DRAFT', 'REJECTED']] },
                isPublished: { $eq: ['$status', 'PUBLISHED'] },
                need_approval: { $eq: ['$status', 'PENDING_REVIEW'] },
            },
        },
    ]);
    console.log(`   updated ${res.modifiedCount}`);
}

// ───────────────────────── 2. the old schedule collection -> News ─────────────────────────
const legacyName = (await mongoose.connection.db.listCollections({ name: 'schedulenews' }).toArray())[0]?.name;
if (!legacyName) {
    console.log('\nstep 2 - no old schedule collection found, nothing to move.');
} else {
    const legacy = mongoose.connection.db.collection(legacyName);
    const total = await legacy.countDocuments({});
    console.log(`\nstep 2 - ${total} documents in the old schedule collection`);

    let moved = 0; let skipped = 0; let failed = 0;
    for await (const s of legacy.find({})) {
        try {
            if (await News.exists({ $or: [{ _id: s._id }, { news_id: s.news_id }] })) { skipped += 1; continue; }

            const status = s.draft ? 'DRAFT' : s.need_approval ? 'PENDING_REVIEW' : 'SCHEDULED';
            let primaryRoute;
            try {
                primaryRoute = await pickPrimary({
                    input: s.primaryRoute?.ref ? { kind: s.primaryRoute.kind, id: String(s.primaryRoute.ref) } : undefined,
                    categoryIds: s.category || [], subCategoryIds: s.subCategory || [], stateIds: s.state || [],
                });
            } catch { primaryRoute = await pickPrimary({ categoryIds: s.category || [], subCategoryIds: s.subCategory || [], stateIds: s.state || [] }).catch(() => undefined); }
            const related = s.relatedIds?.length ? await News.find({ news_id: { $in: s.relatedIds } }).select('_id').lean() : [];

            const stackId = new mongoose.Types.ObjectId();
            const doc = {
                _id: s._id,                                                    // same id: nothing that pointed at the scheduled story breaks
                news_id: s.news_id, title: s.title, banner: s.banner, ...(s.bannerMedia ? { bannerMedia: s.bannerMedia } : {}),
                description: s.description, content: s.content ?? [],
                category: s.category || [], subCategory: s.subCategory || [], state: s.state || [], district: s.district || [],
                location: s.location || '', tags: s.tags || [], aiGeneratedTags: s.aiGeneratedTags || [], keywords: s.keywords || { hi: [], en: [] },
                seo: s.seo || {}, slug: await makeNewsSlug(s.title), ...(primaryRoute ? { primaryRoute } : {}),
                relatedNews: related.map((r) => r._id), author: s.author, ...(s.credit ? { credit: s.credit } : {}),
                sendNotification: Boolean(s.sendNotification), imageRef: s.imageRef || '', ref_reporter: s.ref_reporter || '',
                is_literature: Boolean(s.is_literature), isVideo: Boolean(s.isVideo), video: s.video || '',
                status, ...flagsFor(status), isDeleted: false,
                ...(s.publishAt && status !== 'DRAFT' ? { publishAt: s.publishAt } : {}),
                contentUpdatedAt: s.updatedAt || new Date(), update_stack: stackId,
                activity: { total_likes: 0, total_comments: 0, total_reads: 0, total_today_count: 0 },
                statusLog: [{ action: 'CREATED', fromStatus: null, toStatus: status, performedBy: s.author, performedByType: 'SYSTEM', performedAt: new Date(), note: 'Moved from the old schedule collection', metadata: {} }],
                createdAt: s.createdAt, updatedAt: s.updatedAt, __v: 0,
            };
            if (APPLY) {
                await UpdateStack.create({ _id: stackId, relatedId: s._id, type: 'News', updates: [{ updatedBy: s.author, updatedByModel: 'User', updatedAt: new Date(), description: `Moved from the old schedule collection (${status})` }] });
                await News.collection.insertOne(doc);              // raw insert: keeps createdAt / updatedAt, no hooks needed (flags are set above)
            }
            moved += 1;
        } catch (err) { failed += 1; console.error(`   FAILED ${s.news_id}: ${err.message}`); }
    }
    console.log(`   ${APPLY ? 'moved' : 'would move'} ${moved}, already there ${skipped}, failed ${failed}`);

    if (APPLY && RETIRE && !failed) {
        const to = `schedulenews_migrated_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
        await legacy.rename(to);
        console.log(`   old collection renamed to "${to}" (kept as a backup, delete it yourself when you are happy)`);
    } else if (APPLY && RETIRE) console.log('   not renamed: some documents failed, fix them and run again');
}

if (!APPLY) console.log('\nNothing was written. Run again with --apply to write the changes.');
else console.log('\nDone. Now run:  node scripts/migrate-news-status.js --indexes   (then --indexes --apply)');
await mongoose.disconnect();
