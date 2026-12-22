import News from "../model/news.models.js";
import tryCatch from "../utils/asyncFunction.js";
import ErrorHandler from "../utils/errorHandler.js";
import { readMediaInput } from '../utils/mediaRef.js';
import User from "../model/user.model.js";
import { sendNewsNotification, } from "./pushnotification.controller.js";
import { deleteImage, uploadImage } from "../utils/uploadImage.js";
import UpdateStack from "../model/updatedstack.model.js";
import { NotificationService } from "../service/NotificationService.js";
import Trash from "../model/trash.model.js";
import moment from "moment-timezone";
import mongoose from "mongoose";
import Category from "../model/category.model.js";
import State from "../model/state.model.js";
import District from "../model/district.model.js";
import { sanitizeSeo, } from "../utils/seo.js";
import { cached, setPublicCache } from "../utils/cache.js";
import { makeSlug } from "../utils/slug.js";
import { P } from "../config/permissions.js";
import { assertOwnOrAny, assertPermission } from "../middleware/Authentication.js";
import { rolesWithPermission } from "../service/access.service.js";
import { buildTaxonomyFilter, escapeRegex, findTaxonomyByName, lookupTaxonomy, resolveNewsTaxonomy } from "../utils/newsTaxonomy.js";
import { parseTagInput, resolveNewsTags } from "../utils/newsTags.js";
import { onNewsChanged } from "../utils/newsCache.js";
import { keywordClauses, parseKeywords, sameKeywords } from "../utils/newsKeywords.js";
import { currentFeatured, parseFeatured, prepareFeature, unfeatureOthers } from "../utils/featured.js";
import { parseRelatedIds, resolveRelated } from "../utils/relatedNews.js";
import { makeNewsSlug, newsPath, parsePrimaryInput, pickPrimary } from "../utils/newsRoute.js";
import HomeSection from "../model/homesection.model.js";
import { resolveFilter } from "./homesection.controller.js";
import { attachPrimaryName } from "../utils/primaryRoutes.js";
import { notifyApprovers } from "../utils/approval.js";
import { NEWS_STATUS, decideStatus, logEntry } from "../utils/newsStatus.js";
import {
    abilities, afterLive, assertSlugEditable, assertUrlEditable, ensureSlugFree, hasBeenPublished, hasWhen, isAdmin, nextSlugHistory, normalizeSlug,
    publishStoryNow, resolveWhen, transitionNews,
} from "../service/newsWorkflow.js";
import { slugFilter } from "../utils/slugQuery.js";
import { releaseVideo } from "../service/video/release.js";

const PUBLIC_Q = { draft: false, isPublished: true, isDeleted: false };
const CARD_FIELDS = 'news_id slug primaryRoute.slug title description location post_time banner isVideo -_id author credit';

/** One story -> the card shape the website uses */
const toCard = (n) => ({
    id: n.news_id,
    title: n.title,
    description: n.description || '',
    image: n.banner || '',
    href: newsPath(n),                 // /{section}/news/{slug}
    isVideo: Boolean(n.isVideo),
    location: n.location || '',
    publishedAt: n.post_time,
    author: n.author,
    credit: n.credit,
});


const toCards = (rows) => rows.map(toCard);
const clampInt = (v, def, min, max) => Math.min(Math.max(parseInt(v) || def, min), max);
const toBool = (v) => v === true || v === 'true';
const sameIds = (a = [], b = []) => JSON.stringify([...a].map(String).sort()) === JSON.stringify([...b].map(String).sort());
const pick = (obj, ...keys) => { for (const k of keys) if (obj?.[k] !== undefined) return obj[k]; return undefined; };

/** JSON coming from multipart forms. A broken payload is the client's fault (400), not a server crash. */
const parseBodyJSON = (raw, label, fallback) => {
    if (raw === undefined || raw === null || raw === '') return fallback;
    if (typeof raw !== 'string') return raw;
    try { return JSON.parse(raw); } catch { throw new ErrorHandler(400, `${label} is not valid JSON`); }
};
const cleanStrings = (list) => [...new Set((Array.isArray(list) ? list : []).map((t) => String(t ?? '').trim()).filter(Boolean))];
const contentBlocks = (content) => (Array.isArray(content) ? content[0]?.blocks : content?.blocks);

/** credit = a user id. undefined = not sent (leave as is), null = remove the credit. Only a real user can be credited. */
const resolveCredit = async (raw) => {
    if (raw === undefined) return undefined;
    const id = String(raw ?? '').trim();
    if (!id || id === 'null') return null;
    if (!mongoose.Types.ObjectId.isValid(id)) throw new ErrorHandler(400, 'credit is not a valid user');
    if (!(await User.exists({ _id: id, isDeleted: { $ne: true } }))) throw new ErrorHandler(404, 'The credited user was not found');
    return id;
};

/** Query-string arrays can arrive as `state`, `state[]` or "a,b". */
const queryList = (q, key) => pick(q, key, `${key}[]`);

/** Card lists for the home page etc. share the same "latest published" shape. */
const latestFor = async (filter, limit) =>
    toCards(await News.find({ ...PUBLIC_Q, ...filter }).sort({ post_time: -1 }).limit(limit).select(CARD_FIELDS).lean());

/** Populates the four taxonomy arrays with just what a UI needs to show chips. */
const TAXONOMY_POPULATE = [
    { path: 'category', select: 'name slug' },
    { path: 'subCategory', select: 'name slug parent' },
    { path: 'state', select: 'state slug displayName' },
    { path: 'district', select: 'district slug displayName state' },
    { path: 'tags', select: 'title slug' },
];

export function generateNanoId(length = 5) {
    let result = '';
    for (let i = 0; i < length; i++) {
        result += Math.floor(Math.random() * 10); // Generates a random digit between 0 and 9
    }
    return result;
}

