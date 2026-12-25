"use client";

import { useEffect, useRef, useState } from "react";

export const getYouTubeId = (url = "") => {
    const m = (url || "").match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
    return m ? m[1] : null;
};

let ytApiPromise;
const loadYT = () => {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (!ytApiPromise) {
        ytApiPromise = new Promise((resolve) => {
            const prevReady = window.onYouTubeIframeAPIReady;
            window.onYouTubeIframeAPIReady = () => { prevReady?.(); resolve(window.YT); };
            const s = document.createElement("script");
            s.src = "https://www.youtube.com/iframe_api";
            document.head.appendChild(s);
        });
    }
    return ytApiPromise;
};

/** One short. The upcoming one is mounted too (active = false), so it loads before the user reaches it. */
export default function ShortSlide({ item, active, muted, paused, onSoundBlocked }) {
    const ytId = item.youtubeId || getYouTubeId(item.videoUrl);
    const [ready, setReady] = useState(false);
    const hostRef = useRef(null);
    const playerRef = useRef(null);
    const videoRef = useRef(null);
    const state = useRef({});
    state.current = { active, muted, paused };

    // make the player match the latest active / muted / paused values
    const sync = () => {
        const { active, muted, paused } = state.current;
        const play = active && !paused;

        if (ytId) {
            const p = playerRef.current;
            if (!p) return;
            if (!play) return p.pauseVideo();
            if (muted) p.mute();
            else p.unMute();
            p.playVideo();
        } else {
            const v = videoRef.current;
            if (!v) return;
            if (!play) return v.pause();
            v.muted = muted;
            v.play().catch((err) => {
                if (err.name !== "NotAllowedError" || v.muted) return;
                v.muted = true; // the browser blocked sound
                onSoundBlocked();
                v.play().catch(() => { });
            });
        }
    };

    // YouTube player: created once per short, also for the upcoming one
    useEffect(() => {
        if (!ytId) return undefined;
        let cancelled = false;
        let player;
        loadYT().then((YT) => {
            if (cancelled || !hostRef.current) return;
            const el = document.createElement("div");
            hostRef.current.appendChild(el);
            player = new YT.Player(el, {
                host: "https://www.youtube-nocookie.com",
                videoId: ytId,
                playerVars: { autoplay: 1, mute: 1, controls: 0, loop: 1, playlist: ytId, playsinline: 1, rel: 0 },
                events: {
                    onReady: (e) => { playerRef.current = e.target; sync(); },
                    onStateChange: (e) => {
                        if (e.data !== 1) return; // 1 = playing
                        if (state.current.active) setTimeout(() => state.current.active && setReady(true), 400); // hide YouTube's start flash
                        else { e.target.pauseVideo(); e.target.seekTo(0, true); } // loaded, now wait
                    },
                },
            });
        });
        return () => {
            cancelled = true;
            playerRef.current = null;
            try { player?.destroy(); } catch { /* already removed */ }
        };
    }, [ytId]);

    // HLS videos (.m3u8)
    useEffect(() => {
        const v = videoRef.current;
        if (!v || ytId || item.videoUrl || !item.hlsUrl) return undefined;
        if (v.canPlayType("application/vnd.apple.mpegurl")) { v.src = item.hlsUrl; sync(); return undefined; }
        let hls;
        let cancelled = false;
        import("hls.js").then(({ default: Hls }) => {
            if (cancelled || !Hls.isSupported()) return;
            hls = new Hls();
            hls.loadSource(item.hlsUrl);
            hls.attachMedia(v);
            hls.on(Hls.Events.MANIFEST_PARSED, sync);
        });
        return () => { cancelled = true; hls?.destroy(); };
    }, [ytId, item.videoUrl, item.hlsUrl]);

    useEffect(() => {
        if (!active) {
            setReady(false);
            if (videoRef.current) videoRef.current.currentTime = 0;
            playerRef.current?.mute();       // silence first, so seeking back makes no sound
            playerRef.current?.pauseVideo();
            playerRef.current?.seekTo(0, true);
        }
        sync();
    }, [active, muted, paused]);

    return (
        <div className={`pointer-events-none absolute inset-0 ${active ? "opacity-100" : "opacity-0"}`}>
            {ytId ? (
                <div ref={hostRef} className="absolute inset-0 [&_iframe]:absolute [&_iframe]:inset-0 [&_iframe]:size-full" />
            ) : (
                <video
                    ref={videoRef}
                    src={item.videoUrl || undefined}
                    preload="auto"
                    loop
                    muted
                    playsInline
                    onPlaying={() => setReady(true)}
                    className="absolute inset-0 size-full object-cover"
                />
            )}
            {/* poster stays until the video is playing */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={item.image}
                alt={item.title}
                className={`absolute inset-0 size-full object-cover transition-opacity duration-200 ${ready ? "opacity-0" : "opacity-100"}`}
            />
        </div>
    );
}