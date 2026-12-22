import mongoose, { Schema } from "mongoose";
import moment from 'moment-timezone';
import { seoSchema } from './seo.schema.js';
import { NEWS_STATUS, flagsFor, LOG_ACTIONS, STATUS_LOG_LIMIT } from '../utils/newsStatus.js';

const maxLen = (max) => (arr) => !Array.isArray(arr) || arr.length <= max;

export const newsSchema = new mongoose.Schema({
    news_id: {
        type: String,
        required: true,
        unique: true,
    },
    title: {
        type: String,
        required: true,
    },
    banner: {
        type: String,
    },
    // the media-library image behind `banner` (reference). `banner` is a copy of its url, kept in sync by utils/mediaRef.js
    bannerMedia: { type: Schema.Types.ObjectId, ref: 'Media' },
    description: {
        type: String,
    },
    content: {
        type: [],
    },
    // ── taxonomy: real references, never free text ──
    // category     >= 1 required to publish (drafts may still be saved without one)
    // subCategory  optional, may be an empty array; every entry must belong to one of the categories
    // state / district  documents of the State / District collections (a district belongs to one of the selected states)
    category: { type: [{ type: Schema.Types.ObjectId, ref: 'Category' }], default: [], validate: [maxLen(10), 'A news can have at most 10 categories'] },
    subCategory: { type: [{ type: Schema.Types.ObjectId, ref: 'Category' }], default: [], validate: [maxLen(30), 'A news can have at most 30 sub-categories'] },
    state: { type: [{ type: Schema.Types.ObjectId, ref: 'State' }], default: [], validate: [maxLen(10), 'A news can have at most 10 states'] },
    district: { type: [{ type: Schema.Types.ObjectId, ref: 'District' }], default: [], validate: [maxLen(50), 'A news can have at most 50 districts'] },
    location: {
        type: String,
    },
    // real references to the Tag collection (title, slug, SEO ...). Required (>= 1) before a news can be published,
    // max 20. The first tag is the "main" tag.
    tags: { type: [{ type: Schema.Types.ObjectId, ref: 'Tag' }], default: [], validate: [maxLen(20), 'A news can have at most 20 tags'] },
    // raw keyword suggestions from the AI tool – free text on purpose, they only become real tags when an editor picks them
    aiGeneratedTags: {
        type: [String]
    },
    // SEO keywords in BOTH languages (free text). The UI "Topic" is the `tags` reference above; these are plain keywords so a search
    // for "modi" or "मोदी" finds the same story.
    keywords: {
        hi: { type: [String], default: [] },
        en: { type: [String], default: [] },
    },
    imageRef: {
        type: String,
        default: '',
    },
    author: {
        type: Schema.Types.ObjectId,
        required: true,
        ref: 'User'
    },
    ref_reporter: {
        type: String,
        default: ""
    },
    // OPTIONAL byline: when set, the website shows this reporter (or guest reporter) as the author instead of `author`.
    // `author` stays the person who really wrote / owns the story (permissions, approval, analytics never look at `credit`).
    credit: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    is_literature: {
        type: Boolean,
        default: false,
    },
    slugHistory: { type: [String], default: undefined },

    updatedBy: {
        type: Schema.Types.ObjectId,
        ref: 'User'
    },
    post_time: {
        type: Date,
    },
    contentUpdatedAt: {
        type: Date,
        default: Date.now, // set once at creation, same as createdAt initially
    },
    activity: {
        total_reads: {
            type: Number,
            default: 0,
        },
        total_today_count: {
            type: Number,
            default: 0,
        },
    },
    isVideo: {
        type: Boolean,
        default: false,
    },
    video: {
        type: String,
        default: "",
    },
    // DERIVED from `status` by the pre-validate hook. Do not set them by hand.
    isPublished: {
        type: Boolean,
        default: false,
    },
    draft: {
        type: Boolean,
        default: true,
    },
    isDeleted: {
        default: false,
        type: Boolean,
    },
    update_stack: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'UpdateStack',
        required: true,
    },
    seo: { type: seoSchema, default: () => ({}) },
    // up to 5 other published stories linked under this one (internal linking)
    relatedNews: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'News' }], default: [], validate: [(v) => v.length <= 5, 'You can link at most 5 related stories'] },
    // story URL = /{primaryRoute.slug}/news/{slug}   (see utils/newsRoute.js). The full path is derived, never stored.
    slug: { type: String, unique: true, sparse: true },   // editable until the first publish, then locked (newsWorkflow.assertUrlEditable)
    primaryRoute: {
        kind: { type: String, enum: ['category', 'subCategory', 'state'] },
        ref: { type: mongoose.Schema.Types.ObjectId },
        slug: { type: String },
    },
    // how the story is laid out for readers
    design: { layout: { type: String, enum: ['standard', 'wide', 'immersive'], default: 'standard' } },
    // the ONE story pinned at the top of the site for a limited time (see utils/featured.js)
    featured: {
        isFeatured: { type: Boolean, default: false },
        startedAt: { type: Date },
        until: { type: Date },
        setBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    },
    // ── lifecycle (SOURCE OF TRUTH) ─────────────────────────────────────────────
    // DRAFT -> PENDING_REVIEW -> APPROVED -> SCHEDULED | PUBLISHED -> ARCHIVED   (REJECTED goes back to DRAFT)
    // Only service/newsWorkflow.js changes it. `draft`, `isPublished` and `need_approval` are DERIVED copies kept for the
    // other controllers that still read them; the pre-validate hook rewrites them from `status` on every save.
    status: { type: String, enum: NEWS_STATUS, default: 'DRAFT' },
    // THE publish date. Scheduled story: the moment the editor chose. Published directly: the moment it was published.
    // `post_time` (above) is its indexed read-copy for published stories; only the hook writes it, so the two can never differ.
    publishAt: { type: Date },
    // real wall-clock moment of the FIRST publish (differs from publishAt only for an admin back-dated story). Once set, the URL is locked.
    firstPublishedAt: { type: Date },
    archivedAt: { type: Date },
    archivedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    archiveReason: { type: String, default: '', maxLength: 300 },
    // push notification wanted when the story goes live (needed for scheduled stories, the cron has no request to read it from)
    sendNotification: { type: Boolean, default: false },
    // who / when moved it through the workflow. Capped at STATUS_LOG_LIMIT entries and never loaded unless asked for (+statusLog)
    statusLog: {
        type: [new Schema({
            action: { type: String, enum: LOG_ACTIONS, required: true },
            fromStatus: { type: String, enum: [...NEWS_STATUS, null], default: null },
            toStatus: { type: String, enum: [...NEWS_STATUS, null], default: null },
            performedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
            performedByType: { type: String, enum: ['USER', 'SYSTEM'], default: 'USER' },
            performedAt: { type: Date, default: Date.now },
            note: { type: String, default: '', maxLength: 500 },
            metadata: { type: Schema.Types.Mixed, default: {} },
        }, { _id: false })],
        default: [],
        select: false,
    },
    need_approval: { type: Boolean, default: false },          // DERIVED: status === PENDING_REVIEW
    approved_by: { type: Schema.Types.ObjectId, ref: 'User' }, // already there on News
    approved_at: { type: Date },
    rejected_reason: { type: String, default: '', maxLength: 300 },
    rejected_by: { type: Schema.Types.ObjectId, ref: 'User' },
    rejected_at: { type: Date },
}, {
    timestamps: true, // Mongoose will automatically create createdAt and updatedAt fields
    // two people saving the same story: the second save fails (VersionError -> 409) instead of silently overwriting the first.
    // every atomic status change in newsWorkflow.js bumps __v, so a stale edit form can never undo a publish / archive.
    optimisticConcurrency: true,
});

