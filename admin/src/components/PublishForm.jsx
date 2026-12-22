import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArchiveRestore, ArrowLeft, CalendarClock, Check, CircleAlert, Eye, FileClock, ImageIcon, Info, Link2, Lock, MapPin, Send, Video } from "lucide-react";
import { useTranslation } from "react-i18next";
import httpClient from "../api/httpClient.js";
// import { EditorContext } from "../pages/news/CreateNews.jsx";
import { TagPicker, TaxonomyFields } from "./taxonomy/TaxonomyFields.jsx";
import KeywordsField, { addKeywords, normalizeKeywords } from "./news/KeywordsField.jsx";
import NewsPreview from "./news/NewsPreview.jsx";
import AdvancedPanel from "./news/AdvancedPanel.jsx";
import CreditPicker from "./credit/CreditPicker.jsx";
import { creditId } from "../lib/credit";
import { checkNewsSlug, useFeaturedCurrent } from "../hooks/news";
import { fmtPublishAt } from "../lib/newsStatus";
import SchedulePopUp from "./common/SchedulePopUp.jsx";
import AITagsPopup from "./keywords/Aitagspopup.jsx";
import { useCategories, useDistricts, useStates } from "../hooks/admin";
import usePermission from "../hooks/usePermission";
import { editorPlainText } from "../lib/sanitizeHtml";
import { errMsg } from "../lib/api";
import { readOra, writeOra } from "../lib/oraCache";
import { fromIstInput } from "../lib/time";
import { handleImageError } from "../utils/imageError.js";
import { Alert, Badge, Button, Card, CardHeader, Field, InfoTip, Input, Switch, Textarea, useConfirm } from "./ui";
import { cn } from "../lib/cn";
import { makeSlug, onSlugInput, uniqueSlug } from "../lib/slug.js";
import { useEditor } from "../context/EditorContext.js";
import { clearLocalDraft } from "../lib/draftStore.js";

const CHAR_LIMIT = 400;
const TOPIC_LIMIT = 15;

function base64ToFile(base64String, fileName) {
  const arr = base64String.split(",");
  const mime = arr[0].match(/:(.*?);/)[1];
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) u8arr[n] = bstr.charCodeAt(n);
  return new File([u8arr], fileName, { type: mime });
}

const timeOptions = [];
for (let i = 0; i < 24; i++) {
  for (let j = 0; j < 60; j += 15) {
    const hour = i % 12 === 0 ? 12 : i % 12;
    timeOptions.push(`${String(hour).padStart(2, "0")}:${String(j).padStart(2, "0")} ${i < 12 ? "AM" : "PM"}`);
  }
}

/**
 * Builds the multipart body for create / update. `intent` tells the server what you want:
 *   "draft"    keep it private          "publish"  go live (or send for approval when you may not publish)
 *   "schedule" go live at `when`        "save"     only save the changes, keep the current status
 * The server decides the resulting status from the intent, the story's current status and what you are allowed to do.
 * `urlLocked` = the story was published before: its link can no longer change, so the link fields are not sent at all.
 */
const buildForm = (b, { newsId, intent = "publish", ...opts } = {}) => {
  const fd = new FormData();
  fd.append("title", b.title);
  if (b.banner?.startsWith?.("data:image")) fd.append("banner", base64ToFile(b.banner, "banner.jpg")); else fd.append("banner", b.banner || "");
  fd.append("video", b.video || "");
  fd.append("imageRef", b.imageRef || "");
  fd.append("isVideo", Boolean(b.isVideo));
  fd.append("description", b.description || "");
  fd.append("is_literature", Boolean(b.is_literature));
  fd.append("ref_reporter", b.ref_reporter || "");
  fd.append("content", JSON.stringify(b.content));
  fd.append("tags", JSON.stringify(b.tags || []));                      // Topic(s) - references to the Tag collection
  fd.append("keywords", JSON.stringify(normalizeKeywords(b.keywords))); // SEO keywords, Hindi + English strings
  fd.append("aiGeneratedTags", JSON.stringify(b.aiGeneratedTags || []));
  ["category", "subCategory", "state", "district"].forEach((k) => fd.append(k, JSON.stringify(b[k] || [])));
  fd.append("location", b.location || "");
  // credit (byline): not sent = unchanged, "" = removed. Without credit.give an empty value is never sent (the server would refuse it).
  if (b.credit !== undefined) { const cid = creditId(b.credit); if (cid || opts.canCredit) fd.append("credit", cid); }
  // advanced: SEO (merged over what is stored so other SEO fields survive), page layout, featured story
  const seo = { ...(b.seo || {}) }; delete seo._id;
  fd.append("seo", JSON.stringify(seo));
  if (!opts.urlLocked) {
    if (b.primaryRoute?.id) fd.append("primaryRoute", JSON.stringify(b.primaryRoute));
    const slug = String(b.slug || "").trim();
    if (slug) fd.append("slug", slug);                      // empty = the server makes it from the title
    if (opts.regenerateSlug) fd.append("regenerateSlug", "true");
  }
  else if (opts.canEditSlug) {
    if (b.primaryRoute?.id) fd.append("primaryRoute", JSON.stringify(b.primaryRoute));
    const slug = String(b.slug || "").trim();
    if (slug) fd.append("slug", slug);
  }
  fd.append("relatedNews", JSON.stringify((b.related || []).map((r) => r.news_id)));          // internal links, max 5
  if (b.feature?.enabled) fd.append("featured", JSON.stringify({ enabled: true, until: fromIstInput(b.feature.until).toISOString(), replace: Boolean(opts.replaceFeatured) }));
  else if (b.featured?.isFeatured) fd.append("featured", JSON.stringify({ enabled: false }));
  fd.append("breaking_news", Boolean(b.breaking_news));
  fd.append("sendNotification", Boolean(b.sendNotification));
  fd.append("intent", intent);
  if (opts.when) fd.append("post_time", JSON.stringify(opts.when));            // { date: "2026-11-12", time: "09:15 AM" } in IST
  if (opts.backdate) fd.append("backdate", "true");                            // admin only: publish with a date in the past
  fd.append("id", newsId);
  return fd;
};

function Check_({ ok, children }) {
  return (
    <li className={cn("flex items-start gap-2 text-sm", ok ? "text-fg-muted" : "text-fg")}>
      <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full", ok ? "bg-success-soft text-success" : "bg-warning-soft text-warning")}>
        {ok ? <Check className="size-3" strokeWidth={3} /> : <CircleAlert className="size-3" strokeWidth={3} />}
      </span>
      <span>{children}</span>
    </li>
  );
}

// categories that should never be chosen as the URL section
const HIDDEN_ROUTE_SLUGS = ["other", "others", "anya"];
const isHiddenRoute = (c) =>
  HIDDEN_ROUTE_SLUGS.includes(String(c?.slug || "").toLowerCase()) ||
  /^(other|others|anya|अन्य)$/i.test(String(c?.name || "").trim());

const PublishForm = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { news_id } = useParams();
  const mode = news_id ? "edit" : "create";   // replaces query.get("mode")
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const { can, user, isSuper } = usePermission();
  const query = new URLSearchParams(window.location.search);
  // const mode = query.get("mode");
  const type = query.get("type");

  const { blog, setBlog, setEditorState, setHasChanges, setTextEditor } = useEditor();
  const { banner, title, tags, keywords, description, content, category, subCategory, state, district, location, post_time, sendNotification, imageRef, video, isVideo, aiGeneratedTags } = blog;
  const topicList = (tags || [])
    .map((x) => (typeof x === "string" ? x : x?.title || x?.name))
    .filter(Boolean);

  const aiTags = (aiGeneratedTags || []).filter((x) => typeof x === "string" && x);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [aiPopup, setAiPopup] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [timeIndex, setTimeIndex] = useState(0);
  const kw = normalizeKeywords(keywords);
  const [suggested, setSuggested] = useState("");
  const [slugBusy, setSlugBusy] = useState(false);

  // ── what is this story? `status` comes from the server (undefined for a story that is not saved yet) ──
  const status = blog.status;
  const isNewStory = mode !== "edit";
  const isArchived = status === "ARCHIVED";
  const isLiveStory = status === "PUBLISHED";
  // the link is free to change until the first publish; after that it is locked for everybody
  const urlLocked = Boolean(blog.urlLocked) || isLiveStory || isArchived;
  const canEditSlug = isLiveStory && can("news.edit_slug");
  const slugLocked = urlLocked && !canEditSlug;

  const [regenerateSlug, setRegenerateSlug] = useState(false);
  const [slugCheck, setSlugCheck] = useState({ state: "idle", message: "" });
  const slug = blog.slug || "";

  // "is this link free?" while the reporter types (waits half a second after the last key)
  useEffect(() => {
    if (urlLocked || slug.trim() || !title?.trim()) { setSuggested(""); setSlugBusy(false); return undefined; }
    let alive = true;
    setSlugBusy(true);
    const id = setTimeout(async () => {
      try {
        const base = await makeSlug(title);
        const s = await uniqueSlug(base, async (x) => (await checkNewsSlug(x, isNewStory ? undefined : news_id)).available);
        if (alive) setSuggested(s);
      } finally { if (alive) setSlugBusy(false); }
    }, 800);
    return () => { alive = false; clearTimeout(id); };
  }, [title, slug, urlLocked, isNewStory, news_id]);

  useEffect(() => {
    if (slugLocked || !slug.trim()) { setSlugCheck({ state: "idle", message: "" }); return undefined; }
    setSlugCheck({ state: "checking", message: "" });
    const id = setTimeout(async () => {
      try {
        const r = await checkNewsSlug(slug, isNewStory ? undefined : news_id);
        setSlugCheck(r.available ? { state: "free", message: `Free: ${r.slug}` } : { state: r.locked ? "locked" : "taken", message: r.message || "This link is already used by another story" });
      } catch (e) { setSlugCheck({ state: "error", message: errMsg(e, "Could not check the link") }); }
    }, 500);
    return () => clearTimeout(id);
  }, [slug, slugLocked, isNewStory, news_id]);

  const { data: featuredNow } = useFeaturedCurrent(can("news.feature"));
  const cats = useCategories(); const states = useStates(); const districts = useDistricts();
  const update = (patch) => { setBlog((prev) => ({ ...prev, ...patch })); setHasChanges(true); };


  // ── checklist ──
  const checks = useMemo(() => [
    { ok: Boolean(title?.trim()), text: "Title" },
    { ok: Boolean(banner), text: "Banner image" },
    { ok: Boolean(description?.trim()) && description.length <= CHAR_LIMIT, text: `Description (max ${CHAR_LIMIT} characters)` },
    { ok: (category || []).length + (state || []).length > 0, text: "A category or a state (forms the story URL)" },
    { ok: (tags || []).length > 0 && tags.length <= TOPIC_LIMIT, text: "A topic" },
    { ok: kw.hi.length + kw.en.length > 0, text: "At least one SEO keyword" },
    { ok: !isVideo || Boolean(video), text: "Video file (video story)" },
  ], [title, banner, description, category, state, tags, kw.hi.length, kw.en.length, isVideo, video]);
  const ready = checks.every((c) => c.ok);
  const firstProblem = checks.find((c) => !c.ok);

  // ── names for the preview ──
  const names = (list, source, pick) => (list || []).map((id) => pick(source.find((x) => x._id === id) || {})).filter(Boolean);
  const previewNews = {
    title, banner, description, content, imageRef, isVideo, video, location, keywords: kw,
    author: blog.credit?.fullName || user?.fullName || user?.username, createdAt: new Date(),
    categories: [...names(category, cats.data || [], (c) => c.name), ...names(subCategory, cats.data || [], (c) => c.name)],
    topics: tags || [],
    places: [...names(state, states.data || [], (s) => s.displayName || s.state), ...names(district, districts.data || [], (d) => d.displayName || d.district)],
  };

  // ── AI keywords: results are routed into Hindi / English by script ──
  const generateAI = async (regenerate = true) => {
    if (!title && !content) { toast.error("Add a title or content first"); return false; }
    setAiLoading(true);
    const id = toast.loading("Generating keywords…");
    try {
      const text = editorPlainText(content);
      const cacheKey = `kw:${title}|${text.length}|${text.slice(0, 80)}`;
      const hit = readOra(cacheKey, 24 * 3600_000);
      const { data } = hit && !regenerate ? { data: hit.data } : await httpClient.post("/spriteera-service/generate-tags", { title, content: text });
      if (!hit || regenerate) writeOra(cacheKey, data);
      const generated = (data.tags || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
      if (!generated.length) { toast.error("No keywords returned, try again", { id }); return false; }
      update({ aiGeneratedTags: generated });
      toast.dismiss(id);
      return true;
    } catch (e) { toast.error(errMsg(e, "Failed to generate keywords"), { id }); return false; } finally { setAiLoading(false); }
  };
  const onSuggest = async () => { if (aiGeneratedTags?.length || (await generateAI(false))) setAiPopup(true); };
  const onAddAI = (picked) => {
    const { value, skipped } = addKeywords(kw, picked);
    update({ keywords: value });
    toast.success(skipped ? `Added ${picked.length - skipped}, ${skipped} skipped` : `Added ${picked.length} keyword${picked.length > 1 ? "s" : ""}`);
  };
  const onRemoveAI = (list) => {
    const rm = new Set(list.map((x) => x.toLowerCase()));
    update({ keywords: { hi: kw.hi.filter((k) => !rm.has(k.toLowerCase())), en: kw.en.filter((k) => !rm.has(k.toLowerCase())) } });
  };

  // ── primary section of the URL: one of the chosen categories / sub-categories / states ──
  const routeAll = useMemo(() => {
    const find = (id) => (cats.data || []).find((x) => x._id === id);
    return [
      ...(category || []).map((id) => { const c = find(id); return c && { kind: "category", id, name: c.name, slug: c.slug, hidden: isHiddenRoute(c) }; }),
      ...(subCategory || []).map((id) => { const c = find(id); return c && { kind: "subCategory", id, name: c.name, slug: c.slug, hidden: isHiddenRoute(c) }; }),
      ...(state || []).map((id) => { const x = (states.data || []).find((y) => y._id === id); return x && { kind: "state", id, name: x.displayName || x.state, slug: x.slug }; }),
    ].filter(Boolean);
  }, [category, subCategory, state, cats.data, states.data]);

  // "Other / Anya" is never offered as a choice
  const routeOptions = useMemo(() => routeAll.filter((o) => !o.hidden), [routeAll]);
  const storedId = blog.primaryRoute?.id || blog.primaryRoute?.ref;
  const current = routeAll.find((o) => o.kind === blog.primaryRoute?.kind && o.id === storedId);
  const primary = current || (urlLocked ? null : routeOptions[0]);
  const linkBase = primary || routeAll[0] || blog.primaryRoute;

  const savedPath = blog.path || "";                       // the link that is live now
  const savedSlug = savedPath.split("/").pop();
  const sectionSlug = primary?.slug || (urlLocked ? blog.primaryRoute?.slug : routeAll[0]?.slug) || "section";
  const finalSlug = slug.trim() || (urlLocked ? savedSlug : suggested) || "story-name";
  const newPath = `/${sectionSlug}/news/${finalSlug}`;
  const linkChanged = urlLocked && Boolean(savedPath) && newPath !== savedPath;
  const origin = (import.meta.env.VITE_CLIENT_URL || "").replace(/\/+$/, "");

  useEffect(() => {      // keep the stored choice valid when the editor unselects the section that was primary
    if (!urlLocked && primary && (blog.primaryRoute?.id !== primary.id || blog.primaryRoute?.kind !== primary.kind)) setBlog((p) => ({ ...p, primaryRoute: { kind: primary.kind, id: primary.id } }));
  }, [primary?.id, primary?.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // users only know "category": sub-categories are labelled the same
  const kindLabel = { category: "category", subCategory: "category", state: "state" };
  // const origin = (import.meta.env.VITE_CLIENT_URL || "yoursite.com").replace(/^https?:\/\//, "");

  // ── what may this person do with it? ──
  const isDraftStory = !isNewStory && (status === "DRAFT" || status === "REJECTED");
  const isScheduledStory = status === "SCHEDULED" || status === "APPROVED";
  const canPublish = can("news.publish");
  const isReviewer = type === "review" && can("news.approve") && status === "PENDING_REVIEW";   // an approver opened it from the review queue
  const admin = user?.role === "admin";                                                         // a publish date in the past: the server allows it for the admin role only
  const canDraft = isNewStory || isDraftStory;                                                  // live and archived stories never go back to draft; a scheduled one has "Back to draft"
  const needsReview = !canPublish && !isReviewer && (isNewStory || isDraftStory);               // this submit goes to the review queue
  const editedAfterApproval = isScheduledStory && !canPublish && !can("news.approve");          // saving sends it back to review: the approved text changed
  const submitIntent = isReviewer || isNewStory || isDraftStory ? "publish" : "save";
  const verb = isReviewer ? "Approve & publish" : needsReview ? "Submit for approval" : submitIntent === "publish" ? "Publish" : isArchived ? "Save changes" : "Update";

  const canSchedule = can("news.schedule");
  const showSchedule = canSchedule && Boolean(can("news.publish") || isSuper) && type !== "guest-news" && (isNewStory || isDraftStory || isScheduledStory);
  const scheduleLabel = isScheduledStory ? "Reschedule" : t("Schedule");
  const showPublishNow = canPublish && (isScheduledStory || isArchived);                       // publish a scheduled story earlier, or an archived one again
  const showBackToDraft = canSchedule && isScheduledStory;

  const goBackToEditor = () => {
    setEditorState("editor");
    setHasChanges(true);
    setTextEditor((p) => (
      { ...p, isReady: false }
    ));
  };

  const leave = (to) => {
    ["news", "news-counts", "review-queue", "featured-current"].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    clearLocalDraft(news_id);
    navigate(to);
  };

  const post = async (intent, { replaceFeatured, when, backdate } = {}) => {
    const endpoint = mode === "edit" && type === "guest-news" ? "/publish-guest-news" : mode === "edit" ? "/update-news" : "/create-news";
    const goesLive = intent === "publish" || (intent === "save" && isLiveStory);                 // only a story that is live can be featured
    const form = buildForm(goesLive ? blog : { ...blog, feature: { enabled: false } }, { newsId: news_id, intent, replaceFeatured, when, backdate, urlLocked, canEditSlug, regenerateSlug, canCredit: can("credit.give") });
    return httpClient.post(endpoint, form, { headers: { "Content-Type": "multipart/form-data" } });
  };

  /** post, and when another story is featured right now ask before replacing it. Returns null when the person said "keep it". */
  const send = async (intent, extra, toastId, loadingText) => {
    try { return await post(intent, extra); } catch (e) {
      const conflict = e?.response?.status === 409 && e.response.data?.data?.code === "FEATURED_CONFLICT" ? e.response.data.data.current : null;
      if (!conflict) throw e;
      toast.dismiss(toastId);
      const replace = await confirm({
        title: "Replace the featured story?", tone: "warning", confirmLabel: "Replace it", cancelLabel: "Keep it",
        message: `“${conflict.title}” is the featured story right now. If you continue it is removed from the top and this story takes its place.`,
      });
      if (!replace) return null;
      toast.loading(loadingText, { id: toastId });
      return post(intent, { ...extra, replaceFeatured: true });
    }
  };

  const blocked = () => {
    if (slugCheck.state === "taken" || slugCheck.state === "locked") { toast.error(slugCheck.message); return true; }
    return false;
  };

  // Save as draft / Back to draft (a scheduled story is taken off the schedule)
  const saveDraft = async () => {
    if (!title?.trim()) return toast.error("Add a title first");
    if (blocked()) return undefined;
    setBusy(true);
    const id = toast.loading(isScheduledStory ? "Moving back to draft…" : "Saving draft…");
    try {
      await post("draft");
      clearLocalDraft(news_id);
      toast.success(isScheduledStory ? "Moved back to draft" : "Saved as draft", { id });
      if (isNewStory) leave("/dashboard/draft-news");   // stay on the page only when editing an existing story
    } catch (e) {
      toast.error(errMsg(e, "Could not save the draft"), { id });
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  // the main button: publish / send for approval / approve / update / save an archived story
  const submit = async () => {
    if (!ready) return toast.error(`Missing: ${firstProblem?.text}`);
    if (blog.feature?.enabled && !blog.feature.until) return toast.error("Choose until when the story stays featured");
    if (blocked()) return undefined;
    const ok = await confirm({
      title: needsReview ? "Send for approval?" : isReviewer ? "Approve and publish?" : isArchived ? "Save changes?" : isScheduledStory ? "Save changes?" : verb === "Publish" ? "Publish this story?" : "Update this story?",
      message: needsReview
        ? "It will not go live yet. It is published as soon as an authorized person approves it, and you get a notification with the result."
        : isArchived ? "The story stays archived and off the website. Use “Publish again” when it should go back on."
          : editedAfterApproval ? "The story was already approved. Your changes need approval again before it is published."
            : isScheduledStory ? "The changes are saved and the story keeps its scheduled time."
              : linkChanged ? `The link changes from ${savedPath} to ${newPath}. The old link will redirect. Do not switch back to the old link later.`
                : blog.feature?.enabled ? "It goes live now and is pinned at the top of the site as the featured story."
                  : isLiveStory ? "The changes are visible on the website right away. If you changed the link, the old one will redirect."
                    : sendNotification ? "It goes live now and a push notification is sent to readers." : "It goes live right away.",
      tone: "primary", confirmLabel: t(verb),
    });
    if (!ok) return undefined;
    setBusy(true);
    const loading = needsReview ? "Sending for approval…" : mode === "edit" ? "Updating…" : "Publishing…";
    const id = toast.loading(loading);
    try {
      const res = await send(submitIntent, {}, id, loading);
      if (!res) { setBusy(false); return undefined; }
      const pending = Boolean(res.data?.pending || res.data?.submitted);
      toast.success(pending ? "Sent for approval. It will be published once an authorized person approves it." : isReviewer ? "Approved and published" : isArchived ? "Saved. The story is still archived." : mode === "edit" ? "Updated successfully" : "Published successfully", { id, duration: pending ? 7000 : 4000 });
      leave(isReviewer ? "/dashboard/review-news" : isArchived ? "/dashboard/archived-news" : isScheduledStory && !pending ? "/dashboard/schedule-news" : "/dashboard/news");
    } catch (e) { toast.error(errMsg(e, needsReview ? "Failed to send for approval" : "Failed to publish"), { id }); } finally { setBusy(false); }
    return undefined;
  };

  // scheduled story earlier than planned / archived story again: saves the edits AND makes it live
  const publishNow = async () => {
    if (!ready) return toast.error(`Missing: ${firstProblem?.text}`);
    if (blocked()) return undefined;
    const ok = await confirm({
      title: isArchived ? "Publish again?" : "Publish now?",
      message: isArchived ? "Your changes are saved and the story goes back on the website at its old link and with its original date." : "Your changes are saved and the story goes live immediately instead of at its scheduled time.",
      tone: "primary", confirmLabel: isArchived ? "Publish again" : "Publish now",
    });
    if (!ok) return undefined;
    setBusy(true);
    const id = toast.loading("Publishing…");
    try {
      const res = await send("publish", {}, id, "Publishing…");
      if (!res) { setBusy(false); return undefined; }
      toast.success(isArchived ? "The story is live again" : "Published successfully", { id });
      leave("/dashboard/news");
    } catch (e) { toast.error(errMsg(e, "Failed to publish"), { id }); } finally { setBusy(false); }
    return undefined;
  };

  // schedule (or reschedule). `backdate` = an admin picked a date in the past: the story is published now with that date.
  const schedule = async ({ backdate = false } = {}) => {
    if (!canSchedule) return toast.error("You don't have permission to schedule news");
    if (!ready) return toast.error(`Missing: ${firstProblem?.text}`);
    if (!post_time?.date) return toast.error("Please select the schedule date");
    if (!post_time?.time) return toast.error("Please select the schedule time");
    if (blocked()) return undefined;
    const loading = backdate ? "Publishing…" : isScheduledStory ? "Updating the schedule…" : "Scheduling…";
    const id = toast.loading(loading);
    try {
      const res = await send("schedule", { when: post_time, backdate }, id, loading);
      if (!res) return undefined;
      const st = res.data?.status;
      toast.success(res.data?.message || (st === "PUBLISHED" ? "Published" : "News scheduled successfully"), { id });
      setScheduleOpen(false);
      leave(st === "SCHEDULED" ? "/dashboard/schedule-news" : "/dashboard/news");
    } catch (e) { toast.error(errMsg(e, "Failed to schedule"), { id }); }
    return undefined;
  };

  return (
    <div className="mx-auto w-full max-w-7xl pb-20  lg:pb-8">
      <div className="sticky top-15 z-20 -mx-1 mb-3 sm:mb-5 flex flex-wrap items-center gap-2 sm:gap-3 bg-surface/90 backdrop-blur-xs px-2 py-2 sm:px-3 shadow-sm lg:flex-nowrap">
        <ArrowLeft className="text-black size-4.5 md:size-5 lg:size-6 cursor-pointer" onClick={goBackToEditor} />
        <div className="min-w-0 flex-1">
          <h1 className="text-base font-semibold tracking-tight text-fg sm:text-xl">{t("Story details")}</h1>
          <p className="text-xs text-fg-subtle">Topic, keywords, URL section and publishing options.</p>
        </div>

        {/* Desktop only: actions in the header, right side */}
        <div className="hidden lg:flex items-center gap-2">
          <Button variant="ghost" leftIcon={Eye} onClick={() => setPreviewOpen(true)} className="border border-line">
            {t("Full preview")}
          </Button>
          {canDraft && (
            <Button variant="outline" leftIcon={FileClock} disabled={busy} onClick={saveDraft}>
              Save as draft
            </Button>
          )}
          {showBackToDraft && (
            <Button variant="outline" leftIcon={FileClock} disabled={busy} onClick={saveDraft}>
              Back to draft
            </Button>
          )}
          {showSchedule && (
            <Button variant="outline" leftIcon={CalendarClock} onClick={() => setScheduleOpen(true)}>
              {scheduleLabel}
            </Button>
          )}
          {showPublishNow && (
            <Button variant="outline" leftIcon={isArchived ? ArchiveRestore : Send} disabled={busy} onClick={publishNow}>
              {isArchived ? "Publish again" : "Publish now"}
            </Button>
          )}
          <Button leftIcon={Send} loading={busy} onClick={submit}>
            {t(verb)}
          </Button>
        </div>
      </div>
      <div className="grid gap-3 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] ">
        <div className="space-y-3 sm:space-y-5 w-full flex flex-col">
          <Card padded={false}>
            <CardHeader icon={Info} title="Summary" description="What readers see in lists and on social cards" info="The short text under the headline in lists, on the home page and when the story is shared." />
            <div className="space-y-4 p-2.5 sm:p-5">
              <Field label="Short description" required
                info="Two or three lines that sum the story up. Shown under the headline and used as the search description when you leave the SEO description empty."
              >
                <Textarea
                  rows={4}
                  maxLength={CHAR_LIMIT}
                  value={description || ""}
                  className="hindi-font" placeholder="Two or three lines that sum the story up"
                  onChange={(e) => update({
                    description: e.target.value.replace(/\n/g, " ")
                  })}
                />
              </Field>
            </div>
          </Card>

          <Card padded={false}>
            <CardHeader
              title={`${t("Topic")} & ${t("Tags")}`}
              description="Topic = the subject page of the story. Keywords = what people type into search." info="Topic groups the story on a topic page (like “Elections”). Keywords are the words people search for - they help the story show up in search, in Hindi or English."
            />
            <div className="space-y-5 p-2.5 sm:p-5">
              <TagPicker
                required
                label={t("Topic")}
                max={TOPIC_LIMIT}
                value={topicList.map((x) => ({ title: x }))}
                onChange={(list) =>
                  update({ tags: list.map((x) => (typeof x === "string" ? x : x?.title || x?.name)).filter(Boolean) })
                }
              />
              <KeywordsField value={kw} onChange={(v) => update({ keywords: v })} onSuggest={can("tools.ai") ? onSuggest : undefined} suggesting={aiLoading} />
            </div>
          </Card>

          <Card padded={false}>
            <CardHeader icon={MapPin} title="Category, place & URL" description="Where the story appears and how its link looks" info="Choose where the story belongs. The link of the story starts with ONE of these (the primary section), for example yoursite.com/politics/news/story-name." />
            <div className="space-y-5 p-2.5 sm:p-5">
              <TaxonomyFields
                value={{ category, subCategory, state, district }}
                onChange={(x) => update(x)}
                categoryRequired={false}
                mergeCategories
              />

              <div className="rounded-lg sm:rounded-2xl border border-line bg-surface-2/50 p-2 sm:p-4">
                <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-fg"><Link2 className="size-4 text-fg-subtle" />Story link
                  <InfoTip>The first part of the link is the primary section. It is required: pick a category or state above. If you choose several, mark the one the link should use. Readers and Google will see this link.</InfoTip>
                </p>
                {!linkBase ? (
                  <p className="rounded-xl bg-warning-soft p-3 text-sm text-fg-muted">Choose a category or state - the story link needs one of them.</p>
                ) : (
                  <>
                    {!slugLocked && routeOptions.length > 0 && (
                      <div role="radiogroup" aria-label="Primary section of the link" className="mb-3 flex flex-wrap gap-2">
                        {routeOptions.map((o) => {
                          const on = primary?.id === o.id && primary?.kind === o.kind;
                          return (
                            <button key={o.kind + o.id} type="button" role="radio" aria-checked={on} onClick={() => update({ primaryRoute: { kind: o.kind, id: o.id } })}
                              className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors", on ? "border-fg bg-fg text-canvas" : "border-line bg-surface text-fg-muted hover:border-line-strong")}>
                              {on && <Check className="size-3" strokeWidth={3} />}{o.name}<span className={cn("text-[10px]", on ? "opacity-70" : "text-fg-faint")}>{kindLabel[o.kind]}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <p className="break-all rounded-xl border border-line bg-surface px-3 py-2.5 font-mono text-xs text-fg-muted sm:text-sm">
                      {origin}<b className="text-fg">{newPath}</b>
                    </p>
                    <p className="mt-2 text-xs text-fg-subtle">Primary section: <b className="text-fg">{primary?.name || sectionSlug}</b></p>
                    {linkChanged && (
                      <p className="mt-2 rounded-xl bg-warning-soft p-3 text-xs text-fg-muted">
                        Old link: <span className="break-all font-mono">{savedPath}</span><br />
                        It will redirect to the new link. <b>Do not switch back to the old link later</b>, because some readers may get a redirect error.
                      </p>
                    )}
                    {/* {!urlLocked && routeOptions.length > 1 && <p className="mt-2 text-xs text-fg-subtle">Primary section: <b className="text-fg">{primary?.name}</b>. Tap another one to change it.</p>} */}
                    {slugLocked ? (
                      <p className="mt-2 flex items-start gap-1.5 text-xs text-fg-subtle"><Lock className="mt-0.5 size-3.5 shrink-0" />The link is locked because the story was published. It never changes, so Google and shared links keep working.</p>
                    ) : (
                      <div className="mt-3 space-y-1.5">
                        {urlLocked && (
                          <p className="text-xs text-warning">
                            This story is live. Change its link only to correct a mistake.
                          </p>
                        )}
                        <Field label="Story name in the link" hint={urlLocked ? "Change it only to correct a mistake. Leaving it empty keeps the current link." : "Suggested from the title. It is only a preview: nothing is saved until you use it or type your own. If you leave this empty, the link is made when the story is saved."}>
                          <div className="flex items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <Input value={slug} maxLength={300} placeholder={urlLocked ? "Empty keeps the current link" : slugBusy ? "Making the link…" : suggested || "story-name"} className="font-mono"
                                onChange={(e) => onSlugInput(e, (v) => update({ slug: v }), false)} />
                            </div>
                            {!slug.trim() && suggested && (
                              <Button type="button" variant="outline" onClick={() => update({ slug: suggested })}>Use this</Button>
                            )}
                          </div>
                        </Field>
                        {slugCheck.state !== "idle" && (
                          <p className={cn("text-xs", slugCheck.state === "free" ? "text-success" : slugCheck.state === "checking" ? "text-fg-subtle" : "text-danger")}>
                            {slugCheck.state === "checking" ? "Checking…" : slugCheck.message}
                          </p>
                        )}
                        {!urlLocked && !isNewStory && blog.slug && title && (
                          <label className="flex cursor-pointer items-center gap-2 text-xs text-fg-muted">
                            <input type="checkbox" checked={regenerateSlug} onChange={(e) => setRegenerateSlug(e.target.checked)} />
                            Rebuild the link from the new title when I save (only if the story name above is empty)
                          </label>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </Card>

          <CreditPicker value={blog.credit} onChange={(p) => update({ credit: p })} excludeId={typeof blog.author === "object" ? blog.author?._id : blog.author} />

          <AdvancedPanel blog={blog} update={update} title={title} description={description} canFeature={can("news.feature") && canPublish && !isArchived && !isScheduledStory} currentFeatured={featuredNow} editingId={news_id} />
        </div>

        <aside className="space-y-5 lg:sticky lg:top-34 lg:self-start">
          <Card padded={false} className="overflow-hidden">
            <div className="relative aspect-video w-full bg-surface-3">
              {banner ? <img src={banner} alt="" onError={handleImageError} className="size-full object-cover" /> : <div className="grid size-full place-items-center text-fg-faint"><ImageIcon className="size-10" /></div>}
              {isVideo && <Badge tone="neutral" className="absolute left-3 top-3 bg-ink/80 text-paper"><Video className="size-3" />Video</Badge>}
            </div>
            <div className="space-y-1 p-4">
              <h2 className="hindi-font line-clamp-2 text-lg font-semibold  text-fg pt-1">{title || "—"}</h2>
              <p className="hindi-font line-clamp-3 text-sm text-fg-subtle">{description}</p>
            </div>
          </Card>
          {isArchived && (
            <Alert tone="warning">
              This story is archived: off the website. You can edit it and publish it again at the same link. It cannot go back to draft or be scheduled.
            </Alert>
          )}
          {isScheduledStory && (
            <Alert tone="info">
              Scheduled for <b>{fmtPublishAt(blog.publishAt)}</b>.{editedAfterApproval && " Saving your changes sends the story for approval again."}
            </Alert>
          )}
          {needsReview && (
            <Alert tone="info">
              Your story is reviewed before it goes live. After you submit it, an authorized person approves it and only then is it published. You are notified of the result.
            </Alert>
          )}
          <Card>
            <p className="mb-3 text-sm font-semibold text-fg">{needsReview ? "Before you submit" : "Before you publish"}</p>
            <ul className="space-y-2.5">{checks.map((c) => <Check_ key={c.text} ok={c.ok}>{c.text}</Check_>)}</ul>
          </Card>
          {(canPublish || isReviewer) && (
            <Card>
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <span className="text-sm"><span className="flex items-center gap-1 font-semibold text-fg">{t("Send push notification")}<InfoTip>Sends a notification to readers who allowed alerts, the moment the story goes live.</InfoTip></span><span className="block text-fg-subtle">Alert readers when it goes live</span></span>
                <Switch checked={Boolean(sendNotification)} onChange={(v) => update({ sendNotification: v })} />
              </label>
            </Card>
          )}

          <div className="fixed inset-x-0 -bottom-5 z-30 flex justify-between flex-wrap lg:grid lg:grid-cols-2 gap-2 border-t border-line bg-surface/95 p-3 backdrop-blur lg:static lg:z-auto lg:grid-cols-1 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
            <Button
              size="lg"
              leftIcon={Send}
              loading={busy}
              onClick={submit}
              className="order-3 lg:order-1 lg:w-full max-sm:max-w-fit max-sm:px-5">{t(verb)}
            </Button>
            {canDraft && <Button size="lg" variant="outline" leftIcon={FileClock} disabled={busy} onClick={saveDraft} className="order-2 lg:w-full">Save as draft</Button>}
            {showBackToDraft && <Button size="lg" variant="outline" leftIcon={FileClock} disabled={busy} onClick={saveDraft} className="order-2 lg:w-full">Back to draft</Button>}
            {showPublishNow && <Button size="lg" variant="outline" leftIcon={isArchived ? ArchiveRestore : Send} disabled={busy} onClick={publishNow} className="order-2 lg:w-full">{isArchived ? "Publish again" : "Publish now"}</Button>}
            {showSchedule && (
              <Button size="lg" variant="outline" leftIcon={CalendarClock} onClick={() => setScheduleOpen(true)} className="hidden lg:inline-flex lg:order-3 lg:w-full">{scheduleLabel}</Button>
            )}
            <Button size="lg" variant="ghost" leftIcon={Eye} onClick={() => setPreviewOpen(true)} className="order-1 px-3 lg:order-4 lg:w-full lg:border lg:border-line"><span className="sr-only lg:not-sr-only">{t("Full preview")}</span></Button>
          </div>
          {showSchedule && (
            <Button variant="outline" leftIcon={CalendarClock} onClick={() => setScheduleOpen(true)} className="w-full lg:hidden">{scheduleLabel}</Button>
          )}
        </aside>
      </div>

      <NewsPreview open={previewOpen} onClose={() => setPreviewOpen(false)} news={previewNews} />
      {showSchedule && (
        <SchedulePopUp
          popupOpen={scheduleOpen} setPopUpOpen={setScheduleOpen} post_time={post_time} handleSchedule={schedule} allowPast={admin}
          handleDateChange={(val) => update({ post_time: { ...post_time, date: val } })}
          handleTimeChange={(i) => { setTimeIndex(i); update({ post_time: { ...post_time, time: timeOptions[i] } }); }}
          timeOptions={timeOptions} selectedTimeIndex={timeIndex}
        />
      )}
      <AITagsPopup isOpen={aiPopup} onClose={() => setAiPopup(false)} aiGeneratedTags={aiTags} existingTags={[...kw.hi, ...kw.en]}
        onAddTags={onAddAI} onRegenerate={() => generateAI(true)} isRegenerating={aiLoading} onRemoveTags={onRemoveAI} />
    </div>
  );
};

export default PublishForm;