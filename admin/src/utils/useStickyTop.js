import { useEffect, useState } from "react";

/**
 * Keeps a sticky column visible: under the header if it is shorter than the screen,
 * or pinned at its own bottom if it is taller, so the whole column can be read.
 * Use the returned number as an inline `top` on an element with `lg:sticky`.
 *
 * @param {React.RefObject<HTMLElement>} ref   the sticky element
 * @param {Array} deps                         re-measure when these change (loading, data, ...)
 * @param {number} header                      sticky header height in px
 * @param {number} gap                         space left at the bottom in px
 */
export default function useStickyTop(ref, deps = [], header = 72, gap = 16) {
    const [top, setTop] = useState(header);

    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const update = () => setTop(Math.min(header, window.innerHeight - el.offsetHeight - gap));
        update();
        const ro = new ResizeObserver(update); // the element can grow after it mounts
        ro.observe(el);
        window.addEventListener("resize", update);
        return () => {
            ro.disconnect();
            window.removeEventListener("resize", update);
        };
    }, [ref, header, gap, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps

    return top;
}