// ═══════════════════════════ INDEXES ═══════════════════════════
// Rules used below (the collection is big: every index costs RAM and slows every write):
//  1. Public reads only ever see published, not-deleted stories, so those indexes are PARTIAL: archived / draft / pending / scheduled
//     documents are not in them at all. They stay small and hot however big the backlog of unpublished work grows.
//  2. Equality fields first, the sort field last. `post_time` is the published date (= publishAt, see the hook below).
//  3. The partial filter uses `isPublished` + `isDeleted` (what every existing public query already sends), so old and new code both hit them.
//  4. One index per access path. No index repeats the prefix of another one.
const LIVE = { isPublished: true, isDeleted: false };

// home, latest, getNewses (no filter), today, sitemap, featured fallback, previous / next story
newsSchema.index({ post_time: -1 }, { partialFilterExpression: LIVE, name: 'pub_time' });
// category / sub-category pages and the home sections
newsSchema.index({ category: 1, post_time: -1 }, { partialFilterExpression: LIVE, name: 'pub_category' });
newsSchema.index({ subCategory: 1, post_time: -1 }, { partialFilterExpression: LIVE, name: 'pub_subcategory' });
// state / district pages, fetchStateNewsDistrictWise
newsSchema.index({ state: 1, post_time: -1 }, { partialFilterExpression: LIVE, name: 'pub_state' });
newsSchema.index({ district: 1, post_time: -1 }, { partialFilterExpression: LIVE, name: 'pub_district' });
// tag pages + related stories
newsSchema.index({ tags: 1, post_time: -1 }, { partialFilterExpression: LIVE, name: 'pub_tags' });
// literature section: tiny, only literature stories
newsSchema.index({ is_literature: 1, category: 1, post_time: -1 }, { partialFilterExpression: { ...LIVE, is_literature: true }, name: 'pub_literature' });
// author page / reporter performance / byline page
newsSchema.index({ author: 1, post_time: -1 }, { partialFilterExpression: LIVE, name: 'pub_author' });
newsSchema.index({ credit: 1, post_time: -1 }, { partialFilterExpression: { ...LIVE, credit: { $type: 'objectId' } }, name: 'pub_credit' });
// the ONE featured story: a handful of documents at most
newsSchema.index({ 'featured.until': -1 }, { partialFilterExpression: { 'featured.isFeatured': true }, name: 'featured_live' });
// "trending today" counters
newsSchema.index({ 'activity.total_today_count': -1 }, { partialFilterExpression: { 'activity.total_today_count': { $gt: 0 } }, name: 'today_reads' });

