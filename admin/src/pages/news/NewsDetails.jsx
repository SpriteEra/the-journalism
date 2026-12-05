import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Archive,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  History as HistoryIcon,
  Layout,
  Link2,
  Lock,
  MapPin,
  Newspaper,
  Pencil,
  Pin,
  Search,
  Send,
  Sparkles,
  Tag,
  TrendingUp,
  User,
  UserCheck,
  Video,
  XCircle,
  GitCommitVertical,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import httpClient from "../../api/httpClient";
import { formatDate } from "../../utils/utils";
import { siteUrl } from "../../lib/share";
import StatusHistory from "../../components/news/StatusHistory";
import { newsSitePath } from "../../components/news/NewsCard";
import useNewsActions from "../../hooks/useNewsActions";
import usePermission from "../../hooks/usePermission";
import { fmtPublishAt, statusOf, timeLeft } from "../../lib/newsStatus";
import { Badge, Modal } from "../../components/ui";
import NewsContent from "../../utils/BlogContent";
import EditorContent from "../../components/news/EditorContent";
import cn from "../../lib/cn";
import UpdateStackPanel from "../../components/UpdateStack";

const nm = (x, ...keys) => (x && typeof x === "object" ? keys.map((k) => x[k]).find(Boolean) : x); // populated doc or plain value -> label
const idOf = (x) => String(x?._id ?? x ?? "");
const personName = (p) => (p && typeof p === "object" ? p.fullName || p.username || p.name : "") || "";
const withHandle = (p) => (p?.username ? `${personName(p)} (@${p.username})` : personName(p));
const list = (x) => (Array.isArray(x) ? x : []);

// SEO block: shown generically so every field the editor saved appears, whatever it is called
const prettyKey = (k) => k.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
const showVal = (v) => {
  if (Array.isArray(v)) return v.map(showVal).filter(Boolean).join(", ");
  if (v && typeof v === "object") return Object.entries(v).filter(([k, x]) => k !== "_id" && x !== "" && x != null).map(([k, x]) => `${prettyKey(k)}: ${showVal(x)}`).join(" · ");
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v ?? "");
};

/* ---------- small presentational helpers ---------- */

/** one card in the sidebar: tinted header strip + body */
const SideCard = ({ title, icon: Icon, action, className = "", children }) => (
  <section className={`min-w-0 overflow-hidden rounded-2xl border border-line bg-surface shadow-sm ${className}`}>
    <header className="flex items-center gap-2.5 border-b border-line bg-surface-2 px-4 py-3 sm:px-5">
      {Icon && (
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
          <Icon size={15} />
        </span>
      )}
      <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{title}</h3>
      {action}
    </header>
    <div className="p-4 sm:p-5">{children}</div>
  </section>
);

/** label above value (used for longer values) */
const Row = ({ label, icon: Icon, children }) => (
  <div className="min-w-0">
    <dt className="text-xs font-medium text-fg-muted">{label}</dt>
    <dd className="mt-0.5 flex items-start gap-1.5 break-words text-sm text-fg">
      {Icon && <Icon size={14} className="mt-0.5 shrink-0 text-fg-subtle" />}
      <span className="min-w-0">{children}</span>
    </dd>
  </div>
);

/** label left, value right (used for compact key/value lists) */
const KV = ({ label, icon: Icon, children }) => (
  <div className="flex items-start justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
    <dt className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-fg-muted">
      {Icon && <Icon size={13} className="text-fg-subtle" />}
      {label}
    </dt>
    <dd className="min-w-0 break-words text-right text-sm text-fg">{children}</dd>
  </div>
);

const GroupLabel = ({ children }) => (
  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">{children}</p>
);

const Chip = ({ tone = "primary", children }) => {
  const tones = {
    primary: "bg-primary-soft text-primary",
    success: "bg-success-soft text-success",
    neutral: "bg-surface-3 text-fg-muted",
  };
  return <span className={`max-w-full break-words rounded-md px-2 py-1 text-xs font-medium ${tones[tone]}`}>{children}</span>;
};

