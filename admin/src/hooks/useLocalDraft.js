import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The whole local-draft flow.
 * store   : newsDrafts | liveDrafts
 * id      : saved story's id / slug, undefined for a new one
 * data    : what gets saved (must keep the same reference until something changes)
 * loaded  : true once the server copy is in `data`
 * onApply : puts a draft's data back into the page
 */
export default function useLocalDraft({ store, id, data, loaded, onApply }) {
    const [pending, setPending] = useState(null);       // existing story: waiting for a choice
    const [restoredAt, setRestoredAt] = useState(null); // new story: auto-restored
    const [checked, setChecked] = useState(false);
    const dirtyRef = useRef(false);                     // true only after the USER changed something
    const dataRef = useRef(data);
    const applyRef = useRef(onApply);
    dataRef.current = data;
    applyRef.current = onApply;

    const canSave = loaded && checked && !pending;

    useEffect(() => {
        if (!loaded) return;
        store.prune();
        const d = store.peek(id);
        if (d && !store.same(d.data, dataRef.current)) {
            if (!id) {                                    // nothing to compare with: just bring it back
                applyRef.current(store.merge(dataRef.current, d.data));
                dirtyRef.current = true;
                setRestoredAt(d.savedAt);
            } else setPending(d);
        } else if (d) store.clear(id);
        setChecked(true);
    }, [loaded, id, store]);

    // save 0.8s after the last change
    useEffect(() => {
        if (!canSave || !dirtyRef.current) return undefined;
        const t = setTimeout(() => { if (dirtyRef.current) store.save(id, data); }, 800);
        return () => clearTimeout(t);
    }, [data, canSave, id, store]);

    // flush if the tab is closed inside that 0.8s
    useEffect(() => {
        const flush = () => { if (canSave && dirtyRef.current) store.save(id, dataRef.current); };
        window.addEventListener("pagehide", flush);
        return () => window.removeEventListener("pagehide", flush);
    }, [canSave, id, store]);

    const markDirty = useCallback(() => { dirtyRef.current = true; }, []);
    const clear = () => { dirtyRef.current = false; store.clear(id); };

    return {
        checked,
        locked: Boolean(pending),
        pending,
        restoredAt,
        parts: pending ? store.changed(pending.data, data) : [],
        draftTitle: pending ? store.titleOf(pending.data)?.trim() : "",
        markDirty,
        clear,
        restore: () => { applyRef.current(store.merge(dataRef.current, pending.data)); dirtyRef.current = true; setPending(null); },
        discard: () => { clear(); setPending(null); },
        startFresh: (reset) => { clear(); setRestoredAt(null); reset(); },
        dismiss: () => setRestoredAt(null),
    };
}