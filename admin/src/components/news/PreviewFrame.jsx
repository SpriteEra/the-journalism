import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * An iframe that shows React children. It has its own screen width, so
 * sm: / md: / lg: classes follow the frame, not the browser window.
 */
export default function PreviewFrame({ children, title, className, onEscape }) {
    const [doc, setDoc] = useState(null);

    useEffect(() => {
        if (!doc) return undefined;
        // give the frame the same CSS, fonts and theme as the app
        document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => doc.head.appendChild(node.cloneNode(true)));
        [["documentElement", doc.documentElement], ["body", doc.body]].forEach(([key, target]) => {
            Array.from(document[key].attributes)
                .filter((a) => a.name !== "style")
                .forEach((a) => target.setAttribute(a.name, a.value));
        });
        return () => { doc.head.innerHTML = ""; };
    }, [doc]);

    useEffect(() => {
        if (!doc) return undefined;
        const onKey = (e) => { if (e.key === "Escape") onEscape?.(); };
        doc.addEventListener("keydown", onKey);
        return () => doc.removeEventListener("keydown", onKey);
    }, [doc, onEscape]);

    return (
        <iframe
            title={title}
            className={className}
            srcDoc='<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>'
            onLoad={(e) => setDoc(e.currentTarget.contentDocument)}
        >
            {doc && createPortal(children, doc.body)}
        </iframe>
    );
}