import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ExternalLink, Radio, Search, Send, ChevronDown, RotateCcw, CheckCircle2, Circle, Lightbulb, Lock, Undo2, Redo2 } from "lucide-react";
import toast from "react-hot-toast";
import httpClient from "../../api/httpClient";
import usePermission from "../../hooks/usePermission";
import { useApiMutation } from "../../hooks/admin";
import { useLiveNewsItem } from "../../hooks/live";
import { Alert, Badge, Button, Card, ChipInput, ErrorState, Field, Input, PageLoader, StatusBadge, Tabs, Textarea, useConfirm } from "../../components/ui";
import CreditPicker from "../../components/credit/CreditPicker";
import { asPerson, creditId } from "../../lib/credit";
import MediaImageField from "../../components/media/MediaImageField";
import ErrorBoundary from "../../components/ErrorBoundary.jsx";
import DraftNotices, { LockedArea } from "../../components/draft/DraftNotices.jsx";
import useLocalDraft from "../../hooks/useLocalDraft.js";
import { blocksSig, liveDrafts } from "../../lib/draftStore.js";
import { cn } from "../../lib/cn";
import { fromIstInput, fmtISTDateTime, toIstInput } from "../../lib/time";
import { siteUrl } from "../../lib/share";
import { truncate } from "../../utils/utils.js";
import { makeSlug, onSlugInput } from "../../lib/slug.js";
import RichEditor from "../../components/editor/RichEditor.jsx";

const LIST_PATH = "/dashboard/live";

/** Loads the live news (edit) and mounts the form once the data is there, so the editor starts with the right content. */
export default function LiveNewsFormPage() {
  const { slug } = useParams();
  const { data: live, isLoading, error, refetch } = useLiveNewsItem(slug);
  if (slug && error) return <ErrorState error={error} onRetry={refetch} />;
  if (slug && (isLoading || !live)) return <PageLoader />;
  return <LiveForm key={live?._id || "new"} live={live} />;
}

const modesFor = (canPublish) => ({
  draft: { label: "Save as draft", submit: "Save draft" },
  live: canPublish ? { label: "Publish now", submit: "Publish" } : { label: "Submit for approval", submit: "Submit for approval" },
  scheduled: canPublish ? { label: "Schedule", submit: "Schedule" } : { label: "Schedule (needs approval)", submit: "Submit for approval" },
});

