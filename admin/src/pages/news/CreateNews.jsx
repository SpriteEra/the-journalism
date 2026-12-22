import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import BlogEditor from "../../components/BlogEditor.jsx";
import Loader from "../../components/Loader.jsx";
import PublishForm from "../../components/PublishForm.jsx";
import ErrorBoundary from "../../components/ErrorBoundary.jsx";
import DraftNotices, { LockedArea } from "../../components/draft/DraftNotices.jsx";
import useLocalDraft from "../../hooks/useLocalDraft.js";
import httpClient from "../../api/httpClient.js";
import { normalizeBlog } from "../../components/taxonomy/TaxonomyFields.jsx";
import usePermission from "../../hooks/usePermission.js";
import { Alert, Button } from "../../components/ui";
import { EditorContext } from "../../context/EditorContext.js";
import { newsDrafts } from "../../lib/draftStore.js";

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

const CreateNews = () => {
  const { news_id } = useParams();
  const [blog, setBlogRaw] = useState(blogStructure);
  const [editorState, setEditorState] = useState("editor");
  const [textEditor, setTextEditor] = useState({ isReady: false });
  const [hasChanges, setHasChanges] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [editorKey, setEditorKey] = useState(0);   // changing it rebuilds the editor from the current data
  const { can } = usePermission();

  // stop the old editor instance, then build a new one
  const rebuildEditor = () => {
    try { textEditor?.destroy?.(); } catch { /* already gone */ }
    setTextEditor({ isReady: false });
    setEditorKey((k) => k + 1);
  };

  const applyDraft = (draftBlog) => {
    const restored = normalizeBlog(draftBlog) || draftBlog;
    // keep the fields the server owns, so the status / locked link are never taken from an old copy
    setBlogRaw((prev) => news_id ? {
      ...restored,
      status: prev.status,
      urlLocked: prev.urlLocked,
      publishAt: prev.publishAt,
      contentUpdatedAt: prev.contentUpdatedAt,
      updatedAt: prev.updatedAt,
    } : restored);
    rebuildEditor();
  };

  const local = useLocalDraft({
    store: newsDrafts,
    id: news_id,
    data: blog,
    loaded: !loading && !loadError,
    onApply: applyDraft,
  });
  const { markDirty } = local;

  // every edit made in BlogEditor / PublishForm goes through this setter
  const setBlog = useCallback((next) => {
    markDirty();
    setBlogRaw(next);
  }, [markDirty]);

  // ── load the story from the server (loading is NOT an edit, so it uses setBlogRaw) ──
  useEffect(() => {
    if (!news_id) {
      setLoading(false);
      return;
    }

    const type = new URLSearchParams(window.location.search).get("type");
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
      <DraftNotices
        local={local}
        serverUpdatedAt={blog.contentUpdatedAt}
        onReset={() => { setBlogRaw(blogStructure); rebuildEditor(); }}
      />

      {loading || !local.checked ? (
        <Loader />
      ) : (
        <LockedArea locked={local.locked}>
          {editorState === "editor" ? (
            <ErrorBoundary key={editorKey} onBack={rebuildEditor}>
              <BlogEditor />
            </ErrorBoundary>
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