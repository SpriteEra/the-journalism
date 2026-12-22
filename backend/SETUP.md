# R2 storage + background video compression

## 1. Copy the new files into `server/`
    utils/uploadImage.js            (replaces yours; same exports)
    service/storage/index.js
    service/storage/img.driver.js   (your old img code, moved)
    service/storage/r2.driver.js
    service/video/{queue,compress,worker}.js
    model/video-job.model.js
    worker.js                       (only for a separate process)

## 2. Install
    pnpm add @aws-sdk/client-s3 sharp
    sudo apt install ffmpeg         # on the server
Add `video-queue/` to `.gitignore` (and to nodemon ignore).

## 3. `.env`
Development, using img (as today):

    STORAGE_DRIVER=img
    IMG_URL=http://localhost:8000

Development, using an R2 dev bucket (needed to test the worker):

    STORAGE_DRIVER=r2
    R2_ACCOUNT_ID=...
    R2_ACCESS_KEY_ID=...            # a token limited to the dev bucket
    R2_SECRET_ACCESS_KEY=...
    R2_BUCKET=news-dev
    R2_PUBLIC_URL=https://pub-xxxx.r2.dev     # production: https://cdn.example.com
    VIDEO_WORKER_INLINE=true

Production: the same keys with the production bucket, its token and custom domain.
Keep IMG_URL there until old files are migrated, so they can still be deleted.

Optional (defaults shown):

    FFMPEG_THREADS=1
    FFMPEG_NICE=10                  # higher = lower priority
    MAX_IMAGE_WIDTH=1600
    VIDEO_QUEUE_DIR=video-queue

## 4. Edits for you to make

### `index.js`
    import { startVideoWorker } from './service/video/worker.js';
    // under "background jobs"
    if (process.env.VIDEO_WORKER_INLINE === 'true') startVideoWorker();

### `model/short-video.model.js` (inside the schema)
    processing: { type: String, enum: ['', 'processing', 'ready', 'failed'], default: '' },

### `controller/short-video.controller.js`

**a) Imports** (the first line also fixes a current bug: onNewsChanged is used but never imported)

    import { onNewsChanged } from '../utils/newsCache.js';
    import { isAsyncVideo, reserveVideo, queueVideo } from '../service/video/queue.js';

**b) In `uploadShortVideo`, replace the `const uploaded = ...` line**

    const queued = filePath && isAsyncVideo() ? reserveVideo() : null;
    const uploaded = queued ? { url: queued.url, key: queued.key, provider: 'cloudflare-r2' }
        : filePath ? await uploadVideoFromPath(filePath, file.name, file.mimetype) : { success: false };

**c) Same function: replace from `await doc.save();` through `if (publishNow) onNewsChanged();`**

    if (queued) Object.assign(doc, { processing: 'processing', isPublished: false, publishedAt: undefined });

    await doc.save();
    if (queued) {
        try { await queueVideo({ videoId: doc._id, tempFilePath: filePath, key: queued.key, publishOnDone: publishNow }); }
        catch (e) { await doc.deleteOne(); throw e; }
    }

    const message = queued ? 'Video uploaded, processing now' : publishNow ? 'Video published' : 'Video saved';
    res.status(201).json({ success: true, message, video: doc });
    if (publishNow && !queued) onNewsChanged();

**d) In `updateShortVideo`, just above `const changes = [];`**

    if (v.processing && v.processing !== 'ready' && (b.approve !== undefined || b.draft !== undefined)) {
        throw new ErrorHandler(409, v.processing === 'failed' ? 'Video processing failed. Delete it and upload again.' : 'Video is still processing. Try again shortly.');
    }

### `controller/trash.controller.js` (optional, replaces the TODO for uploaded videos)
    if (video.videoUrl && video.sourceType === 'upload') await deleteVideo(video.videoUrl);
and add `deleteVideo` to the import from `../utils/uploadImage.js`.

## 5. Running the worker separately (optional)
Set VIDEO_WORKER_INLINE=false and run `node worker.js` on the SAME machine as the API.
For a hard CPU limit, run it under systemd with `CPUQuota=100%`, or Docker with `--cpus=1`.
With separate processes, set REDIS_URL so the worker can clear the API's cache.

## 6. Before removing img
- `?w=` / `?q=` resizing does not work on R2 urls. Check your frontend.
- Make sure the admin panel no longer calls img directly (VITE_IMAGE_SERVER_DOMAIN).
- Move old files to R2 and rewrite their urls in MongoDB, including urls inside article bodies.
- Then set STORAGE_DRIVER=r2 everywhere and remove img.driver.js and its uses.

## 7. Migrate old files (cdn.example.com)
1. In Cloudflare: R2 > production bucket > Settings > Custom Domains > add cdn.example.com.
2. Production `.env`: STORAGE_DRIVER=r2, R2_PUBLIC_URL=https://cdn.example.com. Restart, so new uploads go to R2.
3. Run the script where it can read img's `uploads` folder (same machine, or a copy of the folder):

       IMG_URL=https://current-img-host            # exactly as saved in MongoDB
       IMG_UPLOADS_DIR=/path/to/img/uploads
       OLD_IMG_URLS=                               # other old hosts, comma separated

4. Back up first, then run in order:

       mongodump --uri="$MONGO_URL"
       node scripts/migrate-to-r2.js               # dry run (before uploading, urls show as "no file in R2")
       node scripts/migrate-to-r2.js --upload
       node scripts/migrate-to-r2.js               # now check the counts again
       node scripts/migrate-to-r2.js --rewrite     # at a quiet time
   Undo: node scripts/migrate-to-r2.js --rollback=r2-backup-....jsonl

5. Restart the API (clears caches). Add cdn.example.com to the frontend's allowed image hosts
   (Next.js: images.remotePatterns). Check pages before switching img off.
