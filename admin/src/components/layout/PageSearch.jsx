import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
    ActivitySquare, Archive, BarChart3, CalendarCheck, CalendarClock, CalendarCog, CalendarDays, CornerDownLeft,
    FilePlus2, FileText, FolderTree, Images, KeyRound, LayoutGrid, LayoutList, Megaphone, PlaySquare, Radio, Rss,
    Save, ScrollText, Search, ShieldCheck, Sparkles, Tags, Trash2, Trophy, Upload, UserCog, UserPlus, Users, Video,
} from "lucide-react";
import usePermission from "../../hooks/usePermission";
import { cn } from "../../lib/cn";

const LIVE_MANAGE = ["live.manage.own", "live.manage.any"];
const GALLERY = ["gallery.manage.own", "gallery.manage.any"];
const EVENTS = ["event.manage.own", "event.manage.any"];
const NEWS_VIEW = ["news.view.own", "news.view.all"];

/**
 * Every page a person can jump to.
 *  perm  = ANY of these permissions opens it (same as the route in App.jsx). No perm = everybody.
 *  needs = ALL of these are also required.
 *  words = extra search words.
 * Keep `perm` identical to the <ProtectedRoute permission=...> of the route.
 */
const PAGES = [
    // ── Newsroom ──
    { label: "Overview", to: "/dashboard", icon: LayoutGrid, group: "Newsroom", perm: ["analytics.view"], words: "home dashboard" },
    { label: "News", to: "/dashboard/news", icon: FileText, group: "Newsroom", perm: NEWS_VIEW, words: "stories articles" },
    { label: "Create news", to: "/dashboard/news/create", icon: FilePlus2, group: "Newsroom", perm: ["news.create"], words: "new write add story" },
    { label: "Drafts", to: "/dashboard/draft-news", icon: Save, group: "Newsroom", perm: NEWS_VIEW },
    { label: "Scheduled", to: "/dashboard/schedule-news", icon: CalendarClock, group: "Newsroom", perm: ["news.schedule"] },
    { label: "Archived", to: "/dashboard/archived-news", icon: Archive, group: "Newsroom", perm: ["news.publish", "news.edit_archived"] },
    { label: "Review queue", to: "/dashboard/review-news", icon: ShieldCheck, group: "Newsroom", perm: ["news.approve"], words: "approve pending" },
    { label: "Live news", to: "/dashboard/live", icon: Radio, group: "Newsroom", perm: ["live.create", ...LIVE_MANAGE] },
    { label: "New live news", to: "/dashboard/live/new", icon: Radio, group: "Newsroom", perm: ["live.create"] },

    // ── Media ──
    { label: "Media library", to: "/dashboard/media", icon: Images, group: "Media", perm: ["media.view", "media.upload"], words: "images files" },
    { label: "Upload media", to: "/dashboard/media/new", icon: Upload, group: "Media", perm: ["media.upload"], words: "image add" },
    { label: "Shorts & videos", to: "/dashboard/short-videos", icon: PlaySquare, group: "Media", perm: ["video.create", "video.manage.own", "video.manage.any", "video.shorts.manage"] },
    { label: "New short video", to: "/dashboard/short-videos/new", icon: PlaySquare, group: "Media", perm: ["video.create"] },
    { label: "YouTube news", to: "/dashboard/videos", icon: Video, group: "Media", perm: ["yt.manage"], words: "youtube video" },
    { label: "Add YouTube video", to: "/dashboard/videos/create", icon: Video, group: "Media", perm: ["yt.manage"] },

    // ── Content setup ──
    { label: "Categories", to: "/dashboard/categories", icon: FolderTree, group: "Content setup", perm: ["taxonomy.view"], words: "states districts sections" },
    { label: "Home sections", to: "/dashboard/home-sections", icon: LayoutList, group: "Content setup", perm: ["taxonomy.view"], needs: ["homeSection.manage"] },
    { label: "Topics", to: "/dashboard/tags", icon: Tags, group: "Content setup", perm: ["taxonomy.view"], words: "tags" },
    { label: "Banner ads", to: "/dashboard/ads/banner-ads", icon: Megaphone, group: "Content setup", perm: ["ads.manage"], words: "advertising" },
    { label: "Side ads", to: "/dashboard/ads/side-ads", icon: Megaphone, group: "Content setup", perm: ["ads.manage"], words: "advertising square" },
    { label: "Ora AI", to: "/dashboard/ora-ai", icon: Sparkles, group: "Content setup", perm: ["tools.ai"], words: "trends keywords" },

    // ── Team & insights ──
    { label: "Analytics", to: "/dashboard/analytics", icon: BarChart3, group: "Team & insights", perm: ["analytics.view", "reporter.performance.own", "reporter.performance.all"], words: "reads stats" },
    { label: "Live analytics", to: "/dashboard/live-analytics", icon: ActivitySquare, group: "Team & insights", perm: ["analytics.view"], words: "realtime" },
    { label: "Team performance", to: "/dashboard/team-performance", icon: Trophy, group: "Team & insights", perm: ["reporter.performance.all"] },
    { label: "Reporters", to: "/dashboard/reporters", icon: Users, group: "Team & insights", perm: ["user.view"], words: "users team" },
    { label: "Add reporter", to: "/dashboard/reporters/new", icon: UserPlus, group: "Team & insights", perm: ["user.create"], words: "new user" },
    { label: "Roles & permissions", to: "/dashboard/roles", icon: KeyRound, group: "Team & insights", perm: ["role.view"], words: "access" },
    { label: "Activity logs", to: "/dashboard/activity-logs", icon: ScrollText, group: "Team & insights", perm: ["logs.view", "logs.user.view"], words: "audit history" },
    { label: "Trash", to: "/dashboard/trash", icon: Trash2, group: "Team & insights", perm: ["trash.view.own", "trash.view.all"], words: "deleted restore" },
    { label: "My profile", to: "/dashboard/profile", icon: UserCog, group: "Team & insights", words: "account password" },

    // ── Other pages (routes that exist but are not in the sidebar) ──
    // { label: "Breaking news", to: "/dashboard/breaking-news", icon: Rss, group: "Other pages", perm: ["breaking.manage"] },
    // { label: "Photo gallery", to: "/dashboard/photo-gallery", icon: Images, group: "Other pages", perm: GALLERY },
    // { label: "Draft photo gallery", to: "/dashboard/draft-photo-gallery", icon: Images, group: "Other pages", perm: GALLERY },
    // { label: "Create photo gallery", to: "/dashboard/photo-gallery/create", icon: Images, group: "Other pages", perm: ["gallery.create"] },
    // { label: "Events", to: "/dashboard/events", icon: CalendarCheck, group: "Other pages", perm: EVENTS },
    // { label: "Create event", to: "/dashboard/events/create", icon: CalendarCheck, group: "Other pages", perm: ["event.create"] },
    // { label: "Event categories", to: "/dashboard/admin-events", icon: CalendarCog, group: "Other pages", perm: ["event.category.manage"] },
    // { label: "Panchang", to: "/dashboard/panchang", icon: CalendarDays, group: "Other pages", perm: ["panchang.manage"] },
    // { label: "In-news ads", to: "/dashboard/ads/ads-innews", icon: Megaphone, group: "Other pages", perm: ["ads.manage"] },
    // { label: "Title ads", to: "/dashboard/ads/title-ads", icon: Megaphone, group: "Other pages", perm: ["ads.manage"] },
];