// ── dashboard (admin / reporter): every list is "one status, newest first" ──
newsSchema.index({ status: 1, createdAt: -1 }, { partialFilterExpression: { isDeleted: false }, name: 'dash_status' });
newsSchema.index({ author: 1, status: 1, createdAt: -1 }, { partialFilterExpression: { isDeleted: false }, name: 'dash_author_status' });
// the scheduler (every minute) and the "scheduled" calendar: only SCHEDULED documents are in this index
newsSchema.index({ publishAt: 1 }, { partialFilterExpression: { status: 'SCHEDULED' }, name: 'sched_due' });
// review queue + its badge counter: only documents waiting for review are in it
newsSchema.index({ updatedAt: -1 }, { partialFilterExpression: { need_approval: true }, name: 'review_queue' });   // need_approval === (status PENDING_REVIEW); review.controller asks for it that way
// "which stories use this image?"
newsSchema.index({ bannerMedia: 1 }, { sparse: true, name: 'banner_media' });
// news_id and slug are unique through their field definitions.
// The old text index is removed on purpose: search uses regex, which never reads a text index, but a text index is written on every save.
newsSchema.index({ slugHistory: 1 }, { sparse: true, name: 'slug_history' });
// ── Business rules that must hold for every saved document ───────────────────
// A published (non-draft) news needs at least one category. The check runs for new documents and whenever the
// category list or the draft flag changes, so old rows are never blocked by unrelated saves (views counter, etc.).
newsSchema.pre('validate', function () {
    // status is the only truth: derive the legacy flags and the indexed copy of the publish date from it
    if (this.isNew || this.isModified('status')) Object.assign(this, flagsFor(this.status));
    if (this.status === 'PUBLISHED' || this.status === 'ARCHIVED') {
        if (!this.publishAt) this.publishAt = this.post_time || new Date();
        this.post_time = this.publishAt;                      // legacy readers + the public indexes
    }
    if (this.isModified('statusLog') && this.statusLog?.length > STATUS_LOG_LIMIT) this.statusLog.splice(0, this.statusLog.length - STATUS_LOG_LIMIT);
    // an archived story can only ever go back to PUBLISHED, whoever calls save()
    if (!this.isNew && this.isModified('status') && this.$locals.fromStatus === 'ARCHIVED' && this.status !== 'PUBLISHED') {
        this.invalidate('status', 'An archived story can only be published again');
    }
    const touched = this.isNew || this.isModified('category') || this.isModified('draft');
    if (touched && !this.draft && !this.isDeleted && (!this.category || this.category.length === 0)) {
        this.invalidate('category', 'At least one category is required');
    }
    // same idea for tags: required to publish, but old rows are not blocked by unrelated saves
    const tagsTouched = this.isNew || this.isModified('tags') || this.isModified('draft');
    if (tagsTouched && !this.draft && !this.isDeleted && (!this.tags || this.tags.length === 0)) {
        this.invalidate('tags', 'At least one tag is required');
    }
    // every sub-category must belong to a selected category is enforced by utils/newsTaxonomy.js (needs a DB lookup)
    const uniq = (arr) => [...new Set((arr || []).map(String))];
    for (const f of ['category', 'subCategory', 'state', 'district', 'tags']) {
        if (this.isModified(f) && uniq(this[f]).length !== this[f].length) this.invalidate(f, `${f} contains duplicates`);
    }
});