const StatusPill = ({ tone, icon: Icon, children }) => {
  const tones = {
    success: "bg-success-soft text-success",
    warning: "bg-warning/15 text-warning",
    neutral: "bg-surface-3 text-fg-muted",
  };
  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${tones[tone]}`}>
      {Icon && <Icon size={12} className="shrink-0" />}
      <span className="truncate">{children}</span>
    </span>
  );
};

/** a yes / no line for the publishing options */
const Flag = ({ label, on, detail }) => (
  <li className="flex items-start gap-2.5 text-sm">
    <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${on ? "bg-success-soft text-success" : "bg-surface-3 text-fg-faint"}`}>
      {on ? <Check size={12} strokeWidth={3} /> : <XCircle size={12} />}
    </span>
    <span className="min-w-0">
      <span className={on ? "font-medium text-fg" : "text-fg-muted"}>{label}</span>
      {detail && <span className="block break-words text-xs text-fg-subtle">{detail}</span>}
    </span>
  </li>
);

/** round profile picture, or the first letter of the name when there is none */
const Face = ({ person, size = "size-11" }) => {
  const name = personName(person);
  return person?.profile ? (
    <img src={person.profile} alt={name} className={`${size} shrink-0 rounded-full bg-surface-3 object-cover ring-2 ring-surface`} />
  ) : (
    <span className={`${size} grid shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary ring-2 ring-surface`}>
      {(name || "?").trim().charAt(0).toUpperCase()}
    </span>
  );
};

const StatTile = ({ icon: Icon, label, value, tone = "text-fg" }) => (
  <div className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2.5">
    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface text-fg-subtle shadow-sm">
      <Icon size={16} />
    </span>
    <div className="min-w-0">
      <p className="truncate text-xs text-fg-muted">{label}</p>
      <p className={`text-lg font-semibold leading-tight ${tone}`}>{value}</p>
    </div>
  </div>
);

// SEO fields the editor can save under different names
const SEO_TITLE_KEYS = ["title", "metaTitle", "seoTitle", "meta_title"];
const SEO_DESC_KEYS = ["description", "metaDescription", "seoDescription", "meta_description"];
const SEO_FOCUS_KEYS = ["focusKeyword", "focus_keyword", "focusKeywords", "keyword", "keywords"];

/** one read-only SEO field with its character count */
const SeoField = ({ label, value, fallback, max, note, multiline }) => (
  <div>
    <p className="mb-1.5 text-sm font-semibold text-fg">{label}</p>
    <div className={`hindi-font whitespace-pre-line break-words rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm ${multiline ? "min-h-[5rem]" : ""} ${value ? "text-fg" : "italic text-fg-subtle"}`}>
      {value || fallback || "Not set"}
    </div>
    <p className="mt-1.5 text-xs text-fg-subtle">{value.length}/{max}{!value && ` · ${note}`}</p>
  </div>
);

const Skeleton = () => (
  <div className="grid animate-pulse grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
    <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-6">
      <div className="aspect-video w-full rounded-xl bg-surface-3" />
      <div className="h-4 w-24 rounded-full bg-surface-3" />
      <div className="h-7 w-5/6 rounded-lg bg-surface-3" />
      <div className="h-7 w-2/3 rounded-lg bg-surface-3" />
      <div className="space-y-2 pt-4">
        <div className="h-3 w-full rounded bg-surface-3" />
        <div className="h-3 w-full rounded bg-surface-3" />
        <div className="h-3 w-4/5 rounded bg-surface-3" />
      </div>
    </div>
    <div className="hidden space-y-4 lg:block">
      <div className="h-40 rounded-2xl bg-surface-3" />
      <div className="h-56 rounded-2xl bg-surface-3" />
      <div className="h-40 rounded-2xl bg-surface-3" />
    </div>
  </div>
);

/* ---------- page ---------- */

