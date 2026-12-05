// "use client";
import { useEffect, useRef, useState } from "react";

// Tweet and Instagram iframes tell their parent page how tall they are (postMessage).
//   tweet:     { "twttr.embed": { method: "twttr.private.resize", params: [{ height }] } }
//   instagram: { type: "MEASURE", details: { height } }
const parseJson = (data) => {
  try { return typeof data === "string" ? JSON.parse(data) : data; } catch { return null; }
};
const clamp = (h) => (h > 0 ? Math.min(Math.ceil(h), 3000) : null);

export const tweetHeight = (data) => {
  const e = parseJson(data)?.["twttr.embed"];
  return e?.method === "twttr.private.resize" ? clamp(Number(e.params?.[0]?.height)) : null;
};
export const instagramHeight = (data) => {
  const d = parseJson(data);
  return d?.type === "MEASURE" ? clamp(Number(d.details?.height)) : null;
};

// keeps the iframe at `initial` until its page reports the real height; only listens to its own iframe
function useFrameHeight(origin, read, initial) {
  const ref = useRef(null);
  const [height, setHeight] = useState(initial);
  useEffect(() => {
    const onMessage = (e) => {
      if (e.origin !== origin || e.source !== ref.current?.contentWindow) return;
      const h = read(e.data);
      if (h) setHeight(h);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [origin, read]);
  return [ref, height];
}

export function TweetFrame({ id }) {
  const [ref, height] = useFrameHeight("https://platform.twitter.com", tweetHeight, 300);
  return (
    <div className="mx-auto my-6 w-full max-w-[550px]">
      <iframe
        ref={ref}
        src={`https://platform.twitter.com/embed/Tweet.html?id=${id}`}
        title="Tweet"
        loading="lazy"
        scrolling="no"
        referrerPolicy="strict-origin-when-cross-origin"
        style={{ height }}
        className="w-full rounded border-0 bg-white"
      />
    </div>
  );
}

export function InstagramFrame({ src, caption }) {
  const [ref, height] = useFrameHeight("https://www.instagram.com", instagramHeight, 700);
  return (
    <div className="my-6 flex w-full flex-col items-center">
      <iframe
        ref={ref}
        src={src}
        title={caption || "Instagram post"}
        loading="lazy"
        scrolling="no"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        style={{ height }}
        className="w-full max-w-[540px] rounded border border-gray-200 bg-white"
      />
      {caption && <p className="mt-2 text-center text-sm text-black/60">{caption}</p>}
    </div>
  );
}