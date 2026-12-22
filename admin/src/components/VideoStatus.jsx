import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import httpClient from "../api/httpClient.js";

const mb = (bytes) => (bytes / 1024 / 1024).toFixed(1);

export default function VideoStatus({ url, onCompressed }) {
  const [info, setInfo] = useState(null);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await httpClient.get("news-video/status", { params: { url } });
      setInfo(data);
      if (data.status === "done" && data.url !== url) onCompressed?.(data.url);
    } catch {
      // keep the last known status; the next poll tries again
    }
  }, [url, onCompressed]);

  useEffect(() => {
    setInfo(null);
    load();
  }, [load]);

  const working = info?.status === "queued" || info?.status === "running";

  useEffect(() => {
    if (!working) return;
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [working, load]);

  const compress = async () => {
    setStarting(true);
    try {
      const { data } = await httpClient.post("news-video/compress", { url });
      setInfo(data);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not start compression");
    } finally {
      setStarting(false);
    }
  };

  if (!info) return null;

  const text = {
    none: "Not compressed",
    queued: "Waiting to be compressed",
    running: `Compressing ${info.progress}%`,
    done: info.compressedSize
      ? `Compressed: ${mb(info.originalSize)} MB → ${mb(info.compressedSize)} MB`
      : "Compressed",
    failed: "Compression failed (original video is kept)",
  }[info.status];

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
      <span className={info.status === "done" ? "text-success" : "text-fg-muted"}>{text}</span>
      {(info.status === "none" || info.status === "failed") && (
        <button type="button" onClick={compress} disabled={starting} className="text-primary font-medium">
          {info.status === "failed" ? "Retry" : "Compress"}
        </button>
      )}
    </div>
  );
}
