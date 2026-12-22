import fs from 'node:fs';
import News from '../../model/news.models.js';
import VideoJob from '../../model/video-job.model.js';
import { deleteVideo } from '../../utils/uploadImage.js';
import { isOurVideo } from './download.js';

export const releaseVideo = async (oldUrl, { newUrl = '', newsId } = {}) => {
    if (!oldUrl || oldUrl === newUrl) return;

    const jobs = await VideoJob.find({ kind: 'news', $or: [{ url: oldUrl }, { rawUrl: oldUrl }] }).lean();
    const urls = [...new Set([oldUrl, ...jobs.flatMap((j) => [j.rawUrl, j.url])].filter(Boolean))];
    if (urls.includes(newUrl)) return;                                               // same video, other copy
    if (await News.exists({ _id: { $ne: newsId }, video: { $in: urls } })) return;   // used by another story

    for (const job of jobs) {
        await VideoJob.deleteOne({ _id: job._id });
        if (job.status !== 'running') await fs.promises.rm(job.inputPath, { force: true });
    }
    for (const url of urls.filter(isOurVideo)) await deleteVideo(url);
};