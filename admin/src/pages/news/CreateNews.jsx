import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { History, RotateCcw, Trash2, TriangleAlert } from "lucide-react";
import BlogEditor from "../../components/BlogEditor.jsx";
import Loader from "../../components/Loader.jsx";
import PublishForm from "../../components/PublishForm.jsx";
import ErrorBoundary from "../../components/ErrorBoundary.jsx";
import httpClient from "../../api/httpClient.js";
import { normalizeBlog } from "../../components/taxonomy/TaxonomyFields.jsx";
import usePermission from "../../hooks/usePermission.js";
import { Alert, Button } from "../../components/ui";
import { EditorContext } from "../../context/EditorContext.js";
import {
  pruneDrafts,
  peekLocalDraft,
  saveLocalDraft,
  clearLocalDraft,
  sameDraft,
} from "../../lib/draftStore.js";

const Todaydate = new Date().toISOString().split("T")[0];
const blogStructure = {
  title: "",
  banner: "",
  content: [],
  tags: [],
  keywords: { hi: [], en: [] },
  seo: {},
  related: [],
  layout: "standard",
  feature: { enabled: false, until: "" },
  description: "",
  video: null,
  is_literature: false,
  isVideo: false,
  category: [],
  subCategory: [],
  state: [],
  district: [],
  location: "",
  ref_reporter: "",
  post_time: {
    date: Todaydate,
    time: "",
  },
  imageRef: "",
  sendNotification: false,
  breaking_news: false,
  author: { personal_info: {} },
  aiGeneratedTags: [],
};

// ── which parts of the story differ between the local draft and the saved version ──
const blocksOf = (c) => ((Array.isArray(c) ? c[0] : c)?.blocks || []).map((b) => b.data);
const DIFF_FIELDS = [
  ["Title", (b) => b.title],
  ["Short description", (b) => b.description],
  ["Banner image", (b) => [b.banner, b.bannerMedia]],
  ["Image caption", (b) => b.imageRef],
  ["Article body", (b) => blocksOf(b.content)],
  ["Topics", (b) => b.tags],
  ["Keywords", (b) => b.keywords],
  ["Category & place", (b) => [b.category, b.subCategory, b.state, b.district, b.location]],
  ["Story link", (b) => [b.slug, b.primaryRoute]],
  ["Credit", (b) => b.credit],
  ["Video", (b) => [b.video, b.isVideo]],
  ["Advanced settings", (b) => [b.seo, b.related, b.feature, b.layout]],
  ["Publishing options", (b) => [b.breaking_news, b.sendNotification, b.post_time]],
];
const changedParts = (draft = {}, saved = {}) =>
  DIFF_FIELDS.filter(([, get]) => JSON.stringify(get(draft) ?? "") !== JSON.stringify(get(saved) ?? ""))
    .map(([label]) => label);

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

