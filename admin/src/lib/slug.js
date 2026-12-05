// Frontend slug maker: the same steps as the backend makeSlug / uniqueSlug, without the Node-only "translate-google" package.
// (translate-google runs on Node only; in the browser it is blocked, so this calls the same Google translate service with fetch.)

const basic = (s) => String(s || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

export const shortId = (len = 5) => Array.from({ length: len }, () => Math.floor(Math.random() * 10)).join("");

/** Hindi (or any) title -> english url slug. Falls back to the raw text if translating fails. */
export const makeSlug = async (text, { from = "auto", to = "en" } = {}) => {
    const input = String(text || "").trim().slice(0, 250);
    let translated = input;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${from}&tl=${to}&dt=t&q=${encodeURIComponent(input)}`;
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) throw new Error(`translate ${res.status}`);
        const data = await res.json();
        translated = (data?.[0] || []).map((part) => part?.[0] || "").join("") || input;
    } catch { /* keep the original text */ } finally { clearTimeout(timer); }
    const slug = (basic(translated) || basic(input)).slice(0, 100).replace(/-+$/, "");
    return slug || `item-${shortId(6)}`;
};

/** Makes a slug unique: `isFree(slug)` should resolve true when the slug is not used (appends -12345 when taken). */
export const uniqueSlug = async (base, isFree) => {
    let slug = base;
    for (let i = 0; i < 5; i++) {
        let free = true;
        try { free = await isFree(slug); } catch { free = true; }   // if the check itself fails, the form's own check will show it
        if (free) return slug;
        slug = `${base}-${shortId(5)}`;
    }
    return `${base}-${Date.now()}`;
};

/* ───────────── typing in the slug field without the caret jumping to the end ───────────── */
import { flushSync } from "react-dom";

/** strict: lowercase, spaces -> "-", only a-z 0-9 and "-" (news and live). loose: lowercase + spaces -> "-" only. */
export const cleanSlug = (v, strict = true) => {
    const s = String(v).toLowerCase().replace(/\s+/g, "-");
    return strict ? s.replace(/[^a-z0-9-]/g, "") : s;
};

/**
 * onChange for the slug <Input>. React puts the caret at the end when the value it shows differs from what was typed
 * (a space turned into "-", a capital turned lowercase ...). So the caret is put back where it belongs after the update.
 *   onChange={(e) => onSlugInput(e, (v) => update({ slug: v }))}
 */
export const onSlugInput = (e, commit, strict = true) => {
    const el = e.target;
    const raw = el.value;
    const pos = el.selectionStart ?? raw.length;
    const clean = cleanSlug(raw, strict);
    const caret = cleanSlug(raw.slice(0, pos), strict).length;   // where the caret falls inside the cleaned text
    flushSync(() => commit(clean));
    if (clean !== raw && typeof el.setSelectionRange === "function") {
        const put = () => { try { el.setSelectionRange(caret, caret); } catch { /* input type without a caret */ } };
        put();
        // when the cleaned value equals the old one (a dropped symbol) React restores the field AFTER this handler: put the caret back once more
        queueMicrotask(put);
    }
};