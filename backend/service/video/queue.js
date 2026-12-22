import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import VideoJob from '../../model/video-job.model.js';
import { useR2 } from '../storage/index.js';
import { newKey, publicUrl } from '../storage/r2.driver.js';

/** Background compression is used with R2. With the old img server the upload works as before. */
export const isAsyncVideo = () => useR2();

/** The final url is known before compression, so the video document can be saved straight away. */
export const reserveVideo = () => {
    const key = newKey('videos', '.mp4');
    return { key, url: publicUrl(key) };
};

/** Keeps a copy of the raw upload (the request's temp file is removed) and queues it. */
export const queueVideo = async ({ videoId, tempFilePath, key, publishOnDone, kind, owner, rawUrl, copy = true }) => {
    const dir = path.resolve(process.env.VIDEO_QUEUE_DIR || 'video-queue');
    await fs.promises.mkdir(dir, { recursive: true });
    const inputPath = path.join(dir, `${videoId || randomUUID()}${path.extname(tempFilePath) || '.mp4'}`);
    if (copy) await fs.promises.copyFile(tempFilePath, inputPath);   // else the worker downloads it
    return VideoJob.create({ videoId, inputPath, key, publishOnDone, kind, owner, rawUrl });
};
