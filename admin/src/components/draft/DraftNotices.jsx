import { useEffect, useRef } from "react";
import { History, RotateCcw, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "../ui";

const timeAgo = (ms) => {
    const s = Math.max(1, Math.round((Date.now() - ms) / 1000));
    if (s < 60) return "just now";
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} hour${h > 1 ? "s" : ""} ago`;
    const d = Math.round(h / 24);
    return `${d} day${d > 1 ? "s" : ""} ago`;
};

// existing story: a different local draft exists, the user chooses
const DraftBanner = ({ local, serverUpdatedAt }) => {
    const { pending, parts, draftTitle, restore, discard } = local;
    const serverNewer = serverUpdatedAt && +new Date(serverUpdatedAt) > pending.savedAt;

    return (
        <div className="sticky top-15 z-30 mb-3 rounded-xl border border-warning/40 bg-warning-soft p-3 shadow-card sm:p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex min-w-0 gap-3">
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-warning/20 text-warning">
                        <History className="size-4" />
                    </span>
                    <div className="min-w-0 space-y-1.5">
                        <p className="text-sm font-semibold text-fg">You have unsaved changes on this device</p>
                        <p className="text-xs text-fg-muted">
                            Saved {timeAgo(pending.savedAt)} ({new Date(pending.savedAt).toLocaleString()}). Showing the version saved on the server.
                        </p>
                        {draftTitle && (
                            <p className="hindi-font line-clamp-1 text-xs text-fg-muted">Your title: <b className="text-fg">{draftTitle}</b></p>
                        )}
                        {parts.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                <span className="text-xs text-fg-muted">Changed:</span>
                                {parts.map((p) => (
                                    <span key={p} className="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-fg">{p}</span>
                                ))}
                            </div>
                        )}
                        {serverNewer && (
                            <p className="flex items-start gap-1.5 text-xs font-medium text-danger">
                                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                                The saved version was updated after your changes, so restoring will replace those newer edits.
                            </p>
                        )}
                    </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                    <Button type="button" leftIcon={RotateCcw} onClick={restore}>Restore My Changes</Button>
                    <Button type="button" variant="outline" leftIcon={Trash2} onClick={discard}>Discard Local Changes</Button>
                </div>
            </div>
        </div>
    );
};

// new story: the draft was restored automatically
const RestoredBar = ({ at, onFresh, onClose }) => (
    <div className="sticky top-15 z-30 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2 px-3 py-2 shadow-card">
        <p className="flex items-center gap-2 text-sm text-fg">
            <History className="size-4 text-fg-subtle" />
            Your unsaved draft from <b>{timeAgo(at)}</b> was restored.
        </p>
        <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" leftIcon={Trash2} onClick={onFresh}>Start fresh</Button>
            <Button type="button" size="sm" variant="ghost" onClick={onClose}>Dismiss</Button>
        </div>
    </div>
);

export default function DraftNotices({ local, serverUpdatedAt, onReset }) {
    if (local.pending) return <DraftBanner local={local} serverUpdatedAt={serverUpdatedAt} />;
    if (local.restoredAt) {
        return <RestoredBar at={local.restoredAt} onFresh={() => local.startFresh(onReset)} onClose={local.dismiss} />;
    }
    return null;
}

// locks everything inside while `locked` is true (mouse + keyboard + screen readers)
export const LockedArea = ({ locked, children }) => {
    const ref = useRef(null);

    useEffect(() => {
        if (ref.current) ref.current.inert = locked;
    }, [locked]);

    return (
        <div className="relative" ref={ref} aria-hidden={locked || undefined}>
            <div className={locked ? "pointer-events-none select-none opacity-60" : undefined}>{children}</div>
            {locked && (
                <div className="absolute inset-0 z-20 flex items-start justify-center rounded-xl bg-surface/50 pt-24 backdrop-blur-[1px]">
                    <p className="rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium text-fg shadow-card">
                        Choose “Restore My Changes” or “Discard Local Changes” above to continue editing
                    </p>
                </div>
            )}
        </div>
    );
};