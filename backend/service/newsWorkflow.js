import cron from 'node-cron';
import moment from 'moment-timezone';
import News from '../model/news.models.js';
import User from '../model/user.model.js';
import { stackPush } from '../utils/updateStack.js';
import ErrorHandler from '../utils/errorHandler.js';
import { P } from '../config/permissions.js';
import { assertTransition, flagsFor, logEntry, STATUS_LOG_LIMIT } from '../utils/newsStatus.js';
import { makeSlug } from '../utils/slug.js';
import { newsPath } from '../utils/newsRoute.js';
import { onNewsChanged } from '../utils/newsCache.js';
import { NotificationService } from './NotificationService.js';
import { rolesWithPermission } from './access.service.js';
import { sendNewsNotification } from '../controller/pushnotification.controller.js';
import { slugFilter } from '../utils/slugQuery.js';

const IST = 'Asia/Kolkata';
const GRACE_MS = 60_000;                       // "now" means within a minute of now
const MAX_AHEAD_MS = 365 * 86_400_000;          // nothing is scheduled more than a year ahead

// ═══════════════════════════ who ═══════════════════════════

/**
 * ADMIN ONLY. Deliberately NOT a permission key: a permission can be handed to any role, and the past-date feature must never leave
 * the built-in `admin` role. (Custom roles cannot be named "admin" and cannot receive "*".)
 */
export const isAdmin = (req) => req.user?.role === 'admin' && req.access?.role === 'admin';

export const abilities = (req, news = null) => ({
    publish: req.can(P.NEWS_PUBLISH),
    approve: req.can(P.NEWS_APPROVE),
    schedule: req.can(P.NEWS_SCHEDULE),
    isAdmin: isAdmin(req),
    isOwner: Boolean(news?.author && String(news.author) === String(req.user._id)),
});

// ═══════════════════════════ publish date ═══════════════════════════

const parseWhen = (b) => {
    if (b.publishAt) {
        const d = new Date(b.publishAt);
        if (Number.isNaN(d.getTime())) throw new ErrorHandler(400, 'Invalid publish date');
        return d;
    }
    let pt = b.post_time;                                   // what the schedule form sends: { date: "2026-11-12", time: "09:15 AM" } (IST)
    if (typeof pt === 'string' && pt) { try { pt = JSON.parse(pt); } catch { throw new ErrorHandler(400, 'post_time is not valid JSON'); } }
    if (!pt?.date || !pt?.time) return null;
    const m = moment.tz(`${pt.date} ${pt.time}`, ['YYYY-MM-DD hh:mm A', 'YYYY-MM-DD HH:mm'], IST);
    if (!m.isValid()) throw new ErrorHandler(400, 'Invalid schedule date or time');
    return m.toDate();
};

export const hasWhen = (b) => Boolean(b.publishAt || (b.post_time && (typeof b.post_time === 'string' ? b.post_time.includes('date') : b.post_time.date)));

/**
 * The publish date the editor asked for.
 *   FUTURE     later than now             -> scheduled (anybody with news.schedule)
 *   NOW        within a minute of now     -> published now
 *   BACKDATED  in the past                -> ADMIN ONLY, and only with backdate:true (a second, deliberate confirmation)
 * @returns {null | { mode: 'FUTURE'|'NOW'|'BACKDATED', publishAt: Date }}
 */
export const resolveWhen = (req, b, now = new Date()) => {
    const at = parseWhen(b);
    if (!at) return null;
    const diff = at.getTime() - now.getTime();
    if (diff > MAX_AHEAD_MS) throw new ErrorHandler(400, 'A story cannot be scheduled more than a year ahead');
    if (diff > GRACE_MS) return { mode: 'FUTURE', publishAt: at };
    if (diff >= -GRACE_MS) return { mode: 'NOW', publishAt: now };

    // in the past
    if (!isAdmin(req)) throw new ErrorHandler(400, 'Schedule time must be in the future');
    if (at < new Date('2000-01-01')) throw new ErrorHandler(400, 'That date is too far in the past');
    if (!(b.backdate === true || b.backdate === 'true')) {
        const err = new ErrorHandler(400, 'This date is in the past. Confirm to publish the story now with that date.');
        err.data = { code: 'BACKDATE_CONFIRM', publishAt: at };
        throw err;
    }
    return { mode: 'BACKDATED', publishAt: at };
};

// ═══════════════════════════ URL (slug) ═══════════════════════════

/** a story that has ever been live keeps its URL forever (old rows without firstPublishedAt are caught by their status) */
export const hasBeenPublished = (n) => Boolean(n?.firstPublishedAt) || n?.status === 'PUBLISHED' || n?.status === 'ARCHIVED';

export const assertUrlEditable = (news) => {
    if (hasBeenPublished(news)) throw new ErrorHandler(409, 'The URL is locked because this story has already been published');
};

