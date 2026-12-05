import { isAuthenticated, requireAnyPermission, requirePermission } from "../middleware/Authentication.js";
import { P } from "../config/permissions.js";

import {
    archiveNews, checkNewsSlug, clearFeatured, createNewsByReporter, deleteNewsAdmin, getFeaturedAdmin, getNewsAuthors, getNewsByReporter, getNewsStatusCounts,
    getNewsStatusLog, getSingleNewsReporter, publishArchivedNews, publishNews, rescheduleNews, searchNewsForLinking, unscheduleNews, updateNewsByReporter,
    createScheduleNews, getScheduleNews, getScheduleNewsByReporters, publishScheduleNews, deleteScheduleNews, updateScheduledNews,
} from "../controller/news.controller.js";
import { approveYtNews, createYtNews, deleteYtNews, getNewsYt, getSingleYtNewsAdmin, pinYtNews, updateYtNews } from "../controller/ytnews.controller.js";
import { Createnews, Deletenews, getBreakingNewsAdmin, Updatenews } from "../controller/breaking.news.controller.js";
import { createAdvertisement, deleteAdvertisement, extendExpiryMainAdvertisement, getAdminAdvertisement, getAdminSingleAdvertisement, toggleAdvertisementActive, updateAdvertisement, updateAdvertisementOrder, updateMainExpiredAdvertisement } from "../controller/advertisement.controller.js";
import { promoteGuest, archiveAdminNotification, assignRole, blockUnblockUser, Createuser, getUserDetail, setUserPermissions, deleteAdminNotification, Deleteuser, getAdminNotifications, getAdminNotificationStats, GetUser, getUsers, markAdminNotificationAsRead, markAllAdminNotificationsAsRead, resetPassword, sendOtp, updateTrust, updateUser } from "../controller/admin.controller.js";
import { approveEventNews, createEventNews, deleteEventNews, getEventNewsByReporter, getSingleEventNews, updateEventNews } from "../controller/event.controller.js";
import { createPanchang, deletePanchang, getAllPanchang } from "../controller/panchang.controller.js";
import { getTrashData, getUpdateStack, RestoreTrashedItem, TrashItemDetailViews } from "../controller/trash.controller.js";
import { addPhoto, approveGalleryNews, createGalleryNews, deleteGalleryNews, deletePhoto, getGalleryNewsByReporter, getGalleryNewsSingleByReporter, publishDraftGalleryNews, updateGalleryNews, updatePhoto } from "../controller/gallerynews.controller.js";
import { createGuestReporter, searchCreditReporters } from "../controller/credit.controller.js";
import { approveItem, getReviewCount, getReviewItem, getReviewQueue, rejectItem, resubmitItem } from "../controller/review.controller.js";


const auth = isAuthenticated;
const need = requirePermission;
const anyOf = requireAnyPermission;





















export default adminRoutes;

