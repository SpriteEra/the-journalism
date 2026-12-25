import fs from 'node:fs';
import VideoJob from '../../model/video-job.model.js';
import ShortVideo from '../../model/short-video.model.js';
import { onNewsChanged } from '../../utils/newsCache.js';
import { putFile } from '../storage/r2.driver.js';
import { compressVideo } from './compress.js';
import { downloadVideo } from './download.js';
import { uploadVideoFromPath, deleteVideo } from '../../utils/uploadImage.js';
import News from '../../model/news.models.js';

const POLL_MS = 5000;
const HEARTBEAT_MS = 30_000;
const STALE_MS = 3 * 60_000;       // a running job with no heartbeat (crash / restart) is picked up again
const MAX_ATTEMPTS = 3;

const claim = () => VideoJob.findOneAndUpdate(
    { $or: [{ status: 'queued' }, { status: 'running', lockedAt: { $lt: new Date(Date.now() - STALE_MS) } }] },
    { $set: { status: 'running', lockedAt: new Date() }, $inc: { attempts: 1 } },
    { sort: { createdAt: 1 }, new: true },
);

const finish = async (job, status, error = '') => {
    await VideoJob.updateOne({ _id: job._id }, { status, error });
    await fs.promises.rm(job.inputPath, { force: true });
};

const fail = async (job, message) => {
    if (job.kind !== 'news') await ShortVideo.updateOne({ _id: job.videoId }, { processing: 'failed' });
    await finish(job, 'failed', message);
};

const run = async (job) => {
    if (job.attempts > MAX_ATTEMPTS) return fail(job, 'Too many attempts');
    if (job.kind !== 'news' && !await ShortVideo.exists({ _id: job.videoId, isDeleted: false })) return finish(job, 'done', 'Video was deleted');

    const output = `${job.inputPath}.out.mp4`;
    const heartbeat = setInterval(() => VideoJob.updateOne({ _id: job._id }, { lockedAt: new Date() }).catch(() => { }), HEARTBEAT_MS);
    try {
        // "compress later" jobs have no local file yet: fetch it here, not inside the API request
        if (job.kind === 'news' && !fs.existsSync(job.inputPath)) await downloadVideo(job.rawUrl, job.inputPath);
        let saved = 0;
        await compressVideo(job.inputPath, output, (progress) => {
            if (progress < saved + 2) return;       // don't write to the database on every ffmpeg tick
            saved = progress;
            VideoJob.updateOne({ _id: job._id }, { progress }).catch(() => { });
        });
        if (job.kind === 'news') {
            const originalSize = (await fs.promises.stat(job.inputPath)).size;
            const compressedSize = (await fs.promises.stat(output)).size;

            // NEW: the new file is not smaller, so keep the old video
            if (compressedSize >= originalSize && job.rawUrl) {
                await VideoJob.updateOne({ _id: job._id }, {
                    url: job.rawUrl, progress: 100,
                    originalSize, compressedSize: originalSize,
                    cleaned: true,   // stops the old video being deleted later
                });
                return await finish(job, 'done');
            }

            const uploaded = await uploadVideoFromPath(output, 'news-video.mp4', 'video/mp4');   // R2 or the img server
            const url = uploaded?.url || uploaded?.downloadUrl;
            if (!url) throw new Error(uploaded?.message || 'Video storage returned no url');
            // removed or replaced while compressing: don't keep the new file
            if (!await VideoJob.exists({ _id: job._id })) {
                await deleteVideo(url);
                return await finish(job, 'done');
            }

            await VideoJob.updateOne({ _id: job._id }, {
                url, progress: 100, originalSize, compressedSize,
            });
            return await finish(job, 'done');
        }
        const { size } = await putFile(job.key, output, 'video/mp4');
        await ShortVideo.updateOne({ _id: job.videoId }, { processing: 'ready', size, mimeType: 'video/mp4' });
        if (job.publishOnDone) {
            await ShortVideo.updateOne({ _id: job.videoId, isDeleted: false, draft: false }, { isPublished: true, publishedAt: new Date() });
            onNewsChanged();
        }
        await finish(job, 'done');
    } catch (err) {
        console.error(`Video job ${job._id} failed (attempt ${job.attempts}):`, err.message);
        if (job.attempts >= MAX_ATTEMPTS) await fail(job, err.message);
        else await VideoJob.updateOne({ _id: job._id }, { status: 'queued', error: err.message });
    } finally {
        clearInterval(heartbeat);
        await fs.promises.rm(output, { force: true });
    }
};

const KEEP_ORIGINAL_MS = 7 * 24 * 60 * 60_000;   // an open editor may still save the original url

/**
 * Points news at the compressed file. Runs repeatedly, so a story saved AFTER compression
 * (the editor still holds the original url) is corrected too.
 */
const swapNewsVideos = async () => {
    const jobs = await VideoJob.find({ kind: 'news', status: 'done', cleaned: false }).lean();
    for (const job of jobs) {
        if (!job.rawUrl || !job.url) continue;
        const { modifiedCount } = await News.updateMany({ video: job.rawUrl }, { video: job.url });
        if (modifiedCount) onNewsChanged();
        if (Date.now() - new Date(job.createdAt) > KEEP_ORIGINAL_MS) {
            await deleteVideo(job.rawUrl);
            await VideoJob.updateOne({ _id: job._id }, { cleaned: true });
        }
    }
};

let started = false;

/** One video at a time per process. */
export const startVideoWorker = () => {
    if (started) return;
    started = true;
    const tick = async () => {
        let job = null;
        try {
            await swapNewsVideos();
            job = await claim();
            if (job) await run(job);
        } catch (err) {
            console.error('Video worker error:', err.message);
        }
        setTimeout(tick, job ? 1000 : POLL_MS);
    };
    tick();
};
