/**
 * Generic local-draft storage. A new content type only needs a config (see draftStore.js).
 *
 * Rules that protect users' writing across deployments:
 *  - never change a type's `prefix`
 *  - `read` must understand every shape ever written: add cases, never remove them
 *  - a draft is merged over the current data, so newly added fields are filled in
 *  - a draft this code cannot read is left in storage
 */
export function createDraftStore({
    prefix,
    read,                   // stored entry -> draft data, or null
    write,                  // draft data -> stored fields
    merge = (base, draft) => ({ ...base, ...draft }),
    fields,                 // [label, getter] for the "Changed:" chips
    signature,              // optional: what makes two versions different
    titleOf,
    ttl = Infinity,         // auto-delete limits, none unless set
    max = Infinity,
    graceExisting = false,  // for adding limits to a type that had none
}) {
    const key = (id) => `${prefix}${id || "new"}`;
    const str = (v) => JSON.stringify(v ?? "");
    const sig = signature || ((d) => str(fields.map(([, get]) => get(d) ?? "")));
    const parse = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

    const clear = (id) => { try { localStorage.removeItem(key(id)); } catch { /* ignore */ } };

    // when limits first reached this browser: older drafts get a full ttl from then
    const since = () => {
        if (!graceExisting) return 0;
        try {
            const k = `draft-limits-since:${prefix}`;
            const t = Number(localStorage.getItem(k)) || Date.now();
            localStorage.setItem(k, String(t));
            return t;
        } catch { return Date.now(); }
    };
    const expired = (savedAt) => Date.now() - Math.max(savedAt, since()) > ttl;

    // applies ttl / max only; entries without a readable date are never touched
    const prune = () => {
        if (ttl === Infinity && max === Infinity) return;
        try {
            const items = Object.keys(localStorage)
                .filter((k) => k.startsWith(prefix))
                .map((k) => ({ k, savedAt: parse(k)?.savedAt }))
                .filter((x) => x.savedAt)
                .sort((a, b) => b.savedAt - a.savedAt);
            items
                .filter((x, i) => expired(x.savedAt) || (i >= max && x.savedAt >= since()))
                .forEach((x) => localStorage.removeItem(x.k));
        } catch { /* storage unavailable */ }
    };

    const save = (id, data) => {
        const payload = JSON.stringify({ savedAt: Date.now(), ...write(data, id) });
        try { localStorage.setItem(key(id), payload); }
        catch {
            prune();
            try { localStorage.setItem(key(id), payload); } catch { /* storage full */ }
        }
    };

    const peek = (id) => {
        try {
            const entry = parse(key(id));
            const data = entry && read(entry);
            if (!data) return null;
            if (expired(entry.savedAt)) { clear(id); return null; }
            return { savedAt: entry.savedAt, data };
        } catch { return null; }
    };

    return {
        save, peek, clear, prune, merge, titleOf,
        same: (draft, current) => sig(merge(current, draft)) === sig(current),
        changed: (draft, current) => {
            const next = merge(current, draft);
            return fields.filter(([, get]) => str(get(next)) !== str(get(current))).map(([label]) => label);
        },
    };
}