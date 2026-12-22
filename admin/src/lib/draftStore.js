import { createDraftStore } from "./createDraftStore.js";

const blocksOf = (c) => ((Array.isArray(c) ? c[0] : c)?.blocks || []).map((b) => b.data);
export const blocksSig = (c) => JSON.stringify(blocksOf(c));

const LIMITS = { ttl: 3 * 24 * 3600_000, max: 10 }; // 3 days, 10 drafts

// ── news: stored as { savedAt, newsId, blog }, same as before ──
export const newsDrafts = createDraftStore({
    prefix: "blog:",
    ...LIMITS,
    read: (e) => e.blog ?? e.data ?? null,
    write: (blog, id) => ({ newsId: id || null, blog }),
    titleOf: (b) => b.title,
    signature: (b = {}) => JSON.stringify([
        b.title, b.description, b.banner, b.bannerMedia, b.imageRef, b.location, b.ref_reporter,
        b.slug, b.primaryRoute, b.layout, b.video, b.isVideo, b.is_literature,
        b.breaking_news, b.sendNotification, b.credit, b.seo, b.related, b.feature,
        b.tags, b.keywords, b.aiGeneratedTags, b.category, b.subCategory, b.state, b.district,
        b.post_time,
        blocksOf(b.content),
    ].map((v) => v ?? "")),
    fields: [
        ["Title", (b) => b.title],
        ["Short description", (b) => b.description],
        ["Banner image", (b) => [b.banner, b.bannerMedia]],
        ["Image caption", (b) => b.imageRef],
        ["Article body", (b) => blocksOf(b.content)],
        ["Topics", (b) => b.tags],
        ["Keywords", (b) => b.keywords],
        ["Category & place", (b) => [b.category, b.subCategory, b.state, b.district, b.location]],
        ["Story link", (b) => [b.slug, b.primaryRoute]],
        ["Credit", (b) => b.credit],
        ["Video", (b) => [b.video, b.isVideo]],
        ["Advanced settings", (b) => [b.seo, b.related, b.feature, b.layout]],
        ["Publishing options", (b) => [b.breaking_news, b.sendNotification, b.post_time]],
    ],
});

// ── live news: stored as { savedAt, f, content, cover }, same as before ──
export const liveDrafts = createDraftStore({
    prefix: "live-draft:",
    ...LIMITS,
    graceExisting: true,      // drafts saved before the limits are not removed at once
    read: (e) => (e.f ? { f: e.f, content: e.content, cover: e.cover } : null),
    write: (data) => data,
    merge: (base, draft) => ({
        f: { ...base.f, ...draft.f, seo: { ...base.f.seo, ...draft.f?.seo } },
        content: draft.content || base.content,
        cover: draft.cover && typeof draft.cover === "object" ? draft.cover : base.cover, // old drafts stored a string
    }),
    titleOf: (d) => d.f?.title,
    fields: [
        ["Title", (d) => d.f.title],
        ["Description", (d) => d.f.description],
        ["Cover image", (d) => d.cover?.id || d.cover?.url],
        ["Image alt text", (d) => d.f.imageAlt],
        ["Story", (d) => blocksOf(d.content)],
        ["Tags", (d) => (d.f.tags || []).map((t) => t.title)],
        ["SEO", (d) => d.f.seo],
        ["Page address", (d) => d.f.slug],
        ["Credit", (d) => d.f.credit?._id || d.f.credit],
        ["Publishing options", (d) => [d.f.mode, d.f.startTime]],
    ],
});

// old names, so BlogEditor.jsx and PublishForm.jsx need no change
export const pruneDrafts = newsDrafts.prune;
export const saveLocalDraft = newsDrafts.save;
export const clearLocalDraft = newsDrafts.clear;
export const sameDraft = newsDrafts.same;