newsSchema.post('init', function () { this.$locals.fromStatus = this.status; });

// Convert createdAt and updatedAt to IST when retrieving
newsSchema.methods.toIST = function () {
    const createdAtIST = moment(this.createdAt).tz('Asia/Kolkata').format('YYYY-MM-DD HH:mm:ss');
    const updatedAtIST = moment(this.updatedAt).tz('Asia/Kolkata').format('YYYY-MM-DD HH:mm:ss');
    return { createdAtIST, updatedAtIST };
};

const News = mongoose.model('News', newsSchema);

export default News;








// ═══════════════════════════ DATE FIELDS: WHAT EACH ONE IS FOR ═══════════════════════════
// createdAt          when the story was first saved (automatic). Dashboard lists sort by it.
// updatedAt          last change of ANY kind, even a views counter or status change (automatic).
// contentUpdatedAt   last time the story CONTENT changed. Set at creation. Shown as "Content edited".
//
// publishAt          THE publish date readers see. Scheduled: the time the editor chose (can be in the future).
//                    Published directly: the moment it was published. An admin may back-date it. Source of truth.
// post_time          read-only COPY of publishAt, written by the pre-validate hook for PUBLISHED / ARCHIVED stories only.
//                    Used by the public indexes and older code. Never set it by hand. Empty for drafts / scheduled.
// firstPublishedAt   real clock time of the FIRST publish. Set once, then the URL is locked.
//                    Differs from publishAt only when an admin back-dates a story. Never use it for sorting or display.
//
// archivedAt         when the story was archived (with archivedBy, archiveReason).
// approved_at        when a reviewer approved it (with approved_by).
// rejected_at        when a reviewer rejected it (with rejected_by, rejected_reason).
// featured.startedAt / featured.until   start and automatic end of the "pinned at the top" period.
// statusLog[].performedAt               time of each workflow step (feeds the Status history card).
//
// Which one to use:
//   show a date to readers / sort stories ........ publishAt
//   dashboard lists / "last edited" .............. createdAt, updatedAt, contentUpdatedAt
//   public queries that use the LIVE indexes ..... post_time
//   "was this story ever live?" / URL lock ....... firstPublishedAt