export async function adminRoutes(app) {
    // news (status workflow: DRAFT > PENDING_REVIEW > APPROVED > SCHEDULED | PUBLISHED > ARCHIVED)
    app.get("/get-news", { onRequest: [auth, anyOf(P.NEWS_VIEW_OWN, P.NEWS_VIEW_ALL)] }, getNewsByReporter);                        // ?status=DRAFT|PENDING_REVIEW|APPROVED|SCHEDULED|PUBLISHED|REJECTED|ARCHIVED
    app.get("/news-status-counts", { onRequest: [auth, anyOf(P.NEWS_VIEW_OWN, P.NEWS_VIEW_ALL)] }, getNewsStatusCounts);
    app.get("/news-status-log/:id", { onRequest: [auth, anyOf(P.NEWS_VIEW_OWN, P.NEWS_VIEW_ALL, P.NEWS_UPDATE_OWN)] }, getNewsStatusLog);
    app.get("/news-slug-check", { onRequest: [auth, anyOf(P.NEWS_CREATE, P.NEWS_UPDATE_OWN, P.NEWS_UPDATE_ANY)] }, checkNewsSlug);  // live "is this URL free?"
    app.get("/featured-news", { onRequest: [auth, need(P.NEWS_FEATURE)] }, getFeaturedAdmin);
    app.delete("/featured-news", { onRequest: [auth, need(P.NEWS_FEATURE)] }, clearFeatured);
    app.get("/news-link-search", { onRequest: [auth, requireAnyPermission(P.NEWS_CREATE, P.NEWS_UPDATE_OWN, P.NEWS_UPDATE_ANY)] }, searchNewsForLinking);
    app.get("/news-authors", { onRequest: [auth, need(P.NEWS_VIEW_ALL)] }, getNewsAuthors);
    app.post("/create-news", { onRequest: [auth, anyOf(P.NEWS_CREATE, P.NEWS_SCHEDULE)] }, createNewsByReporter);                    // body.intent: draft | publish | schedule
    app.post("/update-news", { onRequest: [auth, anyOf(P.NEWS_UPDATE_OWN, P.NEWS_UPDATE_ANY)] }, updateNewsByReporter);                // archived news also needs news.edit_archived (checked inside)
    app.get("/get-single-news", { onRequest: [auth, anyOf(P.NEWS_VIEW_OWN, P.NEWS_VIEW_ALL, P.NEWS_UPDATE_OWN)] }, getSingleNewsReporter);
    app.delete('/delete-news/:id', { onRequest: [auth, anyOf(P.NEWS_DELETE_OWN, P.NEWS_DELETE_ANY)] }, deleteNewsAdmin);
    // workflow actions
    app.put('/publish-news', { onRequest: [auth, anyOf(P.NEWS_PUBLISH, P.NEWS_APPROVE)] }, publishNews);                              // publish now (admin may back-date, checked inside)
    app.put('/archive-news/:id', { onRequest: [auth, need(P.NEWS_PUBLISH)] }, archiveNews);                                           // PUBLISHED | SCHEDULED > ARCHIVED
    app.put('/publish-archived-news/:id', { onRequest: [auth, need(P.NEWS_PUBLISH)] }, publishArchivedNews);                          // ARCHIVED > PUBLISHED, same URL and date
    app.put('/unschedule-news/:id', { onRequest: [auth, need(P.NEWS_SCHEDULE)] }, unscheduleNews);                                    // SCHEDULED > DRAFT
    app.put('/reschedule-news/:id', { onRequest: [auth, need(P.NEWS_SCHEDULE)] }, rescheduleNews);
    // the old "scheduled news" URLs (same handlers underneath, a scheduled story is a News with status SCHEDULED)
    app.get('/get-scheduled-news', { onRequest: [auth, need(P.NEWS_SCHEDULE)] }, getScheduleNews);
    app.post('/create-scheduled-news', { onRequest: [auth, need(P.NEWS_SCHEDULE)] }, createScheduleNews);
    app.post('/update-scheduled-news', { onRequest: [auth, need(P.NEWS_SCHEDULE)] }, updateScheduledNews);
    app.get("/scheduled-news", { onRequest: [auth, need(P.NEWS_SCHEDULE)] }, getScheduleNewsByReporters);
    app.delete("/delete-scheduled-news/:id", { onRequest: [auth, need(P.NEWS_SCHEDULE)] }, deleteScheduleNews);
    app.put('/publish-scheduled-news', { onRequest: [auth, need(P.NEWS_SCHEDULE, P.NEWS_PUBLISH)] }, publishScheduleNews);
    // video news
    app.get('/yt-news', { onRequest: [auth, anyOf(P.YT_CREATE, P.YT_MANAGE_OWN, P.YT_MANAGE_ANY, P.YT_APPROVE)] }, getNewsYt);
    app.post('/create-yt-news', { onRequest: [auth, need(P.YT_CREATE)] }, createYtNews);
    app.patch('/yt-news/:id/approve', { onRequest: [auth, need(P.YT_APPROVE)] }, approveYtNews);
    app.patch('/yt-news/:id/pin', { onRequest: [auth, need(P.YT_CREATE)] }, pinYtNews);
    app.delete('/delete-yt-news/:id', { onRequest: [auth, anyOf(P.YT_MANAGE_OWN, P.YT_MANAGE_ANY)] }, deleteYtNews);   // ownership is checked inside (assertCanManage)
    app.put('/update-yt-news/:id', { onRequest: [auth, anyOf(P.YT_MANAGE_OWN, P.YT_MANAGE_ANY)] }, updateYtNews);
    app.get('/yt-news/:video_id', { onRequest: [auth, anyOf(P.YT_MANAGE_OWN, P.YT_MANAGE_ANY)] }, getSingleYtNewsAdmin);
    // breaking news
    app.get('/get-breaking-news', { onRequest: [auth, need(P.BREAKING_MANAGE)] }, getBreakingNewsAdmin);
    app.post('/add-breaking-news', { onRequest: [auth, need(P.BREAKING_MANAGE)] }, Createnews);
    app.delete('/delete-breaking-news/:id', { onRequest: [auth, need(P.BREAKING_MANAGE)] }, Deletenews);
    app.put('/admin/update-news/:id', { onRequest: [auth, need(P.BREAKING_MANAGE)] }, Updatenews);
    // galleryNews
    app.post('/create-gallery-news', { onRequest: [auth, need(P.GALLERY_CREATE)] }, createGalleryNews);
    app.get('/gallery-news', { onRequest: [auth, anyOf(P.GALLERY_MANAGE_OWN, P.GALLERY_MANAGE_ANY)] }, getGalleryNewsByReporter);
    app.get('/gallery-news/:news_id', { onRequest: [auth, anyOf(P.GALLERY_MANAGE_OWN, P.GALLERY_MANAGE_ANY)] }, getGalleryNewsSingleByReporter);
    app.patch('/gallery-news/:news_id/approve', { onRequest: [auth, need(P.GALLERY_MANAGE_ANY)] }, approveGalleryNews);
    app.put('/update-gallery-news/:news_id', { onRequest: [auth, anyOf(P.GALLERY_MANAGE_OWN, P.GALLERY_MANAGE_ANY)] }, updateGalleryNews);
    app.put('/publish-gallery-news/:news_id', { onRequest: [auth, anyOf(P.GALLERY_MANAGE_OWN, P.GALLERY_MANAGE_ANY)] }, publishDraftGalleryNews);
    app.delete('/delete-gallery-news/:news_id', { onRequest: [auth, anyOf(P.GALLERY_MANAGE_OWN, P.GALLERY_MANAGE_ANY)] }, deleteGalleryNews);
    app.put('/update-photo/:photo_id', { onRequest: [auth, anyOf(P.GALLERY_MANAGE_OWN, P.GALLERY_MANAGE_ANY)] }, updatePhoto);
    app.delete('/delete-photo/:photo_id', { onRequest: [auth, anyOf(P.GALLERY_MANAGE_OWN, P.GALLERY_MANAGE_ANY)] }, deletePhoto);
    app.post('/add-photo', { onRequest: [auth, anyOf(P.GALLERY_MANAGE_OWN, P.GALLERY_MANAGE_ANY)] }, addPhoto);
    // ads
    app.post("/ads/add", { onRequest: [auth, need(P.ADS_MANAGE)] }, createAdvertisement);
    app.get("/get-admin-advertisement", { onRequest: [auth, need(P.ADS_MANAGE)] }, getAdminAdvertisement);
    app.get("/get-advertisement/:id", { onRequest: [auth, need(P.ADS_MANAGE)] }, getAdminSingleAdvertisement);
    app.put("/ads/update/:id", { onRequest: [auth, need(P.ADS_MANAGE)] }, updateAdvertisement);
    app.post("/ads/update-order", { onRequest: [auth, need(P.ADS_MANAGE)] }, updateAdvertisementOrder);
    app.patch("/toggle/:id", { onRequest: [auth, need(P.ADS_MANAGE)] }, toggleAdvertisementActive);
    app.delete("/delete-ads/:id", { onRequest: [auth, need(P.ADS_MANAGE)] }, deleteAdvertisement);
    app.put("/renew-main-expiry/:id", { onRequest: [auth, need(P.ADS_MANAGE)] }, updateMainExpiredAdvertisement);
    app.put("/extend-main-expiry/:id", { onRequest: [auth, need(P.ADS_MANAGE)] }, extendExpiryMainAdvertisement);
    // event news
    app.get('/get-event-news', { onRequest: [auth, anyOf(P.EVENT_MANAGE_OWN, P.EVENT_MANAGE_ANY)] }, getEventNewsByReporter);
    app.post('/create-event-news', { onRequest: [auth, need(P.EVENT_CREATE)] }, createEventNews);
    app.delete('/delete-event-news/:news_id', { onRequest: [auth, need(P.EVENT_MANAGE_ANY)] }, deleteEventNews);
    app.get('/get-single-event-news/:news_id', { onRequest: [auth, anyOf(P.EVENT_MANAGE_OWN, P.EVENT_MANAGE_ANY)] }, getSingleEventNews);
    app.patch('/event-news/:news_id/approve', { onRequest: [auth, need(P.EVENT_MANAGE_ANY)] }, approveEventNews);
    app.put('/update-event-news', { onRequest: [auth, anyOf(P.EVENT_MANAGE_OWN, P.EVENT_MANAGE_ANY)] }, updateEventNews);
    // reporters
    app.get('/reporters', { onRequest: [auth, need(P.USER_VIEW)] }, getUsers);
    app.get('/reporters/:id', { onRequest: [auth, need(P.USER_VIEW)] }, getUserDetail);
    app.patch('/block-unblock', { onRequest: [auth, need(P.USER_BLOCK)] }, blockUnblockUser);
    app.post('/add-reporter', { onRequest: [auth, need(P.USER_CREATE)] }, Createuser);
    app.post('/admin/get-user', { onRequest: [auth, need(P.USER_VIEW)] }, GetUser);
    app.put('/update-reporter', { onRequest: [auth, need(P.USER_UPDATE)] }, updateUser);
    app.patch('/reporters/:id/role', { onRequest: [auth, need(P.USER_ASSIGN_ROLE)] }, assignRole);
    app.put('/reporters/:id/permissions', { onRequest: [auth, need(P.USER_PERMISSIONS)] }, setUserPermissions);
    app.delete('/admin/delete-user', { onRequest: [auth, need(P.USER_DELETE)] }, Deleteuser);
    app.post('/send-otp', { onRequest: [auth, need(P.USER_PASSWORD_RESET)] }, sendOtp);
    app.post('/reset-password', { onRequest: [auth, need(P.USER_PASSWORD_RESET)] }, resetPassword);
    // credit (byline) + guest reporters
    app.get('/credit/reporters', { onRequest: [auth, need(P.CREDIT_GIVE)] }, searchCreditReporters);
    app.post('/credit/guest-reporter', { onRequest: [auth, need(P.GUEST_CREATE)] }, createGuestReporter);       // guest.create only
    app.patch('/guests/:id/promote', { onRequest: [auth, need(P.USER_CREATE)] }, promoteGuest);                  // same permission that creates reporters
    app.patch('/reporters/:email/trust', { onRequest: [auth, need(P.USER_TRUST)] }, updateTrust);
    // panchang
    app.get('/panchang', { onRequest: [auth, need(P.PANCHANG_MANAGE)] }, getAllPanchang);
    app.post('/add-panchang', { onRequest: [auth, need(P.PANCHANG_MANAGE)] }, createPanchang);
    app.delete('/delete-panchang/:id', { onRequest: [auth, need(P.PANCHANG_MANAGE)] }, deletePanchang);
    // trash data
    app.get('/trash', { onRequest: [auth, anyOf(P.TRASH_VIEW_OWN, P.TRASH_VIEW_ALL)] }, getTrashData);
    app.get('/trash/:id', { onRequest: [auth, anyOf(P.TRASH_VIEW_OWN, P.TRASH_VIEW_ALL)] }, TrashItemDetailViews);
    app.delete('/trash-restore/:id', { onRequest: [auth, need(P.TRASH_RESTORE)] }, RestoreTrashedItem);
    // notification
    app.get('/notifications/:userId', { onRequest: [isAuthenticated] }, getAdminNotifications);
    app.patch('/notifications/:notificationId/read', { onRequest: [isAuthenticated] }, markAdminNotificationAsRead);
    app.patch('/notifications/mark-all-read', { onRequest: [isAuthenticated] }, markAllAdminNotificationsAsRead);
    app.get('/notifications/:userId/stats', { onRequest: [isAuthenticated] }, getAdminNotificationStats);
    app.patch('/notifications/:notificationId/archive', { onRequest: [isAuthenticated] }, archiveAdminNotification);
    app.delete('/notifications/:notificationId', { onRequest: [isAuthenticated] }, deleteAdminNotification);
    app.get('/update-stack/:updateStackId', { onRequest: [isAuthenticated] }, getUpdateStack);

    // review queue
    app.get('/review-queue', { onRequest: [auth, anyOf(P.NEWS_APPROVE, P.YT_APPROVE, P.VIDEO_APPROVE, P.LIVE_APPROVE)] }, getReviewQueue);
    app.get('/review/:type/:id', { onRequest: [auth] }, getReviewItem);               // reviewer or author, checked inside
    app.patch('/review/:type/:id/approve', { onRequest: [auth] }, approveItem);       // permission per type, checked inside
    app.patch('/review/:type/:id/reject', { onRequest: [auth] }, rejectItem);
    app.patch('/review/:type/:id/resubmit', { onRequest: [auth] }, resubmitItem);
    app.get('/review-queue/count', { onRequest: [auth, anyOf(P.NEWS_APPROVE, P.YT_APPROVE, P.VIDEO_APPROVE, P.LIVE_APPROVE)] }, getReviewCount);
}