export const assertSlugEditable = (req, news) => {
    if (!hasBeenPublished(news)) return;
    if (news.status !== 'PUBLISHED' || !req.can(P.NEWS_EDIT_SLUG))
        throw new ErrorHandler(409, 'You cannot change the URL of this story');
};

export const nextSlugHistory = (news, newSlug) => [
    ...(news.slugHistory || []).filter((s) => s !== newSlug && s !== news.slug),
    ...(news.slug ? [news.slug] : []),
];

export const ensureSlugFree = async (slug, excludeId) => {
    const taken = await News.exists({ ...slugFilter(slug), ...(excludeId ? { _id: { $ne: excludeId } } : {}) });
    if (taken) throw new ErrorHandler(409, 'This URL is already used by another story');
};

/** reporter typed a slug (Hindi is translated like titles are) -> a clean latin slug */
export const normalizeSlug = async (input) => {
    let s = String(input ?? '').trim();
    if (!s) return '';
    if (/[^\x00-\x7F]/.test(s)) s = await makeSlug(s);
    s = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120).replace(/-+$/, '');
    if (s.length < 3) throw new ErrorHandler(400, 'The URL must have at least 3 letters or digits');
    return s;
};

// export const ensureSlugFree = async (slug, excludeId) => {
//     const taken = await News.exists({ slug, ...(excludeId ? { _id: { $ne: excludeId } } : {}) });
//     if (taken) throw new ErrorHandler(409, 'This URL is already used by another story');
// };


/**
 * Atomic status change. The update only matches while the story still has the status we read, so two people (or a person and the
 * scheduler) can never both win: the loser gets a 409 and nothing is written twice. `__v` is bumped so a stale edit form cannot save over it.
 *
 * @param {object} o
 * @param {*}      o.id           _id of the story
 * @param {string} o.to           target status
 * @param {string} o.action       LOG_ACTIONS entry
 * @param {object} [o.by]         user document (omit with system:true)
 * @param {Date}   [o.publishAt]  publish date to store (SCHEDULED / PUBLISHED). Omitted on PUBLISHED = keep the stored one (archive -> publish)
 * @param {object} [o.set]        extra fields ($set), e.g. approved_by, rejected_reason
 * @param {object} [o.metadata]   stored on the log entry
 * @returns the updated story (lean, with the new status)
 */
export const transitionNews = async ({ id, to, action, by = null, system = false, note = '', metadata = {}, publishAt, set = {}, unset = [] }) => {
    const cur = await News.findOne({ _id: id }).select('status publishAt post_time firstPublishedAt author update_stack title isDeleted').lean();
    if (!cur || cur.isDeleted) throw new ErrorHandler(404, 'News not found');
    assertTransition(cur.status, to);

    const now = new Date();
    const $set = { status: to, ...flagsFor(to), ...set };
    const $unset = Object.fromEntries(unset.map((k) => [k, '']));
    const $min = {};

    if (to === 'PUBLISHED' || to === 'ARCHIVED') {
        const at = publishAt || cur.publishAt || cur.post_time || now;      // archive -> publish keeps the original date: nothing jumps back to the top
        $set.publishAt = at;
        $set.post_time = at;
    } else if (to === 'SCHEDULED' || (to === 'PENDING_REVIEW' && publishAt)) {
        $set.publishAt = publishAt;
    } else if (to === 'DRAFT') {
        $unset.publishAt = '';
    }
    if (to === 'PUBLISHED') {
        $min.firstPublishedAt = now;                                         // set once, never moves
        Object.assign($unset, { archivedAt: '', archivedBy: '' });
        $set.archiveReason = '';
    }
    if (to === 'ARCHIVED') {
        Object.assign($set, { archivedAt: now, archivedBy: by?._id ?? null, 'featured.isFeatured': false });
    }
    for (const k of Object.keys($unset)) delete $set[k];                     // a key can only be in one operator

    const update = {
        $set,
        $inc: { __v: 1 },
        $push: { statusLog: { $each: [logEntry({ action, from: cur.status, to, by: by?._id, system, note, metadata })], $slice: -STATUS_LOG_LIMIT } },
        ...(Object.keys($unset).length ? { $unset } : {}),
        ...(Object.keys($min).length ? { $min } : {}),
    };
    const news = await News.findOneAndUpdate({ _id: id, status: cur.status, isDeleted: false }, update, { new: true }).lean();
    if (!news) throw new ErrorHandler(409, 'This story was changed by someone else a moment ago. Reload it and try again');

    // the reporter's counter follows "is live": +1 when it goes live, -1 when it stops being live (archive)
    const delta = (to === 'PUBLISHED' ? 1 : 0) - (cur.status === 'PUBLISHED' ? 1 : 0);
    if (delta) await User.updateOne({ _id: news.author }, { $inc: { 'account_info.total_news': delta } }).catch((e) => console.error('[news] counter failed:', e.message));

    stackPush(cur.update_stack, by?._id, `${cur.status} -> ${to}${note ? `: ${note}` : ''}${system ? ' (automatic)' : ''}`);
    onNewsChanged();
    return { ...news, _from: cur.status, _firstTime: !cur.firstPublishedAt };
};

/** pushes a log entry without changing the status (edits, schedule edits) */
export const logOnly = (id, entry) => News.updateOne(
    { _id: id },
    { $push: { statusLog: { $each: [logEntry(entry)], $slice: -STATUS_LOG_LIMIT } } },
).catch(() => { });

// ═══════════════════════════ after it went live ═══════════════════════════

const approverRoles = () => rolesWithPermission(P.NEWS_APPROVE);

/** background work after a story went live. Never throws, never delays the response. */
export const afterLive = (news, { actor = null, system = false } = {}) => {
    (async () => {
        try {
            const firstTime = news._firstTime !== false;
            const link = `/dashboard/news/${news.news_id}`;
            if (system) {
                // the scheduler published it: tell the author and the editors
                if (news.author) {
                    await NotificationService.sendNewsNotification({ title: news.title, updatedBy: 'System' }, 'newsUpdated', {
                        targetIds: [news.author], title: 'Scheduled news published', body: `"${news.title}" is now live`, link,
                    });
                }
                await NotificationService.sendNewsNotification({ title: news.title, author: 'System' }, 'newsAdded', {
                    title: 'Scheduled news published', body: `"${news.title}" is now live`, link,
                    targetRole: await approverRoles(), excludeIds: news.author ? [news.author] : [],
                });
            } else if (firstTime) {
                await NotificationService.sendNewsNotification({ title: news.title, author: actor?.username }, 'newsAdded', {
                    body: `"${news.title}" Published`, link, title: 'New News Added',
                    targetRole: await approverRoles(), excludeIds: actor ? [actor._id] : [],
                });
            }
            if (firstTime && news.sendNotification) await sendNewsNotification({ ...news, url: newsPath(news) });
        } catch (err) { console.error('[news] after-publish job failed:', err); }
    })();
};

// ═══════════════════════════ scheduler ═══════════════════════════

/** is a scheduled story still complete enough to go live? (a category / tag may have been removed since it was scheduled) */
const complete = (s) => Boolean(s.category?.length && s.tags?.length && s.banner && s.title);

/**
 * Publishes every SCHEDULED story whose time has come. Safe to run on several servers at once (each story is claimed atomically) and safe
 * to run late (a restart or a missed minute just catches up). The stored publishAt stays as the publish date: the story shows the time
 * the editor chose, not the second the scheduler noticed it.
 */
export const publishDueNews = async (limit = 200) => {
    const due = await News.find({ status: 'SCHEDULED', publishAt: { $lte: new Date() }, isDeleted: false })
        .sort({ publishAt: 1 }).limit(limit)
        .select('_id category tags banner title publishAt').lean();                 // index sched_due: only SCHEDULED documents are in it

    const result = { due: due.length, published: 0, bounced: 0, skipped: 0 };
    for (const s of due) {
        try {
            if (!complete(s)) {
                await transitionNews({ id: s._id, to: 'DRAFT', action: 'UNSCHEDULED', system: true, note: 'Scheduled time reached but the story is incomplete (category, tag or banner missing)' });
                result.bounced += 1;
                continue;
            }
            const news = await transitionNews({ id: s._id, to: 'PUBLISHED', action: 'PUBLISHED', system: true, publishAt: s.publishAt, note: 'Scheduled time reached' });
            result.published += 1;
            afterLive(news, { system: true });
        } catch (err) {
            if (err.statusCode === 409 || err.statusCode === 404) result.skipped += 1;     // somebody else got it first / it was deleted
            else console.error('[news-scheduler] failed for', String(s._id), err);
        }
    }
    return result;
};

let running = false;
/** call once at boot (index.js). Every minute: the query touches a tiny partial index, so this costs almost nothing. */
export const startNewsScheduler = () => {
    const tick = async () => {
        if (running) return;                          // never overlap with the previous run
        running = true;
        try {
            const r = await publishDueNews();
            if (r.published || r.bounced) console.log(`[news-scheduler] published ${r.published}, sent back to draft ${r.bounced}`);
        } catch (err) { console.error('[news-scheduler] run failed:', err); }
        finally { running = false; }
    };
    cron.schedule('* * * * *', tick, { timezone: IST });
    tick();                                           // catch up right after a restart
};

// ═══════════════════════════ review: approve / reject / resubmit ═══════════════════════════

const blocksOf = (c) => (Array.isArray(c) ? c[0]?.blocks : c?.blocks);

