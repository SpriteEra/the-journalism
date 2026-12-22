import { useEffect, useRef, useState } from "react";
import httpClient from "../api/httpClient.js";

// job: null, or { stage: "uploading" | "saving", percent }
export default function useNewsVideoUpload() {
  const [job, setJob] = useState(null);
  const controller = useRef(null);

  const cancel = () => {
    controller.current?.abort();
    setJob(null);
  };

  useEffect(() => () => controller.current?.abort(), []);

  // resolves with the video url, or null if cancelled
  const upload = async (file) => {
    controller.current?.abort();
    const current = (controller.current = new AbortController());
    const { signal } = current;
    try {
      const formData = new FormData();
      formData.append("video", file);
      setJob({ stage: "uploading", percent: 0 });

      const { data } = await httpClient.post("news-video", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 0,
        signal,
        onUploadProgress: (e) => {
          if (!e.total || signal.aborted) return;
          const percent = Math.round((e.loaded * 100) / e.total);
          setJob({ stage: percent < 100 ? "uploading" : "saving", percent });
        },
      });
      return data.url;
    } catch (err) {
      if (signal.aborted) return null;
      throw err;
    } finally {
      if (controller.current === current) setJob(null);
    }
  };

  return { job, upload, cancel };
}
