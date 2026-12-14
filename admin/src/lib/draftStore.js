const PREFIX = "blog:";
const TTL = 3 * 24 * 3600_000;   // drafts older than 3 days are dropped
const MAX = 10;                  // keep at most 10 local drafts

export const draftKey = (id) => `${PREFIX}${id || "new"}`;

export function pruneDrafts() {
    try {
        localStorage.removeItem("blog");   // the old shared key from before
        const items = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k?.startsWith(PREFIX)) continue;
            let savedAt = 0;
            try { savedAt = JSON.parse(localStorage.getItem(k))?.savedAt || 0; } catch { /* corrupt */ }
            items.push({ k, savedAt });
        }
        const now = Date.now();
        items.filter((x) => !x.savedAt || now - x.savedAt > TTL).forEach((x) => localStorage.removeItem(x.k));
        items
            .filter((x) => x.savedAt && now - x.savedAt <= TTL)
            .sort((a, b) => b.savedAt - a.savedAt)
            .slice(MAX)
            .forEach((x) => localStorage.removeItem(x.k));
    } catch { /* storage unavailable */ }
}

export function saveLocalDraft(id, blog) {
    const payload = JSON.stringify({ savedAt: Date.now(), newsId: id || null, blog });
    try { localStorage.setItem(draftKey(id), payload); }
    catch {                                   // quota full: clean up and try once more
        pruneDrafts();
        try { localStorage.setItem(draftKey(id), payload); } catch { /* give up quietly */ }
    }
}

/** Returns the saved blog, or null. `serverUpdatedAt`: a draft older than the server copy is ignored. */
export function loadLocalDraft(id, serverUpdatedAt) {
    try {
        const raw = localStorage.getItem(draftKey(id));
        if (!raw) return null;
        const d = JSON.parse(raw);
        const stale = !d?.blog || Date.now() - d.savedAt > TTL ||
            (id && serverUpdatedAt && d.savedAt < +new Date(serverUpdatedAt));
        if (stale) { localStorage.removeItem(draftKey(id)); return null; }
        return d.blog;
    } catch { return null; }
}

export const clearLocalDraft = (id) => { try { localStorage.removeItem(draftKey(id)); } catch { /* ignore */ } };

// read a draft WITHOUT deleting it because of the server's date (the user decides)
export function peekLocalDraft(id) {
    try {
        const raw = localStorage.getItem(draftKey(id));
        if (!raw) return null;
        const d = JSON.parse(raw);
        if (!d?.blog || Date.now() - d.savedAt > TTL) { localStorage.removeItem(draftKey(id)); return null; }
        return d; // { savedAt, newsId, blog }
    } catch { return null; }
}

const blocksOf = (c) => ((Array.isArray(c) ? c[0] : c)?.blocks || []).map((b) => b.data);
const sig = (b = {}) => JSON.stringify([
    b.title, b.description, b.banner, b.bannerMedia, b.imageRef, b.location, b.ref_reporter,
    b.slug, b.primaryRoute, b.layout, b.video, b.isVideo, b.is_literature,
    b.breaking_news, b.sendNotification, b.credit, b.seo, b.related, b.feature,
    b.tags, b.keywords, b.aiGeneratedTags, b.category, b.subCategory, b.state, b.district,
    b.post_time,
    blocksOf(b.content),
].map((v) => v ?? ""));
export const sameDraft = (a, b) => sig(a) === sig(b);