/** a story may only go live (or be scheduled / submitted) when it is complete. Reads the STORED story. */
export const assertReadyToGoLive = (n) => {
    const missing = [];
    if (!n.title) missing.push('title');
    if (!n.description) missing.push('description');
    if (!blocksOf(n.content)?.length) missing.push('content');
    if (!n.tags?.length) missing.push('tags');
    if (!n.banner) missing.push('banner image');
    if (!n.category?.length && !n.state?.length) missing.push('category or state');
    if (n.isVideo && !String(n.video || '').trim()) missing.push('video');
    if (missing.length) throw new ErrorHandler(400, `The story is not complete yet. Missing: ${missing.join(', ')}`);
};

const READY_FIELDS = 'status publishAt author title description content tags banner category state isVideo video isDeleted update_stack firstPublishedAt';
const loadStory = async (id) => {
    const n = await News.findOne({ _id: id }).select(READY_FIELDS).lean();
    if (!n || n.isDeleted) throw new ErrorHandler(404, 'News not found');
    return n;
};
const CLEAR_REJECTION = { rejected_reason: '', rejected_by: null, rejected_at: null };

/**
 * PENDING_REVIEW -> APPROVED -> SCHEDULED | PUBLISHED, in two atomic steps (so the log shows both facts).
 *  - stored publishAt still in the future  -> SCHEDULED at that time
 *  - stored publishAt already passed / none -> PUBLISHED now  (a non-admin can never publish with a past date)
 *  - hold:true                              -> stays APPROVED, somebody with news.publish decides later
 * The approver can never be the author.
 */
export const approveStory = async ({ id, req, hold = false, note = '' }) => {
    const cur = await loadStory(id);
    if (cur.status !== 'PENDING_REVIEW') throw new ErrorHandler(400, 'Nothing to approve here');
    if (String(cur.author) === String(req.user._id)) throw new ErrorHandler(403, 'You cannot approve your own item. Ask another approver');
    assertReadyToGoLive(cur);

    const approved = await transitionNews({
        id, to: 'APPROVED', action: 'APPROVED', by: req.user, note,
        set: { approved_by: req.user._id, approved_at: new Date(), ...CLEAR_REJECTION },
    });
    if (hold) return approved;

    const future = cur.publishAt && cur.publishAt.getTime() > Date.now() + GRACE_MS;
    if (future) return transitionNews({ id, to: 'SCHEDULED', action: 'SCHEDULED', by: req.user, publishAt: cur.publishAt, note: 'Approved, scheduled' });
    return transitionNews({ id, to: 'PUBLISHED', action: 'PUBLISHED', by: req.user, publishAt: new Date(), note: 'Approved and published' });
};

/** APPROVED (held) / DRAFT / SCHEDULED -> PUBLISHED now. `at` is only used for an admin's back-dated publish. */
export const publishStoryNow = async ({ id, req, at = null, note = '' }) => {
    const cur = await loadStory(id);
    const can = abilities(req, cur);
    if (cur.status === 'PENDING_REVIEW' && can.approve && !can.isOwner) return approveStory({ id, req, note });
    if (!can.publish) throw new ErrorHandler(403, 'Missing permission: news.publish');
    if (!['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'SCHEDULED', 'ARCHIVED'].includes(cur.status)) throw new ErrorHandler(409, `A ${cur.status} story cannot be published`);
    assertReadyToGoLive(cur);
    const fromArchive = cur.status === 'ARCHIVED';
    return transitionNews({
        id, to: 'PUBLISHED', by: req.user, note, ...(at ? { publishAt: at, metadata: { backdated: true } } : fromArchive ? {} : { publishAt: new Date() }),
        action: fromArchive ? 'RESTORED' : 'PUBLISHED',
        set: { ...CLEAR_REJECTION, ...(fromArchive ? {} : { approved_by: null, approved_at: null }) },
    });
};

export const rejectStory = async ({ id, req, reason }) => {
    const cur = await loadStory(id);
    if (cur.status !== 'PENDING_REVIEW') throw new ErrorHandler(400, 'Nothing to reject here');
    return transitionNews({
        id, to: 'REJECTED', action: 'REJECTED', by: req.user, note: reason,
        set: { approved_by: null, approved_at: null, rejected_reason: reason, rejected_by: req.user._id, rejected_at: new Date() },
    });
};

export const resubmitStory = async ({ id, req, note = '' }) => {
    const cur = await loadStory(id);
    if (cur.status !== 'REJECTED') throw new ErrorHandler(400, 'Only a rejected item can be sent for approval again');
    assertReadyToGoLive(cur);
    return transitionNews({ id, to: 'PENDING_REVIEW', action: 'SUBMITTED_FOR_REVIEW', by: req.user, note, set: CLEAR_REJECTION });
};