const NewsDetails = () => {
  const [article, setArticle] = useState(null);
  const asideRef = useRef(null);
  const [stickyTop, setStickyTop] = useState(72);
  let { news_id } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const { user } = usePermission();
  const { menuFor } = useNewsActions({ onDone: () => load() });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [stackId, setStackId] = useState(null);
  const load = () => httpClient
    .get(`${new URLSearchParams(window.location.search).get("type") === "guest-news" ? "/get-guest-news" : "/get-single-news"}?news_id=${news_id}`)
    .then(({ data: { news } }) => { setArticle(news); setLoading(false); })
    .catch((err) => { setArticle(null); setLoading(false); console.log(err); });

  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    const HEADER = 72; // same as lg:top-18
    const GAP = 16;
    const update = () => setStickyTop(Math.min(HEADER, window.innerHeight - el.offsetHeight - GAP));
    update();
    const ro = new ResizeObserver(update); // the sidebar grows when the status history loads
    ro.observe(el);
    window.addEventListener("resize", update);
    return () => { ro.disconnect(); window.removeEventListener("resize", update); };
  }, [loading, article]);

  useEffect(() => {
    if (!news_id) { setLoading(false); return; }
    load();
  }, [news_id]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- who wrote it, who is credited, and what THIS viewer should read ---- */
  const author = article?.author && typeof article.author === "object" ? article.author : null;
  const credit = article?.credit && typeof article.credit === "object" ? article.credit : null;
  const me = String(user?.id || user?._id || "");
  const hasCredit = Boolean(credit) && idOf(credit) !== idOf(author);
  const iAmOwner = Boolean(me) && idOf(author) === me;
  const iAmCredited = hasCredit && Boolean(me) && idOf(credit) === me;
  const byline = hasCredit ? credit : author; // the person the website shows as the writer
  const authorName = personName(author);
  const creditName = personName(credit);

  // owner -> "Credited to <name>", credited person -> "Credited by <owner>", anyone else -> both
  let creditText = null;
  if (hasCredit) {
    if (iAmCredited) creditText = <>Credited by <b className="font-semibold">{authorName}</b></>;
    else if (iAmOwner) creditText = <>Credited to <b className="font-semibold">{creditName}</b></>;
    else creditText = <>Credited to <b className="font-semibold">{creditName}</b> · Written by {authorName}</>;
  }

  const actions = menuFor(article || {});

  /* ---- story link: the website address and its parts ---- */
  const pagePath = article ? (article.slug && article.primaryRoute?.slug ? `/${article.primaryRoute.slug}/news/${article.slug}` : article.path || newsSitePath(article)) : "";
  const pageUrl = pagePath ? siteUrl(pagePath) : "";
  const isLive = article?.status === "PUBLISHED";
  const copyLink = () => navigator.clipboard?.writeText(pageUrl).then(() => toast.success("Link copied")).catch(() => toast.error("Could not copy"));

  /* ---- everything else the editor collected ---- */
  const keywordsHi = list(article?.keywords?.hi);
  const keywordsEn = list(article?.keywords?.en);
  const aiTags = list(article?.aiGeneratedTags);
  const related = list(article?.relatedNews).filter((r) => r && typeof r === "object");
  const seoEntries = Object.entries(article?.seo || {}).filter(([k, v]) => k !== "_id" && v !== "" && v != null && !(Array.isArray(v) && !v.length) && showVal(v));
  const seoRaw = article?.seo || {};
  const seoText = (keys) => String(keys.map((k) => seoRaw[k]).find((v) => typeof v === "string" && v.trim()) || "").trim();
  const seoTitle = seoText(SEO_TITLE_KEYS);
  const seoDesc = seoText(SEO_DESC_KEYS);
  const seoFocusKey = SEO_FOCUS_KEYS.find((k) => showVal(seoRaw[k]));
  const seoFocus = seoFocusKey ? showVal(seoRaw[seoFocusKey]).split(",").map((x) => x.trim()).filter(Boolean) : [];
  const seoKnown = [...SEO_TITLE_KEYS, ...SEO_DESC_KEYS, ...SEO_FOCUS_KEYS];
  const seoOther = seoEntries.filter(([k]) => !seoKnown.includes(k));
  const seoIsAuto = !seoTitle && !seoDesc;
  const previewTitle = seoTitle || article?.title || "";
  const previewDesc = seoDesc || article?.description || "";
  const crumbs = (() => {
    try { const u = new URL(pageUrl); return [u.host.replace(/^www\./, ""), ...u.pathname.split("/").filter(Boolean)]; }
    catch { return pageUrl ? [pageUrl] : []; }
  })();
  const featured = article?.featured?.isFeatured ? article.featured : null;
  const layout = article?.design?.layout || "standard";
  const hasCoverage = article && (article.location || list(article.state).length || list(article.district).length || list(article.category).length || list(article.subCategory).length);
  const canEdit = Boolean(article?.actions?.edit);
  const hasTagsOrKeywords = list(article?.tags).length > 0 || keywordsHi.length > 0 || keywordsEn.length > 0;

  return (
    <div className="mx-auto w-full max-w-7xl min-h-screen">
      {/* Loading */}
      {loading && <Skeleton />}

      {/* Not found */}
      {!loading && !article && (
        <div className="flex min-h-[60vh] items-center justify-center px-4">
          <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-8 text-center shadow-sm">
            <span className="mx-auto mb-4 grid size-16 place-items-center rounded-full bg-danger-soft text-danger">
              <AlertCircle className="h-8 w-8" />
            </span>
            <h2 className="mb-2 text-xl font-bold text-fg sm:text-2xl">Article Not Found</h2>
            <p className="text-sm text-fg-muted">The article you're looking for doesn't exist or has been removed.</p>
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="mt-6 inline-flex items-center gap-1.5 rounded-lg border border-line px-4 py-2 text-sm font-medium text-fg transition-colors hover:bg-surface-2 active:scale-95"
            >
              <ArrowLeft size={14} />Go back
            </button>
          </div>
        </div>
      )}

      {!loading && article && (
        <>
          {/* ───────────── Top bar: back + actions ───────────── */}
          <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => navigate(-1)}
                aria-label="Go back"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-fg shadow-sm transition-colors hover:bg-surface-2 active:scale-95"
              >
                <ArrowLeft size={14} /><span>Back</span>
              </button>
              {article.news_id && <StatusPill tone="neutral">ID: {article.news_id}</StatusPill>}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (
                <Link
                  to={`/dashboard/news/edit-news/${article.news_id}?mode=edit`}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-fg shadow-sm transition-opacity hover:opacity-90 active:scale-95 sm:flex-none"
                >
                  <Pencil size={14} />Edit
                </Link>
              )}
              {actions.map((a) => {
                const Icon = a.icon || Send;
                return (
                  <button
                    key={a.key}
                    type="button"
                    onClick={a.onClick}
                    className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium shadow-sm transition-colors hover:bg-surface-2 active:scale-95 sm:flex-none ${a.tone === "danger" ? "text-danger" : "text-fg"}`}
                  >
                    <Icon size={14} className="shrink-0" /><span className="truncate">{a.label}</span>
                  </button>
                );
              })}
              {!canEdit && actions.length === 0 && <p className="text-xs text-fg-subtle">No actions available with your permissions.</p>}
            </div>
          </div>

          {article.status === "ARCHIVED" && (
            <p className="mb-4 flex items-start gap-2 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-xs text-fg-muted sm:text-sm">
              <Archive size={15} className="mt-0.5 shrink-0 text-fg-subtle" />
              Archived news can only be edited and published again. It keeps its link and its original date.
            </p>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_24rem] xl:gap-6">
            {/* ───────────── Main column ───────────── */}
            <div className="min-w-0 space-y-5">
              <article className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
                {/* Banner + caption */}
                {article.banner && (
                  <figure className="m-0">
                    <div className="relative bg-surface-3">
                      <img src={article.banner} alt={article.title} className="aspect-video max-h-[30rem] w-full object-cover" />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-ink/40 to-transparent" />
                      {(article.is_literature || article.isVideo) && (
                        <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2 sm:inset-x-4 sm:top-4">
                          {article.is_literature ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-medium text-paper shadow-md sm:text-sm">
                              <FileText size={14} />Literature
                            </span>
                          ) : <span />}
                          {article.isVideo && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-danger px-3 py-1 text-xs font-medium text-paper shadow-md sm:text-sm">
                              <Video size={14} />Video
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    {article.imageRef && (
                      <figcaption className="border-b border-line bg-surface-2 px-4 py-2 text-xs italic text-fg-muted sm:px-6">{article.imageRef}</figcaption>
                    )}
                  </figure>
                )}

                <div className="p-4 sm:p-6 lg:p-8">
                  {/* Status chips */}
                  <div className="mb-4 flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <Badge tone={statusOf(article).tone} dot>{statusOf(article).label}</Badge>
                    {article.status === "SCHEDULED" && (
                      <StatusPill tone="neutral" icon={Clock}>
                        {fmtPublishAt(article.publishAt)}{timeLeft(article.publishAt) ? ` · ${timeLeft(article.publishAt)}` : ""}
                      </StatusPill>
                    )}
                    {featured && <StatusPill tone="warning" icon={Pin}>Featured</StatusPill>}
                    {article.urlLocked && <StatusPill tone="neutral" icon={Lock}>Link locked</StatusPill>}
                  </div>

                  {/* Rejected: why, and by whom */}
                  {(article.status === "REJECTED" || article.rejected_reason) && (
                    <div role="alert" className="mb-5 flex items-start gap-3 rounded-xl border border-danger/20 bg-danger-soft px-4 py-3 text-sm">
                      <AlertCircle size={18} className="mt-0.5 shrink-0 text-danger" />
                      <div className="min-w-0">
                        <p className="font-semibold text-danger">
                          Rejected{article.rejected_by?.username ? ` by @${article.rejected_by.username}` : ""}{article.rejected_at ? ` · ${formatDate(article.rejected_at)}` : ""}
                        </p>
                        {article.rejected_reason && <p className="mt-1 whitespace-pre-line break-words text-fg-muted">{article.rejected_reason}</p>}
                      </div>
                    </div>
                  )}

                  {/* Title */}
                  <h1 className="break-words text-2xl font-bold leading-snug tracking-tight text-fg sm:text-3xl lg:text-4xl lg:leading-tight">
                    {article.title}
                  </h1>

                  {/* Description / lede */}
                  {article.description && (
                    <p className="mt-4 max-w-3xl break-words border-l-4 border-primary pl-4 text-base leading-relaxed text-fg-muted sm:text-lg">
                      {article.description}
                    </p>
                  )}

                  {/* Byline panel */}
                  <div className="mt-6 space-y-4 rounded-2xl border border-line bg-surface-2 p-3.5 sm:p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      {byline && (
                        <div className="flex min-w-0 items-center gap-3">
                          <Face person={byline} />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-fg">{personName(byline)}</p>
                            <p className="truncate text-xs text-fg-muted">{byline.designation || (byline.username ? `@${byline.username}` : "")}</p>
                          </div>
                        </div>
                      )}
                      {creditText && (
                        <p className="inline-flex w-fit max-w-full items-start gap-1.5 rounded-lg bg-accent-soft px-2.5 py-1.5 text-xs text-accent sm:text-sm">
                          <UserCheck size={14} className="mt-0.5 shrink-0" />
                          <span className="min-w-0 break-words">{creditText}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-3 text-xs text-fg-muted sm:text-sm">
                      {(article.publishAt || article.createdAt) && (
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar size={14} className="shrink-0" />
                          {formatDate(article.publishAt || article.createdAt)}
                        </span>
                      )}
                      {article.location && (
                        <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
                          <MapPin size={14} className="shrink-0" />
                          <span className="truncate">{article.location}</span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5">
                        <Eye size={14} className="shrink-0" />
                        {(article.activity?.total_reads || 0).toLocaleString("en-IN")} reads
                      </span>
                    </div>
                  </div>

                  {/* Stats */}
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:max-w-md">
                    <StatTile icon={Eye} label="Total reads" value={(article.activity?.total_reads || 0).toLocaleString("en-IN")} />
                    <StatTile icon={TrendingUp} label="Today" value={(article.activity?.total_today_count || 0).toLocaleString("en-IN")} tone="text-success" />
                  </div>

                  {/* Content */}
                  <EditorContent content={article.content} />
                </div>

                {/* Tags + keywords footer */}
                {hasTagsOrKeywords && (
                  <div className="space-y-5 border-t border-line bg-surface-2 p-4 sm:p-6 lg:px-8">
                    {list(article.tags).length > 0 && (
                      <div>
                        <h3 className="mb-2.5 flex items-center gap-1.5 text-sm font-semibold text-fg"><Tag size={14} className="text-primary" />Topics</h3>
                        <div className="flex flex-wrap gap-1.5 sm:gap-2">
                          {list(article.tags).map((tag, index) => (
                            <span key={index} className="inline-flex max-w-full items-center rounded-full bg-primary-soft px-3 py-1 text-xs font-medium text-primary sm:text-sm">
                              <span className="truncate">{nm(tag, "title")}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {(keywordsHi.length > 0 || keywordsEn.length > 0) && (
                      <div>
                        <h3 className="mb-2.5 flex items-center gap-1.5 text-sm font-semibold text-fg"><Search size={14} className="text-primary" />Keywords</h3>
                        <div className="grid gap-4 sm:grid-cols-2">
                          {keywordsHi.length > 0 && (
                            <div>
                              <p className="mb-1.5 text-xs font-medium text-fg-muted">Hindi</p>
                              <div className="flex flex-wrap gap-1.5">{keywordsHi.map((k) => <Chip key={`hi-${k}`} tone="neutral"><span className="hindi-font">{k}</span></Chip>)}</div>
                            </div>
                          )}
                          {keywordsEn.length > 0 && (
                            <div>
                              <p className="mb-1.5 text-xs font-medium text-fg-muted">English</p>
                              <div className="flex flex-wrap gap-1.5">{keywordsEn.map((k) => <Chip key={`en-${k}`} tone="neutral">{k}</Chip>)}</div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>

              {/* Related stories linked under this one */}
              {related.length > 0 && (
                <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
                  <header className="flex items-center gap-3 border-b border-line px-4 py-3.5 sm:px-5">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-fg-muted"><Link2 size={18} /></span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-fg">Related stories</h3>
                      <p className="truncate text-xs text-fg-muted">Stories linked under this one</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-surface-3 px-2.5 py-1 text-xs font-medium text-fg-muted">{related.length}/5</span>
                  </header>

                  <ul className="m-3 divide-y divide-line overflow-hidden rounded-xl border border-line sm:m-4">
                    {related.map((r) => {
                      const when = r.publishAt || r.firstPublishedAt || r.createdAt;
                      return (
                        <li key={r.news_id}>
                          <Link to={`/dashboard/news/${r.news_id}`} className="group flex items-center gap-3 p-2.5 transition-colors hover:bg-surface-2 sm:gap-4">
                            {r.banner ? (
                              <img src={`${r.banner}?q=75&w=160`} alt="" className="h-12 w-[4.5rem] shrink-0 rounded-md bg-surface-3 object-cover sm:h-14 sm:w-20" />
                            ) : (
                              <span className="grid h-12 w-[4.5rem] shrink-0 place-items-center rounded-md bg-surface-3 text-fg-faint sm:h-14 sm:w-20"><Newspaper size={16} /></span>
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="hindi-font line-clamp-2 block text-sm font-semibold text-fg group-hover:text-primary">{r.title}</span>
                              {when && <span className="mt-0.5 block text-xs text-fg-muted">{formatDate(when)}</span>}
                            </span>
                            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-paper transition-transform group-hover:scale-105">
                              <ArrowUpRight size={16} />
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>

                  <p className="px-4 pb-4 text-xs text-fg-subtle sm:px-5">{related.length}/5 linked. They appear under the story as “Read also”.</p>
                </section>
              )}
            </div>

            {/* ───────────── Sidebar ───────────── */}
            <aside
              ref={asideRef}
              style={{ top: stickyTop }}
              className="grid min-w-0 grid-cols-1 content-start gap-4 sm:grid-cols-2 sm:gap-5 lg:sticky lg:grid-cols-1 lg:gap-4"
            >
              {/* Story link */}
              <SideCard title="Story link" icon={Link2} className="sm:col-span-2 lg:col-span-1">
                {pagePath ? (
                  <div className="space-y-3">
                    <p className="break-all rounded-xl border border-line bg-surface-2 px-3 py-2.5 font-mono text-xs text-fg-muted">{pageUrl}</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={copyLink} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-fg transition-colors hover:bg-surface-2 active:scale-95">
                        <Copy size={13} />Copy link
                      </button>
                      {isLive && (
                        <a href={pageUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-fg transition-opacity hover:opacity-90 active:scale-95">
                          <ExternalLink size={13} />View on website
                        </a>
                      )}
                    </div>
                    {(article.primaryRoute?.slug || article.slug) && (
                      <dl className="divide-y divide-line border-t border-line pt-3">
                        {article.primaryRoute?.slug && (
                          <KV label="Section">
                            {article.primaryRoute.slug}{article.primaryRoute.kind ? ` (${article.primaryRoute.kind === "state" ? "state" : "category"})` : ""}
                          </KV>
                        )}
                        {article.slug && <KV label="Story name">{article.slug}</KV>}
                      </dl>
                    )}
                    {!isLive && <p className="text-xs text-fg-subtle">This link opens once the story is published.</p>}
                    {article.urlLocked && (
                      <p className="flex items-start gap-1.5 text-xs text-fg-subtle">
                        <Lock size={13} className="mt-0.5 shrink-0" />The link is locked because the story was published. It never changes.
                      </p>
                    )}
                  </div>
                ) : <p className="text-xs text-fg-subtle">No link yet. It is created when the story is saved.</p>}
              </SideCard>

              {/* Video Section */}
              {article.isVideo && article.video && (
                <SideCard title="Video content" icon={Video} className="sm:col-span-2 lg:col-span-1">
                  <div className="space-y-3">
                    <video controls src={article.video} className="max-h-72 w-full rounded-xl bg-ink object-contain" />
                    <div className="rounded-xl bg-surface-2 p-3">
                      <p className="mb-1 text-xs text-fg-muted">Video URL</p>
                      <p className="break-all text-xs text-primary">{article.video}</p>
                    </div>
                  </div>
                </SideCard>
              )}

              {/* Publication info */}
              <SideCard
                title="Publication details"
                icon={Calendar}
                className="sm:col-span-2 lg:col-span-1"
                action={
                  <div className="flex shrink-0 items-center gap-1.5">
                    {article.news_id && (
                      <button
                        type="button"
                        onClick={() => setHistoryOpen(true)}
                        title="Status history"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg transition-colors hover:bg-surface-2 active:scale-95"
                      >
                        <GitCommitVertical size={13} />Status
                      </button>
                    )}
                    {article.update_stack && (
                      <button
                        type="button"
                        onClick={() => setStackId(article.update_stack)}
                        title="Edit history"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg transition-colors hover:bg-surface-2 active:scale-95"
                      >
                        <HistoryIcon size={13} />History
                      </button>
                    )}
                  </div>
                }
              >
                <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-1">
                  <div>
                    <GroupLabel>Dates</GroupLabel>
                    <dl className="divide-y divide-line">
                      <KV label={article.status === "SCHEDULED" ? "Goes live" : "Published"}>{article.publishAt ? fmtPublishAt(article.publishAt) : "—"}</KV>
                      {article.firstPublishedAt && String(article.firstPublishedAt) !== String(article.publishAt) && <KV label="First published">{formatDate(article.firstPublishedAt)}</KV>}
                      <KV label="Created">{formatDate(article.createdAt)}</KV>
                      {article.contentUpdatedAt && <KV label="Content edited">{formatDate(article.contentUpdatedAt)}</KV>}
                      <KV label="Updated">{formatDate(article.updatedAt)}</KV>
                      {article.status === "ARCHIVED" && article.archivedAt && (
                        <KV label="Archived" icon={Archive}>{formatDate(article.archivedAt)}{article.archivedBy?.username ? ` by @${article.archivedBy.username}` : ""}</KV>
                      )}
                      {article.status === "ARCHIVED" && article.archiveReason && <KV label="Reason">{article.archiveReason}</KV>}
                    </dl>
                  </div>

                  <div>
                    <GroupLabel>People</GroupLabel>
                    <dl className="divide-y divide-line">
                      {/* author / credit rows follow the same rule as the byline */}
                      {!hasCredit && author && <KV label="Author" icon={User}>{withHandle(author)}</KV>}
                      {hasCredit && iAmCredited && author && <KV label="Credited by" icon={UserCheck}>{withHandle(author)}</KV>}
                      {hasCredit && !iAmCredited && (
                        <>
                          {author && <KV label="Written by" icon={User}>{withHandle(author)}</KV>}
                          <KV label="Credited to" icon={UserCheck}>{withHandle(credit)}</KV>
                        </>
                      )}
                      {article.ref_reporter && <KV label="Reference reporter">{article.ref_reporter}</KV>}
                      {article.updatedBy && <KV label="Last updated by">@{article.updatedBy.username}</KV>}
                      {article.approved_by && <KV label="Approved by">@{article.approved_by.username}{article.approved_at ? ` · ${formatDate(article.approved_at)}` : ""}</KV>}
                    </dl>
                  </div>
                </div>
              </SideCard>

              {/* Publishing options chosen in the editor */}
              <SideCard title="Publishing options" icon={Layout}>
                <ul className="space-y-3">
                  <Flag label="Featured at the top" on={Boolean(featured)} detail={featured ? `${featured.until ? `Until ${formatDate(featured.until)}` : ""}${featured.setBy?.username ? `${featured.until ? " · " : ""}set by @${featured.setBy.username}` : ""}` : ""} />
                  <Flag label="Push notification" on={Boolean(article.sendNotification)} detail={article.sendNotification ? "Sent to readers when the story goes live" : ""} />
                  {/* <Flag label="Literature" on={Boolean(article.is_literature)} /> */}
                  <Flag label="Video story" on={Boolean(article.isVideo)} />
                  {/* {"breaking_news" in article && <Flag label="Breaking news" on={Boolean(article.breaking_news)} />} */}
                </ul>
                {/* <dl className="mt-4 divide-y divide-line border-t border-line pt-3">
                  <KV label="Page layout" icon={Layout}>{layout.charAt(0).toUpperCase() + layout.slice(1)}</KV>
                  {article.imageRef && <KV label="Image caption">{article.imageRef}</KV>}
                </dl> */}
              </SideCard>

              {/* Location, places and categories */}
              <SideCard title="Location & coverage" icon={MapPin}>
                {hasCoverage ? (
                  <div className="space-y-4">
                    {article.location && (
                      <div>
                        <p className="text-xs font-medium text-fg-muted">Location</p>
                        <p className="mt-1 flex items-start gap-1.5 text-sm text-fg">
                          <MapPin size={14} className="mt-0.5 shrink-0 text-fg-subtle" />
                          <span className="break-words">{article.location}</span>
                        </p>
                      </div>
                    )}
                    {list(article.state).length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-fg-muted">States</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">{list(article.state).map((s, i) => <Chip key={i} tone="success">{nm(s, "displayName", "state")}</Chip>)}</div>
                      </div>
                    )}
                    {list(article.district).length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-fg-muted">Districts</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">{list(article.district).map((d, i) => <Chip key={i}>{nm(d, "displayName", "district")}</Chip>)}</div>
                      </div>
                    )}
                    {list(article.category).length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-fg-muted">Categories</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">{list(article.category).map((c, i) => <Chip key={i}>{nm(c, "name")}</Chip>)}</div>
                      </div>
                    )}
                    {list(article.subCategory).length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-fg-muted">Sub-categories</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">{list(article.subCategory).map((c, i) => <Chip key={i} tone="neutral">{nm(c, "name")}</Chip>)}</div>
                      </div>
                    )}
                  </div>
                ) : <p className="text-xs text-fg-subtle">No location or category set.</p>}
              </SideCard>

              {/* SEO: title, description, focus keyword and how the story looks in search */}
              <details open className="group min-w-0 overflow-hidden rounded-2xl border border-line bg-surface shadow-sm sm:col-span-2 lg:col-span-1">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 sm:px-5 [&::-webkit-details-marker]:hidden">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-fg-muted"><Search size={18} /></span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-fg">SEO</h3>
                    <p className="truncate text-xs text-fg-muted">Search title, description and focus keyword</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-surface-3 px-2.5 py-1 text-xs font-medium text-fg-muted">{seoIsAuto ? "Auto" : "Custom"}</span>
                  <ChevronDown size={16} className="shrink-0 text-fg-subtle transition-transform group-open:rotate-180" />
                </summary>

                <div className="space-y-5 border-t border-line p-4 sm:p-5">
                  <SeoField label="SEO title" value={seoTitle} fallback={article.title} max={120} note="using the story title" />
                  <SeoField label="SEO description" value={seoDesc} fallback={article.description} max={320} note="using the short description" multiline />

                  {seoFocus.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-sm font-semibold text-fg">Focus keyword</p>
                      <div className="flex flex-wrap gap-1.5">{seoFocus.map((k) => <Chip key={k}><span className="hindi-font">{k}</span></Chip>)}</div>
                    </div>
                  )}

                  {/* how it looks on a search results page */}
                  <div>
                    <GroupLabel>Search preview</GroupLabel>
                    <div className="rounded-xl border border-line bg-surface-2 p-3.5 sm:p-4">
                      {crumbs.length > 0 && <p className="truncate text-xs text-fg-muted">{crumbs.join(" › ")}</p>}
                      <p className="hindi-font mt-1 line-clamp-2 break-words text-base font-medium leading-snug text-primary sm:text-lg">{previewTitle}</p>
                      {previewDesc && <p className="hindi-font mt-1 line-clamp-3 break-words text-sm text-fg-muted">{previewDesc}</p>}
                    </div>
                  </div>

                  {/* {seoOther.length > 0 && (
                    <div>
                      <GroupLabel>Other settings</GroupLabel>
                      <dl className="divide-y divide-line">
                        {seoOther.map(([k, v]) => <KV key={k} label={prettyKey(k)}>{showVal(v)}</KV>)}
                      </dl>
                    </div>
                  )} */}
                </div>
              </details>

              {/* Keywords the AI suggested while the story was written */}
              {aiTags.length > 0 && (
                <SideCard title="AI suggested keywords" icon={Sparkles} className="sm:col-span-2 lg:col-span-1">
                  <div className="flex flex-wrap gap-1.5">{aiTags.map((k) => <Chip key={k} tone="neutral">{k}</Chip>)}</div>
                </SideCard>
              )}

              {article.news_id && (
                <SideCard title="Status history" icon={HistoryIcon} className="sm:col-span-2 lg:col-span-1">
                  <StatusHistory newsId={article.news_id} />
                </SideCard>
              )}
            </aside>
            <Modal
              open={historyOpen}
              onClose={() => setHistoryOpen(false)}
              title="Status history"
              description={article?.title}
              icon={HistoryIcon}
              size="md"
            >
              {historyOpen && <StatusHistory newsId={article.news_id} />}
            </Modal>
            <UpdateStackPanel isOpen={Boolean(stackId)} onClose={() => setStackId(null)} stack_id={stackId} />
          </div>
        </>
      )}
    </div>
  );
};

export default NewsDetails;