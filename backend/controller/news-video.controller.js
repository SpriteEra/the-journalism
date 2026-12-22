import tryCatch from '../utils/asyncFunction.js';
import ErrorHandler from '../utils/errorHandler.js';
import { queueVideo } from '../service/video/queue.js';
import VideoJob from '../model/video-job.model.js';
import { isOurVideo } from '../service/video/download.js';
import { uploadVideoFromPath } from '../utils/uploadImage.js';

/**
 * POST /admin/news-video (multipart, field "video"). Stores the original so it is usable at once,
 * then queues compression. The request never waits for ffmpeg.
 */
export const uploadNewsVideo = tryCatch(async (req, res) => {
    const file = req.files?.video;
    if (!file?.tempFilePath) throw new ErrorHandler(400, 'Video file is required (field name: video)');
    if (!/^video\//.test(file.mimetype)) throw new ErrorHandler(400, 'Only video files are allowed');
    const uploaded = await uploadVideoFromPath(file.tempFilePath, file.name, file.mimetype);
    const url = uploaded?.url || uploaded?.downloadUrl;
    if (!url) throw new ErrorHandler(502, `Video upload failed: ${uploaded?.message || 'no url returned'}`);
    // if queueing fails the original still works, it is just not compressed
    await queueVideo({ tempFilePath: file.tempFilePath, kind: 'news', owner: req.user._id, rawUrl: url })
        .catch((err) => console.error('Could not queue news video:', err.message));
    res.status(201).json({ success: true, url });
});

const latestJob = (url) => VideoJob.findOne({ kind: 'news', $or: [{ url }, { rawUrl: url }] }).sort({ createdAt: -1 }).lean();

/** status: none (never compressed) | queued | running | done | failed */
const describe = (job) => ({
    success: true,
    status: job?.status || 'none', progress: job?.progress || 0,
    url: job?.status === 'done' ? job.url : '',
    originalSize: job?.originalSize || 0, compressedSize: job?.compressedSize || 0,
});

/** GET /admin/news-video/status?url= */
export const getNewsVideoStatus = tryCatch(async (req, res) => {
    const url = String(req.query.url || '');
    if (!url) throw new ErrorHandler(400, 'url is required');
    res.status(200).json(describe(await latestJob(url)));
});

/** POST /admin/news-video/compress { url } : compress an old or failed video */
export const compressNewsVideo = tryCatch(async (req, res) => {
    const url = String(req.body?.url || '');
    if (!isOurVideo(url)) throw new ErrorHandler(400, 'Only videos from our own storage can be compressed');
    const job = await latestJob(url);
    if (job && job.status !== 'failed') return res.status(200).json(describe(job));   // already queued or done
    const path = new URL(url).pathname;
    const queued = await queueVideo({ tempFilePath: path, kind: 'news', owner: req.user._id, rawUrl: url, copy: false });
    res.status(202).json(describe(queued));
});