const norm = (s) => String(s || "").toLowerCase().trim();

export default function PageSearch() {
    const { can, canAny } = usePermission();
    const { t } = useTranslation();
    const navigate = useNavigate();

    const [open, setOpen] = useState(false);
    const [q, setQ] = useState("");
    const [active, setActive] = useState(0);
    const inputRef = useRef(null);
    const listRef = useRef(null);

    // only pages this person has permission for
    const pages = useMemo(
        () =>
            PAGES.filter((p) => {
                if (p.perm?.length && !canAny(p.perm)) return false;                    // none of the needed permissions
                if (p.needs?.length && !p.needs.every((k) => can(k))) return false;     // a required one is missing
                return true;
            }),
        [can, canAny]
    );

    const results = useMemo(() => {
        const term = norm(q);
        if (!term) return pages;
        return pages
            .map((p) => {
                const label = norm(t(p.label));
                const group = norm(t(p.group));
                const words = norm(p.words);
                let score = -1;
                if (label.startsWith(term)) score = 4;
                else if (label.split(/\s+/).some((w) => w.startsWith(term))) score = 3;
                else if (label.includes(term)) score = 2;
                else if (words.includes(term)) score = 1;
                else if (group.includes(term)) score = 0;
                return { p, score };
            })
            .filter((r) => r.score >= 0)
            .sort((a, b) => b.score - a.score)
            .map((r) => r.p);
    }, [pages, q, t]);

    const close = () => { setOpen(false); setQ(""); setActive(0); };
    const go = (p) => { if (!p) return; close(); navigate(p.to); };

    // Ctrl/Cmd + K
    useEffect(() => {
        const onKey = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setOpen((v) => !v);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 0); }, [open]);
    useEffect(() => { setActive(0); }, [q]);
    useEffect(() => {
        listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
    }, [active]);

    const onKeyDown = (e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
        else if (e.key === "Enter") { e.preventDefault(); go(results[active]); }
        else if (e.key === "Escape") { e.preventDefault(); close(); }
    };

    return (
        <>
            {/* trigger: icon on small screens, search field on large */}
            <button
                type="button"
                onClick={() => setOpen(true)}
                aria-label={t("Search pages")}
                className="grid size-9 place-items-center rounded-lg text-fg-subtle hover:bg-surface-2 hover:text-fg focus-ring lg:hidden"
            >
                <Search className="size-5" />
            </button>
            <button
                type="button"
                onClick={() => setOpen(true)}
                aria-label={t("Search pages")}
                className="hidden h-9 w-56 items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-3 text-sm text-fg-subtle hover:bg-surface-2 focus-ring lg:flex"
            >
                <Search className="size-4 shrink-0" />
                <span className="flex-1 truncate text-left">{t("Search pages…")}</span>
                <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] font-medium">Ctrl K</kbd>
            </button>

            {/* portal: the header has backdrop-blur, which would trap a fixed overlay inside it */}
            {open && createPortal(
                <div className="fixed inset-0 z-[120] flex items-start justify-center px-3 pt-[12vh]" role="dialog" aria-modal="true" aria-label={t("Search pages")}>
                    <div className="absolute inset-0 bg-overlay" onClick={close} aria-hidden />
                    <div className="relative w-full max-w-lg overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
                        <div className="flex items-center gap-2 border-b border-line px-3">
                            <Search className="size-4 shrink-0 text-fg-subtle" />
                            <input
                                ref={inputRef}
                                value={q}
                                onChange={(e) => setQ(e.target.value)}
                                onKeyDown={onKeyDown}
                                placeholder={t("Search pages…")}
                                className="h-12 w-full bg-transparent text-sm text-fg outline-none placeholder:text-fg-faint"
                                aria-label={t("Search pages")}
                            />
                            <kbd className="rounded border border-line px-1.5 py-0.5 text-[10px] text-fg-subtle">Esc</kbd>
                        </div>

                        <ul ref={listRef} className="max-h-80 overflow-y-auto p-1.5">
                            {results.length === 0 && (
                                <li className="px-3 py-8 text-center text-sm text-fg-subtle">{t("No pages found")}</li>
                            )}
                            {results.map((p, idx) => {
                                const Icon = p.icon || Search;
                                return (
                                    <li key={p.to}>
                                        <button
                                            type="button"
                                            data-idx={idx}
                                            onClick={() => go(p)}
                                            onMouseMove={() => setActive(idx)}
                                            className={cn(
                                                "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm",
                                                idx === active ? "bg-primary-soft text-primary" : "text-fg hover:bg-surface-2"
                                            )}
                                        >
                                            <Icon className="size-4 shrink-0" aria-hidden />
                                            <span className="flex-1 truncate">{t(p.label)}</span>
                                            <span className="shrink-0 text-xs text-fg-subtle">{t(p.group)}</span>
                                            {idx === active && <CornerDownLeft className="size-3.5 shrink-0" aria-hidden />}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                </div>,
                document.body
            )}
        </>
    );
}