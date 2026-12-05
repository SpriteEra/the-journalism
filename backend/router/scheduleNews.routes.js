import { isAuthenticated, requirePermission } from '../middleware/Authentication.js';
import { P } from '../config/permissions.js';
import {
    createScheduleNews, deleteScheduleNews, getMyScheduleNewsCount, getScheduleNews, getScheduleNewsByReporters, publishScheduleNews,
} from '../controller/news.controller.js';

/**
 * Legacy URLs of the old "schedule news" module. There is no separate schedule collection any more: a scheduled story is a News with
 * status SCHEDULED, so these only forward to the news handlers. New screens should use /create-news (intent: "schedule"), /get-news?status=SCHEDULED,
 * /publish-news, /unschedule-news/:id and /reschedule-news/:id.
 */
export default scheduleNewsRouter;

async function scheduleNewsRouter(app) {
    const need = (...k) => ({ onRequest: [isAuthenticated, requirePermission(...k)] });
    app.post('/create-schedule-news', need(P.NEWS_SCHEDULE), createScheduleNews);
    app.put('/publish-schedule-news', need(P.NEWS_SCHEDULE), publishScheduleNews);
    app.get('/get-schedule-news', need(P.NEWS_SCHEDULE), getScheduleNews);
    app.get('/get-reporter-schedule-news', need(P.NEWS_SCHEDULE), getScheduleNewsByReporters);
    app.post('/get-my-schedule-news-count', need(P.NEWS_SCHEDULE), getMyScheduleNewsCount);
    app.delete('/delete-my-schedule-news/:id', need(P.NEWS_SCHEDULE), deleteScheduleNews);
}