// ── existing story: a different local draft exists, the user chooses ──
const DraftBanner = ({ draft, saved, onRestore, onDiscard }) => {
  const parts = changedParts(draft.blog, saved);
  const serverNewer = saved.contentUpdatedAt && +new Date(saved.contentUpdatedAt) > draft.savedAt;
  const draftTitle = draft.blog?.title?.trim();

  return (
    <div className="sticky top-15 z-30 mb-3 rounded-xl border border-warning/40 bg-warning-soft p-3 shadow-card sm:p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 gap-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-warning/20 text-warning">
            <History className="size-4" />
          </span>
          <div className="min-w-0 space-y-1.5">
            <p className="text-sm font-semibold text-fg">
              You have unsaved changes on this device
            </p>
            <p className="text-xs text-fg-muted">
              Saved {timeAgo(draft.savedAt)} ({new Date(draft.savedAt).toLocaleString()}). Showing the
              version saved on the server.
            </p>

            {draftTitle && (
              <p className="hindi-font line-clamp-1 text-xs text-fg-muted">
                Your title: <b className="text-fg">{draftTitle}</b>
              </p>
            )}

            {parts.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-xs text-fg-muted">Changed:</span>
                {parts.map((p) => (
                  <span key={p} className="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-fg">
                    {p}
                  </span>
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
          <Button leftIcon={RotateCcw} onClick={onRestore}>Restore My Changes</Button>
          <Button variant="outline" leftIcon={Trash2} onClick={onDiscard}>Discard Local Changes</Button>
        </div>
      </div>
    </div>
  );
};

// ── new story: the draft was restored automatically ──
const RestoredBar = ({ at, onFresh, onClose }) => (
  <div className="sticky top-15 z-30 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2 px-3 py-2 shadow-card">
    <p className="flex items-center gap-2 text-sm text-fg">
      <History className="size-4 text-fg-subtle" />
      Your unsaved draft from <b>{timeAgo(at)}</b> was restored.
    </p>
    <div className="flex gap-2">
      <Button size="sm" variant="outline" leftIcon={Trash2} onClick={onFresh}>Start fresh</Button>
      <Button size="sm" variant="ghost" onClick={onClose}>Dismiss</Button>
    </div>
  </div>
);


// locks everything inside while `locked` is true (mouse + keyboard + screen readers)
const LockedArea = ({ locked, children }) => {
  const ref = useRef(null);

  useEffect(() => {
    if (ref.current) ref.current.inert = locked;   // `inert` blocks focus and typing too
  }, [locked]);

  return (
    <div className="relative" ref={ref} aria-hidden={locked || undefined}>
      <div className={locked ? "pointer-events-none select-none opacity-60" : undefined}>
        {children}
      </div>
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
const CreateNews = () => {
  const { news_id } = useParams();
  const [blog, setBlogRaw] = useState(blogStructure);
  const [editorState, setEditorState] = useState("editor");
  const [textEditor, setTextEditor] = useState({ isReady: false });
  const [hasChanges, setHasChanges] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [pendingDraft, setPendingDraft] = useState(null);   // existing story: waiting for a choice
  const [draftChecked, setDraftChecked] = useState(false);  // the local-draft check has finished
  const [restoredAt, setRestoredAt] = useState(null);       // new story: time of the auto-restored draft
  const [editorKey, setEditorKey] = useState(0);            // changing it rebuilds the editor from the current data
  const { can } = usePermission();

  const dirtyRef = useRef(false); // true only after the USER changed something
  const blogRef = useRef(blog);
  blogRef.current = blog;

  // every edit made in BlogEditor / PublishForm goes through this setter
  const setBlog = useCallback((next) => {
    dirtyRef.current = true;
    setBlogRaw(next);
  }, []);

  // ── load the story from the server (loading is NOT an edit, so it uses setBlogRaw) ──
  useEffect(() => {
    if (!news_id) {
      setLoading(false);
      return;
    }

    const query = new URLSearchParams(window.location.search);
    const type = query.get("type");

    // a scheduled story is an ordinary News (status SCHEDULED): every news is read from the same place
    const fetchUrl = type === "guest-news" ? "/get-guest-news" : "/get-single-news";
    httpClient
      .get(fetchUrl + `?news_id=${news_id}`)
      .then(({ data }) => {
        const next = data?.news ? normalizeBlog(data.news) : null;
        if (!next) throw new Error("This story could not be found.");
        setBlogRaw(next);
      })
      .catch((err) =>
        setLoadError(err?.response?.data?.error || err.message || "Could not load this story.")
      )
      .finally(() => setLoading(false));
  }, [news_id]);

  // ── after the server copy is loaded: is there a different local draft? ──
  useEffect(() => {
    if (loading || loadError) return;
    pruneDrafts();
    const d = peekLocalDraft(news_id);

    if (d && !sameDraft(d.blog, blogRef.current)) {
      if (!news_id) {
        // new story: there is no saved version to compare with, so just bring the draft back
        setBlogRaw(normalizeBlog(d.blog) || d.blog);
        dirtyRef.current = true;
        setRestoredAt(d.savedAt);
      } else {
        setPendingDraft(d); // existing story: let the user choose
      }
    } else if (d) {
      clearLocalDraft(news_id);
    }
    setDraftChecked(true);
  }, [loading, loadError, news_id]);

  // ── save locally 0.8s after the last change (paused while the banner waits for a choice) ──
  useEffect(() => {
    if (loading || !draftChecked || pendingDraft || !dirtyRef.current) return undefined;
    const id = setTimeout(() => saveLocalDraft(news_id, blog), 800);
    return () => clearTimeout(id);
  }, [blog, loading, draftChecked, pendingDraft, news_id]);

  // ── flush if the tab is closed / reloaded inside that 0.8s ──
  useEffect(() => {
    const flush = () => {
      if (dirtyRef.current && draftChecked && !pendingDraft && !loading) {
        saveLocalDraft(news_id, blogRef.current);
      }
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [news_id, draftChecked, pendingDraft, loading]);

  // existing story: use the local draft
  const restoreDraft = () => {
    const restored = normalizeBlog(pendingDraft.blog) || pendingDraft.blog;
    // stop the old editor instance, then rebuild everything from the restored data
    try { textEditor?.destroy?.(); } catch { /* already gone */ }
    setTextEditor({ isReady: false });
    // keep the fields the server owns, so the status / locked link are never taken from an old copy
    setBlogRaw({
      ...restored,
      status: blog.status,
      urlLocked: blog.urlLocked,
      publishAt: blog.publishAt,
      contentUpdatedAt: blog.contentUpdatedAt,
      updatedAt: blog.updatedAt,
    });
    dirtyRef.current = true;
    setEditorKey((k) => k + 1);
    setPendingDraft(null);
  };

  // existing story: keep the server version and delete the local draft
  const discardDraft = () => {
    clearLocalDraft(news_id);
    dirtyRef.current = false;
    setPendingDraft(null);
  };

  // new story: throw the restored draft away and start with an empty form
  const startFresh = () => {
    clearLocalDraft(news_id);
    try { textEditor?.destroy?.(); } catch { /* already gone */ }
    setTextEditor({ isReady: false });
    setBlogRaw(blogStructure);
    dirtyRef.current = false;
    setRestoredAt(null);
    setEditorKey((k) => k + 1);
  };

  if (loadError) {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-10">
        <Alert tone="danger">{loadError}</Alert>
        <Button as={Link} to="/dashboard/news" variant="outline">Back to news</Button>
      </div>
    );
  }

  // archived news is edit-only and has its own permission (the server checks it again on save)
  if (!loading && blog?.status === "ARCHIVED" && !can("news.edit_archived")) {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-10">
        <Alert tone="warning">This story is archived. You need the permission “Edit archived news” to change it.</Alert>
        <Button as={Link} to="/dashboard/archived-news" variant="outline">Back to archived news</Button>
      </div>
    );
  }

  return (
    <EditorContext.Provider
      value={{
        blog,
        setBlog,
        editorState,
        setEditorState,
        textEditor,
        hasChanges,
        setHasChanges,
        setTextEditor,
      }}
    >
      {restoredAt && !loading && (
        <RestoredBar at={restoredAt} onFresh={startFresh} onClose={() => setRestoredAt(null)} />
      )}

      {pendingDraft && !loading && (
        <DraftBanner
          draft={pendingDraft}
          saved={blog}
          onRestore={restoreDraft}
          onDiscard={discardDraft}
        />
      )}

      {loading || !draftChecked ? (
        <Loader />
      ) : (
        <LockedArea locked={Boolean(pendingDraft)}>
          {editorState === "editor" ? (
            <BlogEditor key={editorKey} />
          ) : (
            <ErrorBoundary
              key={editorState}
              onBack={() => {
                setEditorState("editor");
                setTextEditor((p) => ({ ...p, isReady: false }));
              }}
            >
              <PublishForm />
            </ErrorBoundary>
          )}
        </LockedArea>
      )}
    </EditorContext.Provider>
  );
};

export default CreateNews;