function LiveForm({ live }) {
  const navigate = useNavigate();
  const { can, user } = usePermission();
  const editing = Boolean(live);
  const canPublish = can("live.publish");
  const status = live?.status || "draft";
  const isLive = status === "live";
  const isEnded = status === "ended";
  const slugLocked = Boolean(live?.post_time);            // the server refuses slug changes after the first publish
  const slugDisabled = slugLocked && !can("live.edit_slug");
  const canBackdate = user?.role === "admin" && !live?.post_time;
  const confirm = useConfirm();
  const MODES = modesFor(canPublish);
  const needsReview = !canPublish;
  const waiting = Boolean(live?.need_approval);                       // submitted, an approver has not decided yet
  const rejected = Boolean(live?.rejected_at) && !waiting;            // sent back with a reason
  const showModes = !waiting && (!editing || ["draft", "scheduled"].includes(status));
  const [suggested, setSuggested] = useState("");
  const [slugBusy, setSlugBusy] = useState(false);

  // what the server has (empty values for a new story)
  const [base] = useState(() => ({
    f: {
      title: live?.title || "",
      description: live?.description || "",
      imageAlt: live?.imageAlt || "",
      slug: live?.slug || "",
      tags: (live?.tags || []).map((t) => ({ title: t })),
      credit: asPerson(live?.credit),
      startTime: live?.startTime ? toIstInput(live.startTime) : "",
      mode: status === "scheduled" ? "scheduled" : (waiting || rejected) && live?.requestedStatus ? live.requestedStatus : "draft",
      seo: { metaTitle: live?.seo?.metaTitle || "", metaDescription: live?.seo?.metaDescription || "", focusKeyword: live?.seo?.focusKeyword || "" },
    },
    // the cover is a REFERENCE to a media-library image: id = what is saved, url = only for the preview
    cover: { id: live?.imageMedia || "", url: live?.image || "" },
    content: live?.content,
  }));

  const editor = useRef(null);
  const contentSig = useRef(blocksSig(base.content));
  const [f, setF] = useState(base.f);
  const [cover, setCover] = useState(base.cover);
  const [content, setContent] = useState(base.content);
  const [seed, setSeed] = useState({ key: 0, content: base.content }); // what the editor is built from
  const [dirty, setDirty] = useState(false);
  const [seoOpen, setSeoOpen] = useState(Boolean(live?.seo?.metaTitle || live?.seo?.metaDescription || live?.seo?.focusKeyword));

  const loadEditor = (next) => {
    contentSig.current = blocksSig(next);
    setContent(next);
    setSeed((s) => ({ key: s.key + 1, content: next }));
  };

  // `d` arrives already merged over the current data
  const applyDraft = (d) => {
    setF(slugDisabled ? { ...d.f, slug: base.f.slug } : d.f);
    setCover(d.cover);
    loadEditor(d.content);
    setDirty(true);
  };

  const data = useMemo(() => ({ f, cover, content }), [f, cover, content]);
  const local = useLocalDraft({ store: liveDrafts, id: live?.slug, data, loaded: true, onApply: applyDraft });

  const resetToSaved = () => {
    setF(base.f);
    setCover(base.cover);
    loadEditor(base.content);
    setDirty(false);
  };

  const touch = () => { setDirty(true); local.markDirty(); };
  const set = (p) => { setF((s) => ({ ...s, ...p })); touch(); };
  const setSeo = (p) => set({ seo: { ...f.seo, ...p } });

  const onContentChange = async () => {
    try {
      const next = await editor.current?.save();
      if (!next || blocksSig(next) === contentSig.current) return; // nothing really changed
      contentSig.current = blocksSig(next);
      setContent(next);
      touch();
    } catch { /* ignore */ }
  };

  // preview only: while the slug is empty (nothing typed, nothing saved by the server), show one made from the title.
  // It is never written into the form; the server makes the real one on save.
  useEffect(() => {
    if (slugLocked || f.slug.trim() || !f.title.trim()) { setSuggested(""); setSlugBusy(false); return undefined; }
    let alive = true;
    setSlugBusy(true);
    const id = setTimeout(async () => {
      try { const s = await makeSlug(f.title); if (alive) setSuggested(s); } finally { if (alive) setSlugBusy(false); }
    }, 800);
    return () => { alive = false; clearTimeout(id); };
  }, [f.title, f.slug, slugLocked]);

  // warn before closing the tab with unsaved work
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // cover chosen in the media picker (null = removed). Its alt text fills the alt field; you can still edit it below.
  const pickCover = (pick) => {
    setCover(pick ? { id: pick._id, url: pick.url } : { id: "", url: "" });
    if (pick?.altText) setF((s) => ({ ...s, imageAlt: pick.altText }));
    touch();
  };

  const back = () => navigate(LIST_PATH);

  const save = useApiMutation(async (body) => {
    const fd = new FormData();
    Object.entries(body).forEach(([k, v]) => { if (v !== undefined) fd.append(k, typeof v === "string" ? v : JSON.stringify(v)); });
    const { data } = editing ? await httpClient.put(`/live/${live.slug}`, fd) : await httpClient.post("/live", fd);
    return data;
  }, {
    invalidate: ["live-news"],
    onSuccess: (data) => {
      local.clear();
      setDirty(false);
      if (data?.pending || data?.submitted) toast.success("Sent for approval. It will go live once an authorized person approves it.", { duration: 7000 });
      back();
    },
  });

  const submit = async (e) => {
    e?.preventDefault?.();
    const title = f.title.trim();
    if (!title) return toast.error("Write a title");
    // `content` is the fallback if the editor crashed: never send an empty story over the real one
    const body = (await editor.current?.save()) || content || { blocks: [] };
    const hasBody = body.blocks?.length > 0;
    const publishing = !editing ? f.mode !== "draft" : ["draft", "scheduled"].includes(status) && f.mode !== "draft";

    if (publishing) {
      if (!cover.url) return toast.error("Add a cover image before publishing");
      if (!hasBody && !f.description.trim()) return toast.error("Add a short strap line or some story text before publishing");
    }
    let backdate = false;
    if (showModes && f.mode === "scheduled") {
      if (!f.startTime) return toast.error("Choose when the coverage starts");
      if (fromIstInput(f.startTime) <= new Date()) {
        if (!canBackdate) return toast.error("The start time must be in the future (IST)");
        if (!(await confirm({ title: "Publish with a past date?", message: "It goes live right now and shows the date you chose.", tone: "warning", confirmLabel: "Publish" }))) return;
        backdate = true;
      }
    }
    if (needsReview && showModes && f.mode !== "draft") {
      const ok = await confirm({
        title: "Send for approval?",
        message: f.mode === "scheduled"
          ? "It will not go live yet. Once an authorized person approves it, it goes live at the chosen time (or right away if that time has already passed). You get a notification with the result."
          : "It will not go live yet. It goes live as soon as an authorized person approves it, and you get a notification with the result.",
        tone: "primary", confirmLabel: "Submit for approval",
      });
      if (!ok) return;
    }

    const seo = { ...(live?.seo || {}), ...f.seo }; delete seo._id;
    const payload = {
      title,
      description: f.description,
      imageAlt: f.imageAlt,
      content: body,
      tags: f.tags.map((t) => t.title),
      seo,
    };
    // credit (byline): "" removes it. Without credit.give an empty value is never sent (the server would refuse it).
    if (creditId(f.credit) || can("credit.give")) payload.credit = creditId(f.credit);
    // image by reference: the library image id. "null" = removed. (An old cover that is not in the library is left as it is.)
    if (cover.id) payload.imageMedia = cover.id;
    else if (!cover.url) payload.imageMedia = "null";
    if (!slugDisabled && f.slug.trim() && f.slug.trim() !== live?.slug) {
      if (slugLocked && !(await confirm({ title: "Change the link?", message: "The old link will redirect to the new one. Do not switch back later.", tone: "warning", confirmLabel: "Change it" }))) return;
      payload.slug = f.slug.trim();
    }

    if (!waiting && ["draft", "scheduled"].includes(status)) {
      if (f.mode === "scheduled") payload.startTime = fromIstInput(f.startTime).toISOString();
      else if (f.mode === "draft") payload.startTime = f.startTime ? fromIstInput(f.startTime).toISOString() : "";
      if (f.mode !== status) payload.status = f.mode;
    }
    if (backdate) Object.assign(payload, { status: "live", backdate: "true" });
    save.mutate(payload);
  };

  const resetForm = () => {
    if (!window.confirm("Clear the local draft and start again?")) return;
    local.startFresh(resetToSaved);
  };

  const modeItems = Object.entries(MODES).map(([value, m]) => ({ value, label: m.label }));
  const submitLabel = (editing && (isLive || isEnded)) || waiting ? "Save changes" : MODES[f.mode].submit;
  const submitIcon = !showModes || f.mode === "draft" ? undefined : canPublish ? (f.mode === "live" ? Radio : undefined) : Send;

  // ── "ready" checklist (display only, the real checks stay in submit) ──
  const checklist = [
    { label: "Title", done: Boolean(f.title.trim()) },
    { label: "Cover image", done: Boolean(cover.url) },
    { label: "Strap line or story text", done: Boolean(f.description.trim()) || Boolean(content?.blocks?.length) },
    ...(f.mode === "scheduled" && showModes ? [{ label: "Publish time", done: Boolean(f.startTime) }] : []),
  ];
  const doneCount = checklist.filter((c) => c.done).length;

  const ActionButtons = ({ stacked }) => (
    <div className={cn("flex gap-2", stacked ? "flex-col" : "items-center")}>
      <Button type="button" onClick={submit} size={stacked ? "lg" : undefined} block={stacked} loading={save.isPending} leftIcon={submitIcon}>{submitLabel}</Button>
      {stacked && editing && (isLive || isEnded) && (
        <Button type="button" variant="ghost" block leftIcon={ExternalLink} onClick={() => window.open(siteUrl(`/live/${live.slug}`), "_blank", "noopener")}>View on website</Button>
      )}
      <Button type="button" variant="outline" block={stacked} leftIcon={RotateCcw} onClick={resetForm} disabled={save.isPending} className={stacked ? undefined : "max-sm:px-2"}>
        <span className={stacked ? undefined : "max-sm:hidden"}>Reset</span>
      </Button>
    </div>
  );

  if (!local.checked) return <PageLoader />;

  return (
    <>
      <DraftNotices local={local} serverUpdatedAt={live?.contentUpdatedAt || live?.updatedAt} onReset={resetToSaved} />
      <LockedArea locked={local.locked}>
        <div className="mx-auto w-full p-0 sm:p-3 sm:bg-surface rounded-md">
          {/* TOP BAR: title always; buttons only on mobile/tablet (desktop buttons live in the right panel) */}
          <nav className="sticky top-15 z-20 mb-1 sm:mb-4 flex w-full items-center gap-2 bg-surface/90 p-2 shadow-card backdrop-blur-xs sm:px-3">
            <button type="button" onClick={back} disabled={save.isPending} aria-label="Back" className="grid size-9 shrink-0 place-items-center rounded-full text-fg-muted hover:bg-surface-2 focus-ring">
              <ArrowLeft className="size-5" />
            </button>
            <p className="min-w-0 flex-1 line-clamp-1 text-base font-medium text-fg sm:text-xl lg:text-2xl">
              {f.title.trim() ? truncate(f.title, 120) : editing ? "Edit live news" : "New live news"}
            </p>
            <div className="lg:hidden"><ActionButtons /></div>
          </nav>

          <section>
            {/*
              Mobile: single column  -> cover, title, editor, then the settings panel
              Desktop (lg+): left = cover / title / editor, right = sticky panel (actions, checklist, tags, SEO, tips)
            */}
            <div className="w-full sm:p-3 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-x-6">
              {/* ---------- LEFT: cover image ---------- */}
              <div className="lg:col-start-1 lg:row-start-1">
                <div className="mb-3 sm:mb-8 rounded-lg sm:rounded-2xl border border-line/50 bg-surface p-1 sm:p-3 shadow-card">
                  <MediaImageField
                    value={cover.url}
                    onChange={pickCover}
                    pickerTitle="Select live cover image"
                    placeholder="/news-banner.png"
                    hint="Pick from the media library or upload a 16:9 image (1280 × 720 looks best). “Use default image” fills in the default chosen in the media library."
                  />
                  <div className="mt-2 sm:mt-4">
                    <Input value={f.imageAlt} onChange={(e) => set({ imageAlt: e.target.value })} maxLength={200} placeholder="Image description (alt text, helps search & accessibility)" className="hindi-font" />
                  </div>
                </div>
              </div>

              {/* ---------- LEFT: title + strap line ---------- */}
              <div className="lg:col-start-1 lg:row-start-2">
                <div className="mb-2 sm:mb-8 space-y-3 rounded-lg sm:rounded-2xl border border-line/50 bg-surface p-1.5 sm:p-3 shadow-card">
                  <textarea
                    value={f.title}
                    onChange={(e) => set({ title: e.target.value.replace(/\n/g, " ") })}
                    maxLength={300}
                    rows={2}
                    placeholder="Live news title"
                    autoFocus={!editing}
                    className="hindi-font w-full resize-none border-none bg-transparent text-xl font-semibold leading-tight text-fg outline-none placeholder-fg-faint sm:text-2xl"
                  />
                  <div className="flex items-center justify-between px-1 text-xs max-sm:hidden">
                    <span className="text-fg-subtle">Short, specific headlines work best.</span>
                    <span className={f.title.length > 100 ? "text-danger" : "text-fg-subtle"}>{f.title.length}/100</span>
                  </div>
                </div>
                <div className="mb-2 sm:mb-8 space-y-3 rounded-lg sm:rounded-2xl border border-line/50 bg-surface p-1.5 sm:p-3 shadow-card">
                  <Field label="Description" hint="One or two lines shown under the headline and used in listings.">
                    <Textarea rows={2} value={f.description} maxLength={300} onChange={(e) => set({ description: e.target.value.replace(/\n/g, " ") })} className="hindi-font" />
                  </Field>
                </div>
              </div>

              {/* ---------- LEFT: story editor ---------- */}
              <div className="lg:col-start-1 lg:row-start-3 mb-4 lg:mb-0 rounded-xl sm:rounded-2xl border border-line/50 bg-surface p-1 sm:p-3 shadow-card max-sm:mt-4 lg:mt-0">
                <div className="mb-2 sm:mb-4 flex items-center justify-between gap-2 px-1">
                  <div>
                    <h3 className="text-lg font-bold text-fg sm:text-xl">Story</h3>
                    <p className="text-[10px] text-fg-subtle sm:text-sm">Write the live story with the rich text editor</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" title="Undo (Ctrl+Z)" onClick={() => editor.current?.undo()} className="rounded p-1.5 text-fg-muted hover:bg-surface-2">
                      <Undo2 size={18} />
                    </button>
                    <button type="button" title="Redo (Ctrl+Y)" onClick={() => editor.current?.redo()} className="rounded p-1.5 text-fg-muted hover:bg-surface-2">
                      <Redo2 size={18} />
                    </button>
                  </div>
                </div>
                <ErrorBoundary key={seed.key} onBack={() => loadEditor(content)}>
                  <RichEditor
                    ref={editor}
                    initialData={seed.content}
                    onChange={onContentChange}
                    placeholder="Write the story behind this live coverage…"
                    className="font-anekdevanagari min-h-[400px] rounded-xl border border-line bg-surface-2/30 p-2 text-fg transition-all focus-within:border-transparent focus-within:ring-2 focus-within:ring-primary sm:p-6"
                  />
                </ErrorBoundary>
              </div>

              {/* ---------- RIGHT (desktop) / below the editor (mobile) ---------- */}
              <aside className="space-y-4 lg:col-start-2 lg:row-start-1 lg:row-span-3 lg:self-start lg:sticky lg:top-32">
                {/* publish panel */}
                <Card className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-fg">Publish</p>
                    <div className="flex items-center gap-2">
                      <span className="hidden text-xs text-fg-subtle lg:inline">Auto-saved on this device</span>
                      {editing && (waiting
                        ? <Badge tone="warning" size="sm">Needs approval</Badge>
                        : rejected ? <Badge tone="danger" size="sm">Rejected</Badge>
                          : <StatusBadge status={status === "live" ? "published" : status} />)}
                    </div>
                  </div>

                  {waiting && (
                    <Alert tone="warning" title="Waiting for approval">
                      An authorized person has to approve this story. It then goes {live.requestedStatus === "scheduled" ? "live at the scheduled time" : "live right away"}. You can still correct it meanwhile.
                    </Alert>
                  )}
                  {rejected && (
                    <Alert tone="danger" title={`Rejected${live.rejected_by?.username ? ` by ${live.rejected_by.username}` : ""} · ${fmtISTDateTime(live.rejected_at)}`}>
                      <p className="whitespace-pre-line">{live.rejected_reason}</p>
                      <p className="mt-1">Fix it and submit again, or <Link to={`/dashboard/review/live/${live.slug}`} className="font-medium underline">apply again from the review page</Link>.</p>
                    </Alert>
                  )}

                  {isLive && (
                    <Alert tone="success" title="This story is published">
                      On the website since {fmtISTDateTime(live.post_time || live.startTime)}.
                    </Alert>
                  )}
                  {isEnded && (
                    <Alert tone="info" title="This story has ended">
                      Ended {fmtISTDateTime(live.endTime)}. You can still correct the story.
                    </Alert>
                  )}

                  {showModes && (
                    <>
                      {modeItems.length > 1 && <Tabs variant="pill" value={f.mode} onChange={(mode) => set({ mode })} items={modeItems} className="w-full [&>button]:flex-1" />}
                      {needsReview && f.mode !== "draft" && (
                        <Alert tone="info">Your story is reviewed before it goes live. After you submit it, an authorized person approves it and only then is it published. You are notified of the result.</Alert>
                      )}
                      {f.mode === "scheduled" && (
                        <Field label="Publish time" required hint={needsReview ? "India time (IST). Once approved it goes live at this time." : "India time (IST). It is published by itself at this time."}>
                          <Input type="datetime-local" value={f.startTime} min={canBackdate ? undefined : toIstInput()} onChange={(e) => set({ startTime: e.target.value })} />
                        </Field>
                      )}
                      {f.mode === "live" && canPublish && <p className="text-xs text-fg-subtle">The story appears on the website the moment you press “Publish”.</p>}
                    </>
                  )}

                  <div className="hidden border-t border-line pt-4 lg:block"><ActionButtons stacked /></div>
                  {/* phones & tablets: the same buttons live in the top bar, keep a "view" link here */}
                  {editing && (isLive || isEnded) && (
                    <Button type="button" variant="ghost" block leftIcon={ExternalLink} className="lg:hidden" onClick={() => window.open(siteUrl(`/live/${live.slug}`), "_blank", "noopener")}>View on website</Button>
                  )}
                </Card>

                <CreditPicker value={f.credit} onChange={(p) => set({ credit: p })} />

                <Card className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-fg">Page address</p>
                    {slugDisabled && <Badge size="sm"><Lock className="mr-1 inline size-3" />Locked</Badge>}
                  </div>
                  <p className="break-all rounded-lg bg-surface-2 px-3 py-2 font-mono text-xs text-fg-muted">
                    {siteUrl(`/live/${f.slug.trim() || live?.slug || suggested || "…"}`)}
                  </p>
                  {slugLocked && f.slug.trim() && f.slug.trim() !== live?.slug && (
                    <p className="rounded-lg bg-warning-soft p-3 text-xs text-fg-muted">
                      Old link: <span className="break-all font-mono">/live/{live.slug}</span><br />
                      It will redirect to the new link. <b>Do not switch back later.</b>
                    </p>
                  )}
                  <Field
                    label="Slug"
                    hint={slugDisabled
                      ? "The address cannot change after the first publish."
                      : slugLocked
                        ? "Change it only to correct a mistake. Leaving it empty keeps the current link."
                        : "Suggested from the title. It is only a preview: nothing is saved until you use it or type your own. If you leave this empty, the address is made when the story is saved."}
                  >
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <Input
                          value={f.slug}
                          disabled={slugDisabled}
                          maxLength={300}
                          placeholder={slugBusy ? "Making the address…" : suggested || "my-live-story"}
                          className="font-mono"
                          onChange={(e) => onSlugInput(e, (v) => set({ slug: v }))}
                        />
                      </div>
                      {!slugLocked && !f.slug.trim() && suggested && (
                        <Button type="button" variant="outline" onClick={() => set({ slug: suggested })}>Use this</Button>
                      )}
                    </div>
                  </Field>
                </Card>

                <Card className="space-y-3">
                  <p className="text-sm font-semibold text-fg">Tags</p>
                  <ChipInput value={f.tags} onChange={(tags) => set({ tags })} max={15} placeholder="Type a tag, press Enter" />
                </Card>

                <Card padded={false}>
                  <button type="button" onClick={() => setSeoOpen((v) => !v)} aria-expanded={seoOpen} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-fg-muted"><Search className="size-4" /></span>
                    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-fg">SEO</span><span className="block text-xs text-fg-subtle">Search title and description</span></span>
                    {(f.seo.metaTitle || f.seo.metaDescription) ? <Badge tone="success" size="sm">Custom</Badge> : <Badge size="sm">Auto</Badge>}
                    <ChevronDown className={cn("size-4 shrink-0 text-fg-subtle transition-transform", seoOpen && "rotate-180")} />
                  </button>
                  {seoOpen && (
                    <div className="space-y-4 border-t border-line p-4">
                      <Field label="SEO title" hint={`${f.seo.metaTitle.length}/120 · empty = the title`}>
                        <Input value={f.seo.metaTitle} maxLength={120} className="hindi-font" placeholder={f.title || "Title"} onChange={(e) => setSeo({ metaTitle: e.target.value })} />
                      </Field>
                      <Field label="SEO description" hint={`${f.seo.metaDescription.length}/320 · empty = the strap line`}>
                        <Textarea rows={3} value={f.seo.metaDescription} maxLength={320} className="hindi-font" placeholder={f.description || "Short description"} onChange={(e) => setSeo({ metaDescription: e.target.value.replace(/\n/g, " ") })} />
                      </Field>
                    </div>
                  )}
                </Card>

                {/* desktop readiness checklist */}
                <div className="hidden rounded-2xl border border-line/50 bg-surface p-4 shadow-card lg:block">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-base font-semibold text-fg">{needsReview ? "Before you submit" : "Ready to continue?"}</h3>
                    <span className="text-xs text-fg-subtle">{doneCount}/{checklist.length}</span>
                  </div>
                  <ul className="space-y-1.5">
                    {checklist.map((item) => (
                      <li key={item.label} className={cn("flex items-center gap-2 text-sm", item.done ? "text-success" : "text-fg-muted")}>
                        {item.done ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                        {item.label}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* desktop tips */}
                <div className="hidden rounded-2xl border border-line/50 bg-surface-2/50 p-4 lg:block">
                  <div className="mb-2 flex items-center gap-2">
                    <Lightbulb size={16} className="text-primary" />
                    <h3 className="text-sm font-semibold text-fg">Tips</h3>
                  </div>
                  <ul className="list-disc space-y-1.5 pl-4 text-xs text-fg-muted">
                    <li>Your work is saved in this browser as you type and comes back after a refresh.</li>
                    <li>Times are India time (IST). A scheduled story goes live by itself.</li>
                    <li>After the first publish, the address changes only with permission.</li>
                    <li><b>Reset</b> clears the local draft. It does not delete anything already saved on the server.</li>
                  </ul>
                </div>
              </aside>
            </div>
          </section>
        </div>
      </LockedArea>
    </>
  );
}