import { isAuthenticated, requireAnyPermission } from '../middleware/Authentication.js';
import { P } from '../config/permissions.js';
import { uploadNewsVideo, getNewsVideoStatus, compressNewsVideo } from '../controller/news-video.controller.js';

const onRequest = [isAuthenticated, requireAnyPermission(P.NEWS_CREATE, P.NEWS_UPDATE_OWN, P.NEWS_UPDATE_ANY)];

export async function newsVideoRouter(app) {
    app.post('/news-video', {
        onRequest,
        config: { upload: { tempFiles: true, maxMb: Number(process.env.MAX_VIDEO_MB) || 300, files: 1 } },
    }, uploadNewsVideo);
    app.get('/news-video/status', { onRequest }, getNewsVideoStatus);
    app.post('/news-video/compress', { onRequest }, compressNewsVideo);
}