// Function to format the current date as YYYYMMDD
export function getCurrentDate() {
    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}${month}${day}`;
}

/**
 * Home page sections = the active top-level categories flagged `showOnHome` (ordered by `order`).
 * If none is flagged yet, the first 15 active categories are used, so the page is never empty.
 * Each section carries the latest 8 published news of that category (sub-category news always also carries its parent category).
 */

const HOME_ITEMS = 5;
export const getHomeNews = tryCatch(async (req, res) => {
    const data = await cached('home:sections', 60, async () => {
        const configured = await HomeSection.find({ isActive: true }).sort({ order: 1 }).lean();

        // 1) admin-arranged sections (drag order from the "Home page sections" screen)
        if (configured.length) {
            const rows = await Promise.all(configured.map(async (s) => {
                const target = await resolveFilter(s);            // { name, slug, filter } or null if category/state/district is gone or inactive
                if (!target) return null;
                const news = await latestFor(target.filter, HOME_ITEMS);
                if (!news.length) return null;
                return {
                    title: target.slug || s.kind,                 // same field the frontend already reads
                    name: s.title || target.name,
                    slug: target.slug,
                    id: s.ref,
                    kind: s.kind,
                    data: news,
                };
            }));
            return rows.filter(Boolean);                          // Promise.all keeps the saved order
        }

        // 2) nothing configured yet: old behaviour
        let cats = await Category.find({ isDeleted: false, isActive: true, parent: null, showOnHome: true }).sort({ order: 1, name: 1 }).select('name slug').lean();
        if (!cats.length) cats = await Category.find({ isDeleted: false, isActive: true, parent: null }).sort({ order: 1, name: 1 }).limit(15).select('name slug').lean();
        const rows = await Promise.all(cats.map(async (c) => ({ c, data: await latestFor({ category: c._id }, HOME_ITEMS) })));
        return rows.filter((r) => r.data.length).map(({ c, data: news }) => ({ title: c.slug, name: c.name, slug: c.slug, id: c._id, kind: 'category', data: news }));
    }, { stale: 120 });

    setPublicCache(res, 60);
    res.status(200).json(data);
});

/** Literature = news flagged is_literature, grouped by their (top-level) category. */
export const getLiteratureNews = tryCatch(async (req, res) => {
    const data = await cached('home:literature', 60, async () => {
        const ids = await News.distinct('category', { ...PUBLIC_Q, is_literature: true });
        const cats = await Category.find({ _id: { $in: ids }, isDeleted: false, isActive: true }).sort({ order: 1, name: 1 }).select('name slug').lean();
        const rows = await Promise.all(cats.map(async (c) => ({ c, data: await latestFor({ category: c._id, is_literature: true }, 8) })));
        return rows.filter((r) => r.data.length).map(({ c, data: news }) => ({ title: c.slug, name: c.name, slug: c.slug, id: c._id, data: news }));
    }, { stale: 120 });
    setPublicCache(res, 60);
    res.status(200).json(data);
});

/**
 * POST /news/get-news-query
 * body: { page, limit, category, subCategory, state, district, tags, location, iscount }
 * category / subCategory / state / district accept id, slug or an array of them.
 * (`news_section_type` is still read as a category slug list so an older frontend keeps working.)
 */
export const getNewses = tryCatch(async (req, res) => {
    const body = req.body || {};
    const page = clampInt(body.page, 1, 1, 100000);
    const limit = clampInt(body.limit, 5, 1, 50);
    const { filter, empty } = await buildTaxonomyFilter({
        category: body.category ?? body.news_section_type,
        subCategory: body.subCategory, state: body.state, district: body.district,
        tag: body.tags ?? body.tag,                       // tag id | slug | title (or an array of them)
    });
    if (empty) return res.status(200).json(body.iscount ? { news: [], total: 0 } : []);

    const query = { ...PUBLIC_Q, ...filter };
    if (body.location) query.location = String(body.location).trim().toLowerCase();

    const BYLINE_FIELDS = 'fullName about designation profile profileUrl username';

    const [rows, total] = await Promise.all([
        News.find(query)
            .sort({ post_time: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .populate('author', BYLINE_FIELDS)
            .populate('credit', BYLINE_FIELDS)            // the credited reporter / guest reporter
            .select(CARD_FIELDS)
            .lean(),
        body.iscount ? News.countDocuments(query) : Promise.resolve(undefined),
    ]);
    const news = toCards(rows);
    return res.status(200).json(body.iscount ? { news, total } : news);
});

const FEATURED_SELECT = 'news_id slug primaryRoute.kind primaryRoute.ref primaryRoute.slug primaryRoute.name title description banner post_time featured isVideo author -_id ';

/** GET /api/v1/featured -the ONE story for the top of the site: the featured story while its time lasts, otherwise the latest story. */
export const getFeaturedPublic = tryCatch(async (req, res) => {
    const data = await cached('home:featured', 30, async () => {
        const now = new Date();

        let doc = await News.findOne({ ...PUBLIC_Q, 'featured.isFeatured': true, 'featured.until': { $gt: now } })
            .sort({ 'featured.startedAt': -1 })
            .select(FEATURED_SELECT)
            .populate('author', 'fullName')
            .lean();


        let isFallback = false;
        if (!doc) {
            isFallback = true;
            doc = await News.findOne(PUBLIC_Q)
                .sort({ post_time: -1, _id: -1 })
                .select(FEATURED_SELECT)
                .populate('author', 'fullName')
                .lean();
        }
        await attachPrimaryName(doc);

        return { news: doc || null, isFallback, until: isFallback ? null : doc.featured.until };
    });
    setPublicCache(res, 30);
    return res.status(200).json({ success: true, ...data });
});

/** GET /admin/featured-news -what is featured right now (for the "replace it?" question and the dashboard). */
export const getFeaturedAdmin = tryCatch(async (req, res) => {
    const current = await currentFeatured();
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ success: true, current: current ? { news_id: current.news_id, title: current.title, banner: current.banner, until: current.featured?.until, startedAt: current.featured?.startedAt } : null });
});

/** DELETE /admin/featured-news -take the story off the top now (the latest story takes its place). */
export const clearFeatured = tryCatch(async (req, res) => {
    const r = await News.updateMany({ 'featured.isFeatured': true }, { $set: { 'featured.isFeatured': false } });
    onNewsChanged();
    return res.status(200).json({ success: true, cleared: r.modifiedCount });
});

export const fetchOnlyToday = tryCatch(async (req, res, next) => {
    // Get start & end of today in IST
    const startOfDayIST = moment().tz("Asia/Kolkata").startOf("day").toDate();
    const endOfDayIST = moment().tz("Asia/Kolkata").endOf("day").toDate();

    const todayNews = await News.find({
        post_time: { $gte: startOfDayIST, $lte: endOfDayIST },
        isPublished: true,
        isDeleted: false,
    })
        .sort({ post_time: -1 })
        .select("news_id title banner -_id"); // latest first

    res.json(
        todayNews,
    );
});

/**
 * GET /news/fetch-state-news?state=<slug | id | name>
 * State + every district of that state (from the State / District collections) that has published news.
 */
export const fetchStateNewsDistrictWise = tryCatch(async (req, res) => {
    const state = await lookupTaxonomy('state', req.query.state);
    if (!state) return res.status(404).json({ success: false, message: 'State not found' });

    const data = await cached(`home:state:${state._id}`, 60, async () => {
        const stateName = state.displayName || state.state;
        const [stateNews, districtIds] = await Promise.all([
            latestFor({ state: state._id }, 5),
            News.distinct('district', { ...PUBLIC_Q, state: state._id }),
        ]);
        const districts = await District.find({ _id: { $in: districtIds }, state: state._id, isActive: true }).sort({ order: 1, district: 1 }).select('district slug displayName').lean();

        const rows = await Promise.all(districts.map(async (d) => ({ d, news: await latestFor({ district: d._id }, 5) })));
        return [
            { label: stateName, slug: state.slug, id: state._id, data: stateNews },
            ...rows.map(({ d, news }) => ({ label: d.displayName || d.district, slug: d.slug, id: d._id, data: news })),
        ];
    }, { stale: 120 });
    setPublicCache(res, 60);
    return res.status(200).json({ success: true, data });
});

/** GET /news/fetch-all-state-news -latest 5 for every active state that has news. */
export const findStateNews = tryCatch(async (req, res) => {
    const data = await cached('home:all-states', 60, async () => {
        const states = await State.find({ isActive: true }).sort({ order: 1, state: 1 }).select('state slug displayName').lean();
        const rows = await Promise.all(states.map(async (s) => ({ s, news: await latestFor({ state: s._id }, 5) })));
        return rows.filter((r) => r.news.length).map(({ s, news }) => ({ state: s.displayName || s.state, slug: s.slug, id: s._id, data: news }));
    }, { stale: 120 });
    setPublicCache(res, 60);
    return res.status(200).json(data);
});

/** GET /news/search-news?search=&page=&limit=  – title, location and the NAMES of tags / categories / states / districts */
// ड़ / ढ़ / क़ ... can be stored as one character or as letter + nukta; accept both
const NUKTA = { '\u0915\u093C': '\u0958', '\u0916\u093C': '\u0959', '\u0917\u093C': '\u095A', '\u091C\u093C': '\u095B', '\u0921\u093C': '\u095C', '\u0922\u093C': '\u095D', '\u092B\u093C': '\u095E', '\u092F\u093C': '\u095F' };

export const getNewsInfiniteScroll = tryCatch(async (req, res, next) => {
    const { news_id } = req.params;
    const { excludeIds = "", is_literature = false } = req.query;

    const SCROLL_TOTAL_LIMIT = 10;
    const SCROLL_BATCH_SIZE = 3;

    // excludeIds = every news_id already shown to this reader on this page, sent fresh by the client on every call.
    const excludeArr = String(excludeIds).split(',').map((id) => id.trim()).filter(Boolean);
    if (!excludeArr.includes(news_id)) excludeArr.push(news_id);

    const alreadySent = excludeArr.length - 1;            // don't count the article itself
    const remaining = SCROLL_TOTAL_LIMIT - alreadySent;
    if (remaining <= 0) return res.status(200).json({ news: [], hasMore: false });

    const limit = Math.min(SCROLL_BATCH_SIZE, remaining);
    const currentNews = await News.findOne({ news_id }).select('tags category subCategory').lean();
    if (!currentNews) return next(new ErrorHandler(404, "News not found"));

    const baseQuery = { ...PUBLIC_Q, is_literature: toBool(is_literature), news_id: { $nin: excludeArr } };

    // Pass 1: same tags / category / sub-category as the article being read
    let results = [];
    const relOr = [];
    if (currentNews.tags?.length) relOr.push({ tags: { $in: currentNews.tags } });
    if (currentNews.category?.length) relOr.push({ category: { $in: currentNews.category } });
    if (currentNews.subCategory?.length) relOr.push({ subCategory: { $in: currentNews.subCategory } });
    if (relOr.length) {
        results = await News.find({ ...baseQuery, $or: relOr }).sort({ post_time: -1 }).limit(limit).select(CARD_FIELDS).lean();
    }

    // Pass 2: fill whatever's left from the general recent pool
    if (results.length < limit) {
        const pickedIds = results.map((n) => n.news_id);
        const fill = await News.find({ ...baseQuery, news_id: { $nin: [...excludeArr, ...pickedIds] } })
            .sort({ post_time: -1 }).limit(limit - results.length).select(CARD_FIELDS).lean();
        results = [...results, ...fill];
    }

    const totalSent = alreadySent + results.length;
    return res.status(200).json({ news: results, hasMore: results.length === limit && totalSent < SCROLL_TOTAL_LIMIT });
});

export const getNewsXMLData = tryCatch(async (req, res, next) => {
    // Fetch the news articles from your database
    const news = await News.find({
        draft: false, isPublished: true,
        isDeleted: false
    })
        .sort({ post_time: -1 })
        .select('news_id slug primaryRoute.slug title post_time createdAt updatedAt contentUpdatedAt -_id')
        .limit(1000)
        .exec();

    return res.status(200).json(news)
});


export const getGoogleNewsXMLData = tryCatch(async (req, res, next) => {
    try {

        // Google News only considers articles published in the last 48 hours
        const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);

        const news = await News.find({
            isPublished: true, isDeleted: false,
            post_time: { $gte: twoDaysAgo },                       // the publish date (index pub_time), not the day it was written
        })
            .sort({ post_time: -1 })
            .select('news_id slug primaryRoute.slug title post_time createdAt updatedAt contentUpdatedAt -_id')
            .limit(1000)
            .exec();

        return res.status(200).json(news);
    } catch (error) {
        console.log(error)
    }
});


// ═══════════════════════════ admin / reporter side ═══════════════════════════
//
// Status is the single source of truth (see utils/newsStatus.js). A save is: parse -> decideStatus() -> validate -> write.
// Everything that moves a story between statuses on its own (archive, publish now, unschedule, approve ...) goes through
// service/newsWorkflow.js transitionNews(), which is atomic and logged.

/** Everything a create / update request needs, parsed + validated once. */
const readNewsBody = (b) => ({
    title: String(b.title ?? '').trim(),
    description: b.description === undefined ? undefined : String(b.description ?? '').trim(),
    content: b.content === undefined ? undefined : parseBodyJSON(b.content, 'content', []),
    aiGeneratedTags: b.aiGeneratedTags === undefined ? undefined : cleanStrings(parseBodyJSON(b.aiGeneratedTags, 'aiGeneratedTags', [])),
    location: b.location === undefined ? undefined : String(b.location ?? '').trim().toLowerCase(),
    keywords: parseKeywords(b.keywords),
});

/** `tags` = anything with a length (parsed tag items / ids): only the count matters here, tags are created later. */
const assertPublishable = ({ description, content, tags, hasBanner, isVideo, video }) => {
    if (!description) throw new ErrorHandler(400, 'You must provide some description for the news');
    if (!contentBlocks(content)?.length) throw new ErrorHandler(400, 'You must provide some content for the news');
    if (!tags?.length) throw new ErrorHandler(400, 'You must provide tags for the news');
    if (!hasBanner) throw new ErrorHandler(400, 'You must provide banner image for the news');
    if (isVideo && !String(video || '').trim()) throw new ErrorHandler(400, 'You must provide video for the news');
};

const stackPush = (id, userId, description) => id && UpdateStack.updateOne(
    { _id: id },
    { $push: { updates: { updatedBy: userId, updatedByModel: 'User', updatedAt: new Date(), description } } },
).catch(() => { });

/** Names of every active role that can approve news (used to notify the right people). */
const approverRoles = () => rolesWithPermission(P.NEWS_APPROVE);

/** two people saved the same story: the second one gets a clear 409 instead of overwriting the first */
const saveNews = async (news, opts) => {
    try { return await news.save(opts); } catch (e) {
        if (e.name === 'VersionError') throw new ErrorHandler(409, 'Someone else changed this story while you were editing. Reload it and apply your changes again');
        throw e;
    }
};

// ───────────────────────── what does the person want? ─────────────────────────
const INTENTS = { draft: 'draft', save_draft: 'draft', publish: 'publish', submit: 'publish', schedule: 'schedule', save: 'save' };

/**
 * Preferred: send `intent: "draft" | "publish" | "schedule" | "save"`.
 * An older form that only sends `draft` / `post_time` still works:
 *   draft=true -> draft        publish date sent -> schedule
 *   a draft / rejected story saved with draft=false -> publish (or submit for review)
 *   anything else -> save (keep the status; a scheduled story is never published by a plain save)
 */
const readIntent = (b, cur) => {
    const raw = String(b.intent ?? b.action ?? '').trim().toLowerCase();
    if (raw) {
        if (!INTENTS[raw]) throw new ErrorHandler(400, 'intent must be draft, publish, schedule or save');
        return INTENTS[raw];
    }
    if (toBool(b.draft)) return 'draft';
    if (hasWhen(b)) return 'schedule';
    if (!cur || cur.status === 'DRAFT' || cur.status === 'REJECTED') return 'publish';
    return 'save';
};

const initialLog = (by, d) => {
    const log = [logEntry({ action: 'CREATED', to: 'DRAFT', by })];
    if (d.to !== 'DRAFT') log.push(logEntry({ action: d.action, from: 'DRAFT', to: d.to, by, note: d.note || '', metadata: d.publishAt ? { publishAt: d.publishAt, ...(d.backdated ? { backdated: true } : {}) } : {} }));
    return log;
};

/** sets everything a status change needs on the document (the hook derives the legacy flags and post_time) and returns the log entries */
const applyDecision = (news, d, { req, now }) => {
    const from = news.status; const to = d.to; const by = req.user._id;
    const entries = [];
    const clearApproval = () => Object.assign(news, { approved_by: null, approved_at: null, rejected_reason: '', rejected_by: null, rejected_at: null });
    const approving = from === 'PENDING_REVIEW' && (to === 'PUBLISHED' || to === 'SCHEDULED');

    if (to !== from) news.status = to;
    if (to === 'PUBLISHED' && from !== 'PUBLISHED') {
        news.publishAt = d.publishAt || news.publishAt || now;              // archive -> publish keeps the original date
        if (!news.firstPublishedAt) news.firstPublishedAt = now;            // from now on the URL is locked
        Object.assign(news, { archivedAt: undefined, archivedBy: undefined, archiveReason: '' });
    }
    if (to === 'SCHEDULED' && d.publishAt) news.publishAt = d.publishAt;
    if (to === 'PENDING_REVIEW' && d.publishAt) news.publishAt = d.publishAt;
    if (to === 'DRAFT') news.publishAt = undefined;

    if (approving) Object.assign(news, { approved_by: by, approved_at: now, rejected_reason: '', rejected_by: null, rejected_at: null });
    else if (to === 'DRAFT' || (to === 'PENDING_REVIEW' && from !== 'PENDING_REVIEW') || (to === 'PUBLISHED' && from !== 'ARCHIVED')) clearApproval();

    const meta = d.publishAt ? { publishAt: d.publishAt, ...(d.backdated ? { backdated: true } : {}) } : {};
    if (approving) {
        entries.push(logEntry({ action: 'APPROVED', from: 'PENDING_REVIEW', to: 'APPROVED', by }));
        entries.push(logEntry({ action: to, from: 'APPROVED', to, by, note: d.note || '', metadata: meta }));
    } else if (to !== from) {
        entries.push(logEntry({ action: d.action, from, to, by, note: d.note || '', metadata: meta }));
    } else if (to === 'SCHEDULED' && d.publishAt && +d.publishAt !== +(news.publishAt || 0)) {
        entries.push(logEntry({ action: 'SCHEDULE_UPDATED', from, to, by, metadata: meta }));
    }
    return entries;
};

const describeStatus = (d, from, req) => {
    const at = d.publishAt ? moment(d.publishAt).tz('Asia/Kolkata').format('DD MMM YYYY, hh:mm A') : '';
    if (d.to === 'PUBLISHED' && from === 'ARCHIVED') return 'Published again from the archive';
    if (d.to === 'PUBLISHED' && from === 'PENDING_REVIEW') return `News Approved By ${req.user.username}`;
    if (d.to === 'PUBLISHED') return d.backdated ? `Published with a past date (${at}) by an admin` : 'Published';
    if (d.to === 'SCHEDULED') return from === 'SCHEDULED' ? `Rescheduled for ${at}` : `Scheduled for ${at}`;
    if (d.to === 'PENDING_REVIEW') return 'Submitted for approval';
    if (d.to === 'DRAFT') return from === 'SCHEDULED' ? 'Unscheduled, moved back to draft' : 'Moved back to draft';
    return '';
};

/** the page a reporter needs to decide whether the URL boxes are still editable */
const urlInfo = (n) => ({ urlLocked: hasBeenPublished(n) });

// ───────────────────────── create ─────────────────────────
export const createNewsByReporter = tryCatch(async (req, res) => {
    const b = req.body || {};
    const intent = readIntent(b, null);
    if (!(req.can(P.NEWS_CREATE) || (intent === 'schedule' && req.can(P.NEWS_SCHEDULE)))) throw new ErrorHandler(403, `Missing permission: ${P.NEWS_CREATE}`);
    if (intent === 'schedule') assertPermission(req, P.NEWS_SCHEDULE);

    const authorId = req.user._id;
    const isVideo = toBool(b.isVideo);
    const sendNotification = toBool(b.sendNotification);
    const { title, description, content, aiGeneratedTags, location, keywords } = readNewsBody(b);
    const tagItems = parseTagInput(b.tags);                 // syntax check only; tags are created right before the save
    const seo = sanitizeSeo(b.seo);
    const featureReq = parseFeatured(b.featured);
    const relatedIds = parseRelatedIds(b.relatedNews);
    const layout = ['standard', 'wide', 'immersive'].includes(b.layout) ? b.layout : undefined;
    const creditId = await resolveCredit(b.credit);         // optional byline: a real user, or nothing
    const bannerFile = req.files?.banner;
    const imageIn = await readMediaInput(b, 'bannerMedia', 'banner');     // media-library image chosen by reference

    // what will this save end in? (draft / review / scheduled / published) - decided before anything is validated or uploaded
    const when = intent === 'schedule' ? resolveWhen(req, b) : null;
    const decision = decideStatus({ current: null, intent, can: abilities(req), when });
    const draft = decision.to === 'DRAFT';

    if (!title) throw new ErrorHandler(400, `You must provide a title to ${draft ? 'save' : 'publish'} a news`);
    if (title.length > 300) throw new ErrorHandler(400, 'Title cannot exceed 300 characters');

    // category >= 1 for every non-draft news; sub-category / state / district optional (empty arrays are fine)
    const tax = await resolveNewsTaxonomy(b, { requireCategory: false, requireRoute: !draft });
    const primaryRoute = await pickPrimary({
        input: parsePrimaryInput(b.primaryRoute),
        categoryIds: tax.category,
        subCategoryIds: tax.subCategory,
        stateIds: tax.state,
    });
    if (!draft && !primaryRoute) throw new ErrorHandler(400, 'Choose a category, sub-category or state for the story URL');
    if (!draft) assertPublishable({ description, content, tags: tagItems, hasBanner: Boolean(bannerFile || imageIn?.media), isVideo, video: b.video });

    // featured story: only a story that goes live now can be featured; needs news.feature and (if one is live) the editor's confirmation
    let featured;
    if (featureReq?.enabled) {
        if (decision.to !== 'PUBLISHED') throw new ErrorHandler(400, 'Only a published story can be featured. Publish it directly, or feature it after it is live.');
        featured = await prepareFeature(req, featureReq, null);
    }

    // the URL: typed by the reporter (checked), else made from the title. Free to change until the story is published.
    let slug;
    if (b.slug !== undefined && String(b.slug).trim()) { slug = await normalizeSlug(b.slug); await ensureSlugFree(slug); } else slug = await makeNewsSlug(title);

    let banner = ''; let bannerMedia;
    if (bannerFile) {
        try { banner = await uploadImage(bannerFile.data, bannerFile.name, 'news'); }
        catch (error) { throw new ErrorHandler(502, `Failed to upload banner image: ${error.message}`); }
    } else if (imageIn?.media) { banner = imageIn.media.url; bannerMedia = imageIn.media._id; }

    // existing tags are looked up (id / slug / title / alias); unknown titles are created when the caller has tag.create
    const tg = await resolveNewsTags(tagItems.map((i) => i.id ?? i.text), { canCreate: req.can(P.TOPIC_CREATE), userId: authorId, requireTag: !draft });
    const news_id = `${await makeSlug(title)}-${getCurrentDate()}-${generateNanoId()}`;
    const now = new Date();
    const live = decision.to === 'PUBLISHED';

    const news = new News({
        title, description, content: content ?? [], tags: tg.ids, keywords: keywords ?? { hi: [], en: [] }, aiGeneratedTags: aiGeneratedTags ?? [], banner, ...(bannerMedia ? { bannerMedia } : {}), location: location ?? '',
        category: tax.category, subCategory: tax.subCategory, state: tax.state, district: tax.district,
        news_id, is_literature: toBool(b.is_literature), author: authorId, ref_reporter: b.ref_reporter || '',
        ...(creditId ? { credit: creditId } : {}),
        imageRef: b.imageRef || '', isVideo, video: b.video || '', sendNotification,
        contentUpdatedAt: now, ...(seo ? { seo } : {}), ...(layout ? { design: { layout } } : {}), ...(featured ? { featured } : {}),
        slug, ...(primaryRoute ? { primaryRoute } : {}), relatedNews: await resolveRelated(relatedIds, null),
        status: decision.to,                                                   // the hook derives draft / isPublished / need_approval / post_time from it
        ...(live ? { publishAt: decision.publishAt || now, firstPublishedAt: now } : decision.publishAt ? { publishAt: decision.publishAt } : {}),
        statusLog: initialLog(authorId, decision),
    });

    const updateStack = new UpdateStack({
        relatedId: news._id, type: 'News',
        updates: [{ updatedBy: authorId, updatedByModel: 'User', updatedAt: now, description: `News ${draft ? 'saved as Draft' : decision.to === 'PENDING_REVIEW' ? 'submitted for Approval' : decision.to === 'SCHEDULED' ? 'Scheduled' : 'Published'}` }],
    });
    news.update_stack = updateStack._id;
    await saveNews(news);               // schema validation (category rule, limits, duplicates) runs here
    await updateStack.save();
    if (featured) await unfeatureOthers(news._id);
    onNewsChanged();

    const pending = decision.to === 'PENDING_REVIEW';
    res.status(200).json({
        success: true, pending,
        message: pending ? 'Sent for approval. It will go live once an authorized person approves it.'
            : draft ? 'Draft saved' : decision.to === 'SCHEDULED' ? 'News scheduled successfully' : 'News Created Successfully',
        news_id, slug: news.slug, path: newsPath(news), status: news.status, publishAt: news.publishAt || null,
    });

    if (!draft) {
        (async () => {
            try {
                if (pending) {
                    notifyApprovers(req, { perms: [P.NEWS_APPROVE], label: 'News', title: news.title, link: `/dashboard/review/news/${news.news_id}` });
                } else if (live) {
                    NotificationService.sendNewsNotification({ title: news.title, author: req.user?.username }, 'newsAdded', {
                        body: `"${news.title}" Published`, link: `/dashboard/news/${news._id}`, title: 'New News Added',
                        targetRole: await approverRoles(), excludeIds: [req.user._id],
                    });
                    await User.updateOne({ _id: authorId }, { $inc: { 'account_info.total_news': 1 } });
                    if (sendNotification) await sendNewsNotification(news);
                }
            } catch (err) { console.error('Background job failed:', err); }
        })();
    }
});
const isEmpty = (v) =>
    v === undefined || v === null || v === '' ||
    (Array.isArray(v) && v.length === 0) ||
    (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && Object.keys(v).length === 0);

const stable = (val) => {
    if (Array.isArray(val)) return val.map(stable).filter((x) => !isEmpty(x));
    if (val && typeof val === 'object' && !(val instanceof Date)) {
        const o = val.toObject?.() ?? val;
        const out = {};
        Object.keys(o).sort().forEach((k) => {
            if (k === '_id' || k === 'id' || k === '__v') return;
            const v = stable(o[k]);
            if (!isEmpty(v)) out[k] = v;
        });
        return out;
    }
    return val;
};

const sameSeo = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

// ───────────────────────── update ─────────────────────────
export const updateNewsByReporter = tryCatch(async (req, res) => {
    const b = req.body || {};
    const actorId = req.user._id;
    const videoFlag = toBool(b.isVideo);
    const shouldNotify = toBool(b.sendNotification);
    const { title, description, content, aiGeneratedTags, location, keywords } = readNewsBody(b);
    const tagItems = b.tags === undefined ? null : parseTagInput(b.tags);
    const seoInput = sanitizeSeo(b.seo);
    const featureReq = parseFeatured(b.featured);
    const relatedIds = parseRelatedIds(b.relatedNews);
    const layoutIn = ['standard', 'wide', 'immersive'].includes(b.layout) ? b.layout : undefined;
    const bannerFile = req.files?.banner;
    const news = await News.findOne({ news_id: b.id }).select('+statusLog');
    if (!news || news.isDeleted) return res.status(404).json({ success: false, message: 'News not Found' });
    const imageIn = await readMediaInput(b, 'bannerMedia', 'banner', { keep: news.bannerMedia });
    const cur = news.status;

    // ── who may touch this record ──
    assertOwnOrAny(req, news.author, P.NEWS_UPDATE_OWN, P.NEWS_UPDATE_ANY, "You don't have permission to update this news");
    if (cur === 'ARCHIVED') assertPermission(req, P.NEWS_EDIT_ARCHIVED);           // archived news: edit-only, and only with its own permission
    const can = abilities(req, news);
    if (cur !== 'ARCHIVED' && !can.publish && !req.can(P.NEWS_UPDATE_ANY) && !['DRAFT', 'REJECTED'].includes(cur)) {
        throw new ErrorHandler(403, "You don't have permission to update this news");
    }

    // ── what does this save end in? ──
    let intent = readIntent(b, news);
    if (intent === 'schedule') assertPermission(req, P.NEWS_SCHEDULE);
    let when = intent === 'schedule' ? resolveWhen(req, b) : null;
    const graceMs = 60_000;
    if (cur === 'PENDING_REVIEW' && intent === 'publish' && !when && news.publishAt && +news.publishAt > Date.now() + graceMs) {
        intent = 'schedule'; when = { mode: 'FUTURE', publishAt: news.publishAt };   // approving a story the reporter scheduled: keep their time
    }
    if (cur === 'SCHEDULED' && when?.mode === 'FUTURE' && +when.publishAt === +news.publishAt) { intent = 'save'; when = null; }   // same time sent again: just a save
    const decision = decideStatus({ current: cur, intent, can, when });
    const strict = !['DRAFT', 'REJECTED'].includes(decision.to);                    // everything that is, or will become, public must be complete

    if (!title) throw new ErrorHandler(400, `You must provide a title to ${strict ? 'publish' : 'save'} a news`);
    if (title.length > 300) throw new ErrorHandler(400, 'Title cannot exceed 300 characters');

    // ── taxonomy: only re-validated when the request touches it; untouched parts are validated against what is stored ──
    const touchesTaxonomy = ['category', 'subCategory', 'state', 'district'].some((k) => b[k] !== undefined);
    let tax = null;
    if (touchesTaxonomy) {
        const stored = { category: news.category, subCategory: news.subCategory, state: news.state, district: news.district };
        const input = {}; for (const k of Object.keys(stored)) input[k] = b[k] !== undefined ? b[k] : stored[k];
        tax = await resolveNewsTaxonomy(input, { requireCategory: false, requireRoute: strict, existing: stored });
    }
    const finalCategory = tax ? tax.category : news.category;
    const finalSubCategory = tax ? tax.subCategory : news.subCategory;
    const finalState = tax ? tax.state : news.state;
    if (strict && !(finalCategory?.length || finalState?.length)) throw new ErrorHandler(400, 'Choose at least a category or a state -it forms the first part of the story URL');

    // ── the URL: free until the first publish, locked afterwards ──
    const urlLocked = hasBeenPublished(news);
    const primaryIn = parsePrimaryInput(b.primaryRoute);
    let primaryNext = null;
    if (urlLocked) {
        // changes only when the editor picks a different section, never because categories changed
        if (primaryIn && String(primaryIn.id) !== String(news.primaryRoute?.ref)) {
            assertSlugEditable(req, news);
            primaryNext = await pickPrimary({ input: primaryIn, categoryIds: finalCategory, subCategoryIds: finalSubCategory, stateIds: finalState });
        }
    } else {
        const keepStored = news.primaryRoute?.ref && !primaryIn ? { kind: news.primaryRoute.kind, id: String(news.primaryRoute.ref) } : undefined;
        try {
            primaryNext = await pickPrimary({ input: primaryIn || keepStored, categoryIds: finalCategory, subCategoryIds: finalSubCategory, stateIds: finalState });
        } catch (e) {
            if (primaryIn) throw e;
            primaryNext = await pickPrimary({ categoryIds: finalCategory, subCategoryIds: finalSubCategory, stateIds: finalState });
        }
    }

    if (strict) {
        assertPublishable({
            description: description ?? news.description, content: content ?? news.content, tags: tagItems ?? news.tags,
            hasBanner: Boolean(bannerFile || imageIn?.media || (!imageIn?.clear && (b.banner || news.banner))), isVideo: videoFlag, video: b.video !== undefined ? b.video : news.video,
        });
    }

    // ── diff ──
    const updateData = {}; const changes = [];
    if (title !== news.title) { updateData.title = title; changes.push(`Title changed from "${news.title}" to "${title}"`); }
    if (description !== undefined && description !== news.description) { updateData.description = description; changes.push('Description updated'); }
    if (content !== undefined && JSON.stringify(contentBlocks(content)) !== JSON.stringify(contentBlocks(news.content))) { updateData.content = content; changes.push('Content updated'); }
    if (tagItems) {
        const tg = await resolveNewsTags(tagItems.map((i) => i.id ?? i.text), { canCreate: req.can(P.TOPIC_CREATE), userId: actorId, existing: news.tags, requireTag: strict });
        if (!sameIds(tg.ids, news.tags)) { updateData.tags = tg.ids; changes.push(`Tags updated (${tg.docs.map((d) => d.title).join(', ')})`); }
    }
    if (keywords && !sameKeywords(keywords, news.keywords)) { updateData.keywords = keywords; changes.push(`Keywords updated (${keywords.hi.length} Hindi, ${keywords.en.length} English)`); }
    if (aiGeneratedTags !== undefined && JSON.stringify(aiGeneratedTags) !== JSON.stringify(news.aiGeneratedTags)) { updateData.aiGeneratedTags = aiGeneratedTags; changes.push('AI-generated tags updated'); }
    if (tax) {
        if (!sameIds(tax.category, news.category)) { updateData.category = tax.category; changes.push(`Categories updated (${tax.names.category.join(', ')})`); }
        if (!sameIds(tax.subCategory, news.subCategory)) { updateData.subCategory = tax.subCategory; changes.push('Sub-categories updated'); }
        if (!sameIds(tax.state, news.state)) { updateData.state = tax.state; changes.push('State updated'); }
        if (!sameIds(tax.district, news.district)) { updateData.district = tax.district; changes.push('District updated'); }
    }
    if (primaryNext && (String(primaryNext.ref) !== String(news.primaryRoute?.ref) || primaryNext.slug !== news.primaryRoute?.slug)) { updateData.primaryRoute = primaryNext; changes.push(`URL section set to ${primaryNext.slug}`); }

    // slug: typed by the reporter, or rebuilt from the new title on request, or created for very old stories - never after the first publish
    if (b.slug !== undefined && String(b.slug).trim()) {
        if (String(b.slug).trim() !== news.slug) {
            const wanted = await normalizeSlug(b.slug);
            if (wanted !== news.slug) {
                if (news.slugHistory?.includes(wanted)) throw new ErrorHandler(409, 'This story used that link before. Choose a new one');
                assertSlugEditable(req, news);
                await ensureSlugFree(wanted, news._id);
                if (urlLocked) updateData.slugHistory = nextSlugHistory(news, wanted);
                updateData.slug = wanted;
                changes.push(`URL changed from "${news.slug || ''}" to "${wanted}"`);
            }
        }
    } else if (!news.slug || (toBool(b.regenerateSlug) && !urlLocked && title !== news.title)) {
        if (news.slug) assertUrlEditable(news);
        updateData.slug = await makeNewsSlug(title); changes.push(news.slug ? 'URL rebuilt from the new title' : 'Story slug created');
    }

    if (location !== undefined && location !== news.location) { updateData.location = location; changes.push('Location updated'); }
    if (b.ref_reporter !== undefined && b.ref_reporter !== news.ref_reporter) { updateData.ref_reporter = b.ref_reporter; changes.push('Reporter updated'); }
    // credit: undefined = not sent (unchanged), null = remove the credit, an id = credit that user
    const creditIn = await resolveCredit(b.credit);
    if (creditIn !== undefined && String(creditIn ?? '') !== String(news.credit ?? '')) {
        updateData.credit = creditIn;
        changes.push(creditIn ? 'Credit set' : 'Credit removed');
    }
    if (b.imageRef !== undefined && b.imageRef !== news.imageRef) { updateData.imageRef = b.imageRef; changes.push('ImageRef updated'); }
    if (layoutIn && layoutIn !== (news.design?.layout || 'standard')) { updateData['design.layout'] = layoutIn; changes.push(`Layout set to ${layoutIn}`); }
    if (b.sendNotification !== undefined && shouldNotify !== Boolean(news.sendNotification)) { updateData.sendNotification = shouldNotify; changes.push(`Push notification ${shouldNotify ? 'on' : 'off'}`); }
    if (relatedIds !== undefined) {
        const nextRelated = await resolveRelated(relatedIds, news.news_id);
        if (JSON.stringify(nextRelated.map(String)) !== JSON.stringify((news.relatedNews || []).map(String))) { updateData.relatedNews = nextRelated; changes.push(`Related stories updated (${nextRelated.length})`); }
    }
    let featureNow = false;
    if (featureReq?.enabled) {
        if (decision.to !== 'PUBLISHED') throw new ErrorHandler(400, 'Only a published story can be featured');
        updateData.featured = await prepareFeature(req, featureReq, news._id);
        featureNow = true; changes.push(`Featured until ${featureReq.until.toISOString()}`);
    } else if (featureReq && news.featured?.isFeatured) {
        if (!req.can(P.NEWS_FEATURE)) throw new ErrorHandler(403, `Missing permission: ${P.NEWS_FEATURE}`);
        updateData['featured.isFeatured'] = false; changes.push('Removed from featured');
    }
    if (seoInput && !sameSeo(seoInput, news.seo)) {
        updateData.seo = seoInput;
        changes.push('SEO settings updated');
    }
    if (b.isVideo !== undefined && videoFlag !== news.isVideo) { updateData.isVideo = videoFlag; changes.push(`isVideo status changed to ${videoFlag}`); }
    if (b.is_literature !== undefined && toBool(b.is_literature) !== news.is_literature) { updateData.is_literature = toBool(b.is_literature); changes.push(`Literature status changed to ${toBool(b.is_literature) ? 'Yes' : 'No'}`); }
    if (b.video !== undefined && b.video !== news.video) { updateData.video = b.video; changes.push('Video updated'); }

    // ── status ──
    const now = new Date();
    const statusChanged = decision.to !== cur;
    const scheduleMoved = decision.to === 'SCHEDULED' && decision.publishAt && +decision.publishAt !== +(news.publishAt || 0);
    if (statusChanged || scheduleMoved) { const s = describeStatus(decision, cur, req); if (s) changes.push(s); }

    let uploadedBanner = null;
    if (bannerFile) {
        try { uploadedBanner = await uploadImage(bannerFile.data, bannerFile.name, 'news'); }
        catch (error) { throw new ErrorHandler(502, `Failed to upload banner image: ${error.message}`); }
        updateData.banner = uploadedBanner; updateData.bannerMedia = undefined; changes.push('Banner image updated');
    } else if (imageIn?.media) {
        if (news.banner !== imageIn.media.url || String(news.bannerMedia || '') !== String(imageIn.media._id)) {
            updateData.banner = imageIn.media.url; updateData.bannerMedia = imageIn.media._id; changes.push('Banner image updated');
        }
    } else if (imageIn?.clear) {
        if (news.banner || news.bannerMedia) { updateData.banner = ''; updateData.bannerMedia = undefined; changes.push('Banner image removed'); }
    } else if (b.banner !== undefined && b.banner !== news.banner) { updateData.banner = b.banner; updateData.bannerMedia = undefined; changes.push('Banner image updated'); }

    if (Object.keys(updateData).length === 0 && !statusChanged && !scheduleMoved) return res.status(200).json({ success: true, message: 'No changes detected', news });

    updateData.contentUpdatedAt = now;
    updateData.updatedBy = actorId;
    const oldBanner = news.banner;
    const oldVideo = news.video;
    const oldBannerMedia = news.bannerMedia;                                 // a library image's file is shared: never deleted from here
    const becameLive = decision.to === 'PUBLISHED' && cur !== 'PUBLISHED';
    const firstLive = becameLive && !news.firstPublishedAt;

    // full document validation (category rule etc.) -assign + save instead of findOneAndUpdate so hooks run
    news.set(updateData);
    const entries = (statusChanged || scheduleMoved) ? applyDecision(news, decision, { req, now }) : [];
    for (const e of entries) news.statusLog.push(e);
    await saveNews(news);
    if (updateData.video !== undefined) {
        releaseVideo(oldVideo, { newUrl: news.video, newsId: news._id })
            .catch((e) => console.error('Old video cleanup failed:', e.message));
    }

    if (featureNow) await unfeatureOthers(news._id);
    if (uploadedBanner && oldBanner && !oldBannerMedia) deleteImage(oldBanner).catch(() => { });   // old image goes only after the new save succeeded

    await stackPush(news.update_stack, actorId, changes.join(', '));
    onNewsChanged();

    const submitted = decision.to === 'PENDING_REVIEW' && cur !== 'PENDING_REVIEW';
    const out = news.toObject(); delete out.statusLog;
    res.status(200).json({
        success: true, submitted, status: news.status, publishAt: news.publishAt || null, path: newsPath(news),
        message: submitted ? 'Sent for approval. It will go live once an authorized person approves it.'
            : decision.to === 'SCHEDULED' && (statusChanged || scheduleMoved) ? 'News scheduled successfully' : 'News updated successfully',
        news: out, changes,
    });

    (async () => {
        try {
            const approved = changes.some((c) => c.startsWith('News Approved By'));
            if (becameLive) {
                await User.updateOne({ _id: news.author }, { $inc: { 'account_info.total_news': 1 } });
                if (firstLive && (shouldNotify || news.sendNotification)) await sendNewsNotification(news);
            }
            if (!actorId.equals(news.author)) {
                await NotificationService.sendNewsNotification(
                    { updatedBy: req.user.username, title: news.title, link: `/dashboard/news/${news.news_id}` }, 'newsUpdated',
                    {
                        targetIds: [news.author], title: approved ? 'News Verified By Admin' : 'News Updated By Admin',
                        body: approved ? `"${news.title}" has been verified by admin` : `"${news.title}" has been updated by admin`,
                        link: `/dashboard/news/${news.news_id}`,
                    });
            }
            if (submitted) {
                notifyApprovers(req, { perms: [P.NEWS_APPROVE], label: 'News', title: news.title, link: `/dashboard/review/news/${news.news_id}` });
            } else {
                await NotificationService.sendNewsNotification(
                    { updatedBy: req.user.username, title: news.title, link: `/dashboard/news/${news.news_id}` }, 'newsUpdated',
                    { targetRole: await approverRoles(), ...(approved ? { message: 'News Verified' } : {}), excludeIds: [actorId] });
            }
        } catch (err) { console.error('News update notification failed:', err); }
    })();
});

// ───────────────────────── status actions ─────────────────────────
const findForAction = async (news_id) => {
    const news = await News.findOne({ news_id }).select('_id news_id title author status isDeleted').lean();
    if (!news || news.isDeleted) throw new ErrorHandler(404, 'News not found');
    return news;
};

/** PUT /publish-news   { news_id, publishAt?|post_time?, backdate? }  publish now: a draft, an approved story, a scheduled one (earlier than planned) or an archived one */
export const publishNews = tryCatch(async (req, res) => {
    const b = req.body || {};
    const found = await findForAction(b.news_id || b.id);
    assertOwnOrAny(req, found.author, P.NEWS_UPDATE_OWN, P.NEWS_UPDATE_ANY, 'You can only publish your own news');
    // an optional date is only meaningful for an admin back-dating the story; everybody else always publishes "now"
    const when = hasWhen(b) ? resolveWhen(req, b) : null;
    if (when && when.mode === 'FUTURE') throw new ErrorHandler(400, 'To publish later, schedule the story instead');
    const news = await publishStoryNow({ id: found._id, req, at: when?.mode === 'BACKDATED' ? when.publishAt : null, note: String(b.note || '') });
    afterLive(news, { actor: req.user });
    res.status(200).json({ success: true, message: 'News published successfully', news_id: news.news_id, status: news.status, publishAt: news.publishAt, path: newsPath(news) });
    if (String(news.author) !== String(req.user._id)) {
        NotificationService.sendNewsNotification({ updatedBy: req.user.username, title: news.title }, 'newsUpdated', {
            targetIds: [news.author], title: 'News Published', body: `"${news.title}" was published by ${req.user.username}`, link: `/dashboard/news/${news.news_id}`,
        }).catch(() => { });
    }
});

/** PUT /archive-news/:id   { reason? }   PUBLISHED or SCHEDULED -> ARCHIVED. From here on the story is edit-only. */
export const archiveNews = tryCatch(async (req, res) => {
    assertPermission(req, P.NEWS_PUBLISH);
    const found = await findForAction(req.params.id);
    assertOwnOrAny(req, found.author, P.NEWS_UPDATE_OWN, P.NEWS_UPDATE_ANY, 'You can only archive your own news');
    const reason = String(req.body?.reason || '').trim().slice(0, 300);
    const news = await transitionNews({ id: found._id, to: 'ARCHIVED', action: 'ARCHIVED', by: req.user, note: reason, set: { archiveReason: reason } });
    res.status(200).json({ success: true, message: 'News archived. It is hidden from the site and can only be edited or published again.', status: news.status });
});

/** PUT /publish-archived-news/:id   ARCHIVED -> PUBLISHED at the SAME url and the SAME publish date */
export const publishArchivedNews = tryCatch(async (req, res) => {
    assertPermission(req, P.NEWS_PUBLISH);
    const found = await findForAction(req.params.id);
    if (found.status !== 'ARCHIVED') throw new ErrorHandler(400, 'Only archived news can be published from the archive');
    assertOwnOrAny(req, found.author, P.NEWS_UPDATE_OWN, P.NEWS_UPDATE_ANY, 'You can only publish your own news');
    const news = await publishStoryNow({ id: found._id, req, note: String(req.body?.note || '') });
    afterLive(news, { actor: req.user });
    res.status(200).json({ success: true, message: 'News is live again at the same URL', status: news.status, path: newsPath(news), publishAt: news.publishAt });
});

/** PUT /unschedule-news/:id   SCHEDULED -> DRAFT */
export const unscheduleNews = tryCatch(async (req, res) => {
    assertPermission(req, P.NEWS_SCHEDULE);
    const found = await findForAction(req.params.id);
    assertOwnOrAny(req, found.author, P.NEWS_UPDATE_OWN, P.NEWS_UPDATE_ANY, 'You can only change your own scheduled news');
    if (found.status !== 'SCHEDULED') throw new ErrorHandler(400, 'This story is not scheduled');
    const news = await transitionNews({ id: found._id, to: 'DRAFT', action: 'UNSCHEDULED', by: req.user, note: String(req.body?.note || '') });
    res.status(200).json({ success: true, message: 'Schedule removed. The story is a draft again.', status: news.status });
});

/** PUT /reschedule-news/:id   { publishAt | post_time, backdate? }   change the time of a scheduled story */
export const rescheduleNews = tryCatch(async (req, res) => {
    assertPermission(req, P.NEWS_SCHEDULE);
    const found = await findForAction(req.params.id);
    assertOwnOrAny(req, found.author, P.NEWS_UPDATE_OWN, P.NEWS_UPDATE_ANY, 'You can only change your own scheduled news');
    if (!['SCHEDULED', 'PENDING_REVIEW'].includes(found.status)) throw new ErrorHandler(400, 'Only a scheduled story can be rescheduled');
    const when = resolveWhen(req, req.body || {});
    const decision = decideStatus({ current: found.status, intent: 'schedule', can: abilities(req, found), when });
    if (decision.to === 'PUBLISHED') {                        // "now" or an admin's past date: go live
        const news = await publishStoryNow({ id: found._id, req, at: decision.backdated ? decision.publishAt : null });
        afterLive(news, { actor: req.user });
        return res.status(200).json({ success: true, message: 'News published', status: news.status, publishAt: news.publishAt });
    }
    const news = await transitionNews({ id: found._id, to: decision.to, action: decision.action, by: req.user, publishAt: decision.publishAt, note: decision.note || '', metadata: { publishAt: decision.publishAt } });
    res.status(200).json({ success: true, message: 'Schedule updated', status: news.status, publishAt: news.publishAt });
});

// ───────────────────────── lists ─────────────────────────
const STATUS_SET = new Set(NEWS_STATUS);

/** ?status=PUBLISHED | PUBLISHED,ARCHIVED   (older screens: ?draft=true, ?need_approval=true) */
const statusFilter = (q, seeAll) => {
    const raw = pick(q, 'status', 'status[]');
    if (raw) {
        const list = (Array.isArray(raw) ? raw : String(raw).split(',')).map((s) => String(s).trim().toUpperCase()).filter(Boolean);
        if (list.length === 1 && list[0] === 'PUBLISHED') return ['PUBLISHED'];
        const bad = list.filter((s) => !STATUS_SET.has(s));
        if (bad.length) throw new ErrorHandler(400, `Unknown status: ${bad.join(', ')}`);
        return list;
    }
    if (q.draft === 'true') return ['DRAFT', 'REJECTED'];
    if (seeAll && q.need_approval === 'true') return ['PENDING_REVIEW'];
    return seeAll ? ['PUBLISHED'] : ['PUBLISHED', 'PENDING_REVIEW'];      // same as before: a reporter sees published + waiting stories together
};

/**
 * Dashboard list.
 *  - news.view.all  : every reporter's news (?author=<id>)
 *  - news.view.own  : only the caller's own news
 * Filters: status (one or several), category, subCategory, state, district (id or slug, arrays ok), location, createdAt, from, to, search, page, limit
 * `from` / `to` are IST days: they filter the PUBLISH date for the scheduled list and the creation date for every other list.
 */
export const getNewsByReporter = tryCatch(async (req, res) => {
    const seeAll = req.can(P.NEWS_VIEW_ALL);
    if (!seeAll && !req.can(P.NEWS_VIEW_OWN)) throw new ErrorHandler(403, `Missing permission: ${P.NEWS_VIEW_OWN}`);
    const q = req.query;
    const page = clampInt(q.page, 1, 1, 100000);
    const limit = clampInt(q.limit, 10, 1, 100);
    const statuses = statusFilter(q, seeAll);
    const scheduledList = statuses.length === 1 && statuses[0] === 'SCHEDULED';

    const { filter, empty } = await buildTaxonomyFilter({
        category: queryList(q, 'category'), subCategory: queryList(q, 'subCategory'), state: queryList(q, 'state'), district: queryList(q, 'district'),
        tag: queryList(q, 'tag') ?? queryList(q, 'tags'),
    });
    if (empty) return res.status(200).json({ news: [], total: 0 });

    const query = { isDeleted: false, status: statuses.length === 1 ? statuses[0] : { $in: statuses }, ...filter };
    if (!seeAll) query.author = req.user._id;
    else if (q.author && mongoose.Types.ObjectId.isValid(q.author)) query.author = q.author;
    if (q.location) query.location = String(q.location).trim().toLowerCase();
    if (q.createdAt) {
        const d = moment.tz(q.createdAt, 'Asia/Kolkata');
        if (!d.isValid()) throw new ErrorHandler(400, 'createdAt is not a valid date');
        query.post_time = { $gte: d.clone().startOf('day').toDate(), $lte: d.clone().endOf('day').toDate() };
    }
    // date range (IST days, inclusive): ?from=YYYY-MM-DD&to=YYYY-MM-DD
    if (q.from || q.to) {
        const day = /^\d{4}-\d{2}-\d{2}$/;
        if ((q.from && !day.test(q.from)) || (q.to && !day.test(q.to))) throw new ErrorHandler(400, 'from / to must look like YYYY-MM-DD');
        const range = {};
        if (q.from) range.$gte = moment.tz(q.from, 'Asia/Kolkata').startOf('day').toDate();
        if (q.to) range.$lte = moment.tz(q.to, 'Asia/Kolkata').endOf('day').toDate();
        if (range.$gte && range.$lte && range.$gte > range.$lte) throw new ErrorHandler(400, '`from` must be before `to`');
        query[scheduledList ? 'publishAt' : 'createdAt'] = range;
    }
    if (q.search) {
        const rx = new RegExp(escapeRegex(String(q.search).trim().slice(0, 100)), 'i');
        const tax = await findTaxonomyByName(rx);
        const or = [{ title: rx }, { location: rx }, ...keywordClauses(rx)];
        if (tax.category.length) or.push({ category: { $in: tax.category } });
        if (tax.subCategory.length) or.push({ subCategory: { $in: tax.subCategory } });
        if (tax.state.length) or.push({ state: { $in: tax.state } });
        if (tax.district.length) or.push({ district: { $in: tax.district } });
        if (tax.tags.length) or.push({ tags: { $in: tax.tags } });
        query.$and = [...(query.$and || []), { $or: or }];
    }

    // only the fields the list shows (no content / seo / video blobs); the scheduled list is in publishing order
    const [rows, total] = await Promise.all([
        News.find(query)
            .populate('author', 'username fullName email profile')
            .populate('credit', 'username fullName profile')                       // who the story is credited to (byline), null when none
            .populate('approved_by', 'username email')
            .populate('rejected_by', 'username')
            .populate('archivedBy', 'username')
            .populate('category', 'name slug -_id').populate('subCategory', 'name slug -_id')
            .populate('state', 'state displayName slug -_id').populate('district', 'district displayName slug -_id')
            .populate('tags', 'title slug -_id')
            .skip((page - 1) * limit).limit(limit).sort(scheduledList ? { publishAt: 1, _id: 1 } : { createdAt: -1, _id: -1 })
            .select('news_id slug primaryRoute.slug title description status banner createdAt activity update_stack approved_by approved_at rejected_reason rejected_by rejected_at post_time publishAt firstPublishedAt archivedAt archivedBy archiveReason sendNotification category subCategory state district tags keywords author credit -_id').lean(),
        News.countDocuments(query),
    ]);
    return res.status(200).json({ news: rows.map((r) => ({ ...r, ...urlInfo(r) })), total, page, limit });
});

/** GET /admin/news-status-counts  -the numbers on the dashboard tabs (own news, or everybody's with news.view.all). Cached 20s, cleared by any news change. */
export const getNewsStatusCounts = tryCatch(async (req, res) => {
    const seeAll = req.can(P.NEWS_VIEW_ALL);
    if (!seeAll && !req.can(P.NEWS_VIEW_OWN)) throw new ErrorHandler(403, `Missing permission: ${P.NEWS_VIEW_OWN}`);
    const scope = seeAll ? 'all' : String(req.user._id);
    const counts = await cached(`analytics:news-status:${scope}`, 20, async () => {
        const rows = await News.aggregate([
            { $match: { isDeleted: false, ...(seeAll ? {} : { author: req.user._id }) } },
            { $group: { _id: '$status', n: { $sum: 1 } } },
        ]);
        const out = Object.fromEntries(NEWS_STATUS.map((s) => [s, 0]));
        for (const r of rows) if (r._id) out[r._id] = r.n;
        return out;
    });
    res.set('Cache-Control', 'private, max-age=10');
    return res.status(200).json({ success: true, counts });
});

/** GET /admin/news-authors -people who wrote news (for the "Created by" filter). Needs news.view.all. */
export const getNewsAuthors = tryCatch(async (req, res) => {
    const q = req.query;
    const statuses = statusFilter(q, true);
    const rows = await News.aggregate([
        { $match: { isDeleted: false, status: { $in: statuses } } },
        { $group: { _id: '$author', total: { $sum: 1 } } },
        { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } },
        { $unwind: '$u' },
        { $match: { 'u.isDeleted': { $ne: true } } },
        { $project: { _id: 1, total: 1, username: '$u.username', fullName: '$u.fullName', profile: '$u.profile', role: '$u.role' } },
        { $sort: { total: -1, username: 1 } },
        { $limit: 300 },
    ]);
    res.set('Cache-Control', 'private, max-age=60');
    return res.status(200).json({ success: true, authors: rows });
});

/**
 * GET /admin/news-link-search?q=&exclude=  -find PUBLISHED stories to link under another story (max 10, only what the picker shows).
 * Open to everyone who can write news (no need to see the whole news list).
 */
export const searchNewsForLinking = tryCatch(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);

    const query = { draft: false, isPublished: true, isDeleted: false };
    if (q.length >= 2) {
        const rx = new RegExp(escapeRegex(q), 'i');
        query.$or = [{ title: rx }, ...keywordClauses(rx)];
    }
    if (req.query.exclude) query.news_id = { $ne: String(req.query.exclude).slice(0, 64) };

    const news = await News.find(query)
        .sort({ post_time: -1 })
        .limit(10) // 10 so there are still 5 left after hiding already-linked ones
        .select('news_id title banner post_time -_id')
        .lean();

    res.set('Cache-Control', 'private, max-age=20');
    return res.status(200).json({ success: true, news });
});

export const getSingleNewsReporter = tryCatch(async (req, res) => {
    const news = await News.findOne({ news_id: req.query.news_id })
        .populate('author', 'username profile fullName email designation about _id')
        .populate('credit', 'username profile fullName email designation about _id')   // byline person (null when none)
        .populate('updatedBy', 'username fullName _id')
        .populate('approved_by', 'username fullName _id')
        .populate('rejected_by', 'username fullName _id')            // NEW: the page shows "Rejected by @user"
        .populate('archivedBy', 'username fullName _id')
        .populate('featured.setBy', 'username fullName _id')         // NEW: the page shows "set by @user" on Featured
        .populate({
            path: 'relatedNews',
            match: { ...PUBLIC_Q },        // NEW: only live stories, so no broken rows
            select: 'news_id title banner publishAt firstPublishedAt createdAt -_id',   // NEW: dates for the "Read also" rows
        })
        .populate(TAXONOMY_POPULATE)
        .lean();

    if (!news || news.isDeleted) throw new ErrorHandler(404, 'News not found');


    const own = String(news.author?._id) === String(req.user._id);
    if (!(req.can(P.NEWS_VIEW_ALL) || (own && (req.can(P.NEWS_VIEW_OWN) || req.can(P.NEWS_UPDATE_OWN))))) throw new ErrorHandler(403, 'You cannot view this news');

    return res.status(200).json({
        news: {
            ...news, ...urlInfo(news), path: newsPath(news),
            // what THIS person may do with it right now: the UI shows / hides buttons from this
            actions: storyActions(req, news, own),
        },
    });
});

/** what the caller may do with a story in its current status (UI buttons) */
const storyActions = (req, n, own) => {
    const can = (k) => req.can(k);
    const mine = own || can(P.NEWS_UPDATE_ANY);
    const editOwnOrAny = (own && can(P.NEWS_UPDATE_OWN)) || can(P.NEWS_UPDATE_ANY);
    return {
        edit: n.status === 'ARCHIVED' ? editOwnOrAny && can(P.NEWS_EDIT_ARCHIVED) : editOwnOrAny,
        editUrl: editOwnOrAny && !hasBeenPublished(n),
        publish: can(P.NEWS_PUBLISH) && ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'SCHEDULED', 'ARCHIVED'].includes(n.status),
        schedule: can(P.NEWS_SCHEDULE) && ['DRAFT', 'SCHEDULED', 'APPROVED', 'REJECTED'].includes(n.status),
        unschedule: can(P.NEWS_SCHEDULE) && mine && n.status === 'SCHEDULED',
        archive: can(P.NEWS_PUBLISH) && mine && ['PUBLISHED', 'SCHEDULED'].includes(n.status),
        approve: can(P.NEWS_APPROVE) && !own && n.status === 'PENDING_REVIEW',
        backdate: isAdmin(req),                              // past publish dates: admin only
    };
};

/**
 * GET /admin/news-status-log/:id  -who moved the story through which status (newest last, max 100).
 * A story written before the workflow existed has an empty log: then the steps are REBUILT from the story's own dates and users
 * (created, approved, rejected, published, archived) and the answer says `derived: true` so the panel can tell the editor.
 */
export const getNewsStatusLog = tryCatch(async (req, res) => {
    const news = await News.findOne({ news_id: req.params.id })
        .select('statusLog news_id author status isDeleted createdAt publishAt post_time firstPublishedAt approved_by approved_at rejected_by rejected_at rejected_reason archivedAt archivedBy archiveReason')
        .populate('statusLog.performedBy', 'username fullName profile')
        .populate('author', 'username fullName')
        .populate('approved_by', 'username fullName')
        .populate('rejected_by', 'username fullName')
        .populate('archivedBy', 'username fullName')
        .lean();
    if (!news || news.isDeleted) throw new ErrorHandler(404, 'News not found');
    const own = String(news.author?._id ?? news.author) === String(req.user._id);
    if (!(req.can(P.NEWS_VIEW_ALL) || (own && (req.can(P.NEWS_VIEW_OWN) || req.can(P.NEWS_UPDATE_OWN))))) throw new ErrorHandler(403, 'You cannot view this news');

    if (news.statusLog?.length) return res.status(200).json({ success: true, status: news.status, derived: false, log: news.statusLog });

    const step = (action, from, to, at, by, note = '') => at && ({ action, fromStatus: from, toStatus: to, performedBy: by || null, performedByType: 'USER', performedAt: at, note, metadata: {} });
    const liveAt = news.firstPublishedAt || (['PUBLISHED', 'ARCHIVED'].includes(news.status) ? (news.publishAt || news.post_time) : null);
    const derived = [
        step('CREATED', null, 'DRAFT', news.createdAt, news.author),
        step('APPROVED', 'PENDING_REVIEW', 'APPROVED', news.approved_at, news.approved_by),
        step('REJECTED', 'PENDING_REVIEW', 'REJECTED', news.rejected_at, news.rejected_by, news.rejected_reason || ''),
        step('PUBLISHED', null, 'PUBLISHED', liveAt, news.approved_by || news.author),
        step('ARCHIVED', 'PUBLISHED', 'ARCHIVED', news.archivedAt, news.archivedBy, news.archiveReason || ''),
        news.status === 'SCHEDULED' ? step('SCHEDULED', 'DRAFT', 'SCHEDULED', news.publishAt, news.author) : null,
    ].filter(Boolean).sort((a, b) => new Date(a.performedAt) - new Date(b.performedAt));
    return res.status(200).json({ success: true, status: news.status, derived: true, log: derived });
});

/** GET /admin/news-slug-check?slug=&news_id=  -live "is this URL free?" while the reporter types */
export const checkNewsSlug = tryCatch(async (req, res) => {
    if (!req.can(P.NEWS_CREATE) && !req.can(P.NEWS_UPDATE_OWN) && !req.can(P.NEWS_UPDATE_ANY)) throw new ErrorHandler(403, 'You cannot write news');

    let current = null;
    if (req.query.news_id) {
        current = await News.findOne({ news_id: String(req.query.news_id) }).select('_id slug status firstPublishedAt author isDeleted').lean();
        if (!current || current.isDeleted) throw new ErrorHandler(404, 'News not found');
        assertOwnOrAny(req, current.author, P.NEWS_UPDATE_OWN, P.NEWS_UPDATE_ANY);
        if (hasBeenPublished(current) && !(current.status === 'PUBLISHED' && req.can(P.NEWS_EDIT_SLUG)))
            return res.status(200).json({ success: true, locked: true, available: false, slug: current.slug, message: 'The URL of this story is locked' });
    }

    const slug = await normalizeSlug(req.query.slug);

    // ↓ the new block
    if (current) {
        const usedBefore = await News.exists({ _id: current._id, slugHistory: slug });
        if (usedBefore) return res.status(200).json({ success: true, locked: false, slug, available: false, message: 'This story used that link before. Choose a new one' });
    }

    const taken = await News.exists({ ...slugFilter(slug), ...(current ? { _id: { $ne: current._id } } : {}) });
    return res.status(200).json({ success: true, locked: false, slug, available: !taken });
});

export const deleteNewsAdmin = tryCatch(async (req, res) => {
    const { id } = req.params;
    const news = await News.findOne({ news_id: id }).populate('author', 'username');
    if (!news || news.isDeleted) throw new ErrorHandler(404, 'News not found');

    // any: always. own: the author, but only drafts unless they may publish (same rule as before)
    const isOwner = Boolean(news.author?._id && news.author._id.equals(req.user._id));
    const allowed = req.can(P.NEWS_DELETE_ANY) || (req.can(P.NEWS_DELETE_OWN) && isOwner && (news.draft || news.status === 'SCHEDULED' || req.can(P.NEWS_PUBLISH)));
    if (!allowed) throw new ErrorHandler(403, 'You cannot perform this action');

    const wasLive = news.status === 'PUBLISHED';
    news.isDeleted = true;                                   // the status stays: restoring from the trash brings the story back exactly as it was
    await saveNews(news, { validateBeforeSave: false });

    await Trash.create({ docId: news._id, model: 'News', deletedBy: req.user._id, deletedAt: new Date(), reason: '' });
    await stackPush(news.update_stack, req.user._id, 'Soft deleted News document');
    if (wasLive && news.author) await User.updateOne({ _id: news.author._id }, { $inc: { 'account_info.total_news': -1 } });
    onNewsChanged();

    res.status(200).json({ success: true, message: 'News deleted successfully' });

    (async () => {
        try {
            if (!isOwner) {
                await NotificationService.sendNewsNotification(
                    { title: news.title, author: req.user?.username },
                    'newsDeleted',
                    { title: 'News Deleted By Admin', deletedBy: req.user?.username, targetIds: [news.author._id] }
                );
            }
            await NotificationService.sendNewsNotification({ title: news.title, author: req.user?.username }, 'newsDeleted', {
                link: '/dashboard/trash', title: `News Deleted By ${req.user.role === 'admin' ? 'Admin' : 'Repoter'}`,
                deletedBy: req.user?.username, targetRole: await approverRoles(), excludeIds: [req.user._id],
            });
        } catch (err) { console.error('Delete notification failed:', err); }
    })();
});

// ───────────────────────── the old "schedule news" URLs keep working ─────────────────────────
// (same handlers; a scheduled story is just a News with status SCHEDULED now)
const withBody = (req, patch) => { req.body = { ...(req.body || {}), ...patch }; return req; };
export const createScheduleNews = (req, res) => createNewsByReporter(withBody(req, { intent: toBool(req.body?.draft) ? 'draft' : 'schedule' }), res);
export const updateScheduledNews = (req, res) => updateNewsByReporter(req, res);
export const getScheduleNews = (req, res) => getSingleNewsReporter(req, res);
export const getScheduleNewsByReporters = (req, res) => { req.query = { ...req.query, status: req.query.draft === 'true' ? 'DRAFT' : 'SCHEDULED' }; return getNewsByReporter(req, res); };
export const publishScheduleNews = (req, res) => publishNews(req, res);
export const deleteScheduleNews = (req, res) => deleteNewsAdmin(req, res);
export const getMyScheduleNewsCount = tryCatch(async (req, res) => {
    const { tags, state, district, location, draft } = req.body || {};
    const tf = await buildTaxonomyFilter({ state, district, tag: tags });
    if (tf.empty) return res.status(200).json({ totalDocs: 0 });
    const query = { isDeleted: false, author: req.user._id, status: draft ? 'DRAFT' : 'SCHEDULED', ...tf.filter };
    if (location) query.location = location;
    return res.status(200).json({ totalDocs: await News.countDocuments(query) });
});

function getRandomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Finds the most recently published news article and increments
 * its read counters by a random amount (800-1200).
 */
export const incrementLatestNewsReadCount = async () => {
    try {
        const latestNews = await News.findOne({
            draft: false,
            isPublished: true,
            isDeleted: false,
        })
            .sort({ post_time: -1 })
            .select("_id title news_id activity");

        if (!latestNews) {
            console.log("[news-read-boost] No eligible news found.");
            return;
        }

        const incrementValue = getRandomInt(800, 1200);

        await News.updateOne(
            { _id: latestNews._id },
            {
                $inc: {
                    "activity.total_reads": incrementValue,
                    "activity.total_today_count": incrementValue,
                },
            }
        );

        console.log(
            `[news-read-boost] "${latestNews.title}" (${latestNews.news_id}) +${incrementValue} reads`
        );
    } catch (error) {
        console.error("[news-read-boost] Failed to increment read count:", error);
    }
};