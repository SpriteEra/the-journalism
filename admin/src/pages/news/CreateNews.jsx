import React, { createContext, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import BlogEditor from "../../components/BlogEditor.jsx";
import Loader from "../../components/Loader.jsx";
import PublishForm from "../../components/PublishForm.jsx";
import httpClient from "../../api/httpClient.js";
import { normalizeBlog } from "../../components/taxonomy/TaxonomyFields.jsx";
import usePermission from "../../hooks/usePermission.js";
import { Alert, Button } from "../../components/ui";
import { Link } from "react-router-dom";
import ErrorBoundary from "../../components/ErrorBoundary.jsx";
import { EditorContext } from "../../context/EditorContext.js";
import { pruneDrafts } from "../../lib/draftStore.js";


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

// export const EditorContext = createContext({});
const CreateNews = () => {
  let { news_id } = useParams();
  const [blog, setBlog] = useState(blogStructure);
  const [editorState, setEditorState] = useState("editor");
  const [textEditor, setTextEditor] = useState({ isReady: false });
  const [hasChanges, setHasChanges] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const { can } = usePermission();

  useEffect(() => {
    if (!news_id) {
      return setLoading(false);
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
        setBlog(next);
      })
      .catch((err) => setLoadError(err?.response?.data?.error || err.message || "Could not load this story."))
      .finally(() => setLoading(false));
  }, [news_id]);

  useEffect(() => { pruneDrafts(); }, []);

  // archived news is edit-only and has its own permission (the server checks it again on save)
  if (loadError) {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-10">
        <Alert tone="danger">{loadError}</Alert>
        <Button as={Link} to="/dashboard/news" variant="outline">Back to news</Button>
      </div>
    );
  }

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
      {loading ? (
        <Loader />
      ) : editorState === "editor" ? (
        <BlogEditor />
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
    </EditorContext.Provider>
  );
};

export default CreateNews;
