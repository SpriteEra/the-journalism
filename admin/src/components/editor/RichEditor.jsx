import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import EditorJS from "@editorjs/editorjs";
import { marked } from "marked";
import { tools } from "../../utils/EditorTools.jsx";
import MediaPicker from "../media/MediaPicker.jsx";
import MediaImageTool from "./MediaImageTool.js";

/** News stores its body as [ {time, blocks, version} ]; accept that, the bare object, or nothing. */
export const toEditorData = (content) => {
    const d = Array.isArray(content) ? content[0] : content;
    return d && Array.isArray(d.blocks) ? d : { blocks: [] };
};

const signature = (d) => JSON.stringify((d?.blocks || []).map((b) => [b.type, b.data, b.tunes]));

// one undo step = the full block list as text
const snapshot = (d) =>
    JSON.stringify((d?.blocks || []).map((b) => ({ id: b.id, type: b.type, data: b.data, tunes: b.tunes })));
const MAX_HISTORY = 100;

// Markdown paste (ChatGPT, Gemini, Claude ... often copy plain Markdown)
const BLOCK_HTML = /<(h[1-6]|ul|ol|table|pre|blockquote|hr)[\s>]/i;
const MD_HINT =
    /^(\s{0,3}#{1,6}\s+\S|\s*[-*+]\s+\S|\s*\d+[.)]\s+\S|\s*>\s?\S|\s*```|\s*\|.+\|\s*$)|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\s]+\)/m;

const markdownToHtml = (md) => {
    const html = marked.parse(md, { gfm: true, async: false });
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("a[href]").forEach((a) => {
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener noreferrer");
    });
    // Editor.js keeps <b>/<i>, not <strong>/<em>
    doc.querySelectorAll("strong, em").forEach((el) => {
        const tag = doc.createElement(el.tagName === "STRONG" ? "b" : "i");
        tag.append(...el.childNodes);
        el.replaceWith(tag);
    });
    return doc.body.innerHTML.trim();   // no extra blank block at the end
};

/**
 * The one Editor.js setup for the whole app.
 * initialData : read once, on mount (change `key` to load other content)
 * onChange    : (data) => {}, only when the content really changed
 * onReady     : (editorInstance) => {}
 * ref         : save(), undo(), redo(), cancelPending()
 */
const RichEditor = forwardRef(function RichEditor(
    { initialData, onChange, onReady, placeholder = "Let's write an awesome news", ...props },
    ref
) {
    const wrapper = useRef(null);
    const editorRef = useRef(null);
    const historyApi = useRef(null);
    const timer = useRef(null);
    const callbacks = useRef({});
    callbacks.current = { onChange, onReady };

    // media library popup for image blocks
    const [pickerOpen, setPickerOpen] = useState(false);
    const pickResolve = useRef(null);     // set while an image block is waiting for a picture

    const openPicker = () => new Promise((resolve) => {
        pickResolve.current?.(null);
        pickResolve.current = resolve;
        setPickerOpen(true);
    });
    const finishPick = (pick) => {
        pickResolve.current?.(pick);
        pickResolve.current = null;
    };
    const closePicker = () => {
        finishPick(null);                 // does nothing if an image was already chosen
        setPickerOpen(false);
    };

    useImperativeHandle(ref, () => ({
        save: async () => {
            const editor = editorRef.current;
            if (!editor) return null;
            await editor.isReady;
            return editor.save();
        },
        undo: () => historyApi.current?.step(-1),
        redo: () => historyApi.current?.step(1),
        cancelPending: () => clearTimeout(timer.current),
    }), []);

    useEffect(() => {
        const root = wrapper.current;
        const holder = document.createElement("div"); // own node per instance, so remounts never stack editors
        root.appendChild(holder);

        const data = toEditorData(initialData);
        let lastSig = "";
        let alive = true;
        let ready = false;
        let busy = false;            // an undo / redo step is running
        let allSelected = false;     // true after Ctrl+A, until the selection changes
        let resending = false;       // true while we re-send a converted Markdown paste
        const stack = [];
        let index = -1;

        const record = (d) => {
            const s = snapshot(d);
            if (stack[index] === s) return;
            stack.splice(index + 1);             // a new edit removes the redo steps
            stack.push(s);
            if (stack.length > MAX_HISTORY) stack.shift();
            index = stack.length - 1;
        };

        const commit = (d) => {
            record(d);
            const sig = signature(d);
            if (sig === lastSig) return;
            lastSig = sig;
            callbacks.current.onChange?.(d);
        };

        const editor = new EditorJS({
            holder,
            data,
            tools: {
                ...tools,
                image: {
                    ...tools.image,
                    class: MediaImageTool,
                    config: { ...tools.image.config, openPicker },
                },
            },
            placeholder,
            onChange: () => {
                clearTimeout(timer.current);
                timer.current = setTimeout(async () => {
                    try {
                        const next = await editor.save();
                        if (alive && ready) commit(next);
                    } catch { /* ignore */ }
                }, 700);
            },
            onReady: async () => {
                if (!alive) return;
                try {
                    const first = await editor.save();   // first undo step = what is on screen now
                    if (!alive) return;
                    record(first);
                    lastSig = signature(first);
                    ready = true;
                    callbacks.current.onReady?.(editor);
                } catch { /* ignore */ }
            },
        });
        editorRef.current = editor;

        // dir = -1 undo, +1 redo
        const step = async (dir) => {
            if (!alive || !ready || busy) return;
            busy = true;
            try {
                clearTimeout(timer.current);
                commit(await editor.save());             // keep edits still waiting for the debounce
                const next = index + dir;
                if (next < 0 || next >= stack.length) return;
                index = next;
                await editor.render({ blocks: JSON.parse(stack[next]) });
                const d = await editor.save();
                stack[next] = snapshot(d);
                lastSig = signature(d);
                callbacks.current.onChange?.(d);
                try { editor.caret.setToLastBlock("end"); } catch { /* no block to focus */ }
            } catch { /* ignore */ } finally {
                busy = false;
            }
        };
        historyApi.current = { step };

        const clearAll = (typed = "") => {
            editor.blocks.clear();
            if (editor.blocks.getBlocksCount() === 0) editor.blocks.insert("paragraph");
            allSelected = false;
            // the new block is not focusable yet; without focus Ctrl+Z would not reach the editor
            setTimeout(() => {
                if (!alive) return;
                editor.caret.setToFirstBlock("start");
                if (typed) document.execCommand("insertText", false, typed);
            }, 50);
        };

        // Editor.js can drop focus to <body> (after a paste or delete), so remember that the user is in here
        let inside = false;
        const track = (e) => { inside = root.contains(e.target); };

        const onKeyDown = (e) => {
            if (!ready || pickResolve.current) return;   // the picker is open
            if (!root.contains(e.target) && !(inside && e.target === document.body)) return;
            // inputs and textareas keep the browser's own Ctrl+A / undo
            if (e.target?.tagName === "INPUT" || e.target?.tagName === "TEXTAREA") return;

            const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
            const key = e.key.toLowerCase();

            if (mod && (key === "z" || key === "y")) {
                e.preventDefault();
                e.stopPropagation();
                step(key === "y" || e.shiftKey ? 1 : -1);
                return;
            }

            if (mod && key === "a") {                    // Ctrl+A selects only the editor content
                e.preventDefault();
                e.stopPropagation();
                const range = document.createRange();
                range.selectNodeContents(holder.querySelector(".codex-editor__redactor") || holder);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
                allSelected = true;
                return;
            }

            if (!allSelected) return;
            const sel = window.getSelection();
            if (!sel || sel.isCollapsed) { allSelected = false; return; }

            if (e.key === "Backspace" || e.key === "Delete") {
                e.preventDefault();
                e.stopPropagation();
                clearAll();
            } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault();
                e.stopPropagation();
                clearAll(e.key);
            } else if (e.key.startsWith("Arrow") || e.key === "Escape") {
                allSelected = false;
            }
        };

        const onCut = (e) => {
            if (!allSelected) return;
            e.preventDefault();
            e.stopPropagation();
            e.clipboardData?.setData("text/plain", window.getSelection()?.toString() || "");
            clearAll();
        };

        const onMouseDown = () => { allSelected = false; };

        const onPaste = (e) => {
            if (resending || !ready) return;
            const text = e.clipboardData?.getData("text/plain") || "";
            const html = e.clipboardData?.getData("text/html") || "";

            const at = editor.blocks.getCurrentBlockIndex();
            const current = editor.blocks.getBlockByIndex(at);

            // 1) checklist block: one line per item
            if (current?.name === "checklist") {
                const lines = text
                    .split(/\r?\n/)
                    .map((l) => l.replace(/^\s*(?:[-*•]|\[[ xX]?\])\s*/, "").trim())
                    .filter(Boolean);
                if (lines.length < 2) return;

                e.preventDefault();   // must be synchronous
                e.stopPropagation();
                current.save().then((saved) => {
                    const existing = (saved?.data?.items || []).filter((i) => i.text?.trim());
                    const added = lines.map((t) => ({ text: t, checked: false }));
                    editor.blocks.insert("checklist", { items: [...existing, ...added] }, undefined, at, true, true);
                });
                return;
            }

            // 2) never touch code blocks, inputs or textareas
            if (current?.name === "code") return;
            if (e.target?.tagName === "INPUT" || e.target?.tagName === "TEXTAREA") return;

            // 3) Markdown (no real HTML blocks in the clipboard): convert, then let Editor.js paste the HTML
            if (!text || BLOCK_HTML.test(html) || !MD_HINT.test(text)) return;

            const dt = new DataTransfer();
            dt.setData("text/html", markdownToHtml(text));
            dt.setData("text/plain", text);
            const evt = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
            if (!evt.clipboardData) return;

            e.preventDefault();
            e.stopPropagation();
            resending = true;
            try {
                (e.target instanceof Element ? e.target : document.activeElement).dispatchEvent(evt);
            } finally {
                resending = false;
            }
        };

        // capture phase so these run before Editor.js's own handlers
        document.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("focusin", track, true);
        document.addEventListener("mousedown", track, true);
        root.addEventListener("paste", onPaste, true);
        root.addEventListener("cut", onCut, true);
        root.addEventListener("mousedown", onMouseDown);

        return () => {
            alive = false;
            clearTimeout(timer.current);
            document.removeEventListener("keydown", onKeyDown, true);
            document.removeEventListener("focusin", track, true);
            document.removeEventListener("mousedown", track, true);
            root.removeEventListener("paste", onPaste, true);
            root.removeEventListener("cut", onCut, true);
            root.removeEventListener("mousedown", onMouseDown);
            editorRef.current = null;
            historyApi.current = null;
            Promise.resolve(editor.isReady)
                .then(() => editor.destroy?.())
                .catch(() => { /* already destroyed */ })
                .finally(() => holder.remove());
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    return (
        <>
            <div ref={wrapper} {...props} />
            <MediaPicker
                open={pickerOpen}
                onClose={closePicker}
                onSelect={finishPick}
                title="Select image"
            />
        </>
    );
});

export default RichEditor;