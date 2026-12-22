"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Play, Pause, Volume2, VolumeX, X } from "lucide-react";

const time = (s = 0) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Play/pause, seek and mute only. Turns into a mini player when scrolled past. */
export default function VideoPlayer({ src, poster, title = "वीडियो" }) {
    const boxRef = useRef(null);
    const videoRef = useRef(null);
    const playerRef = useRef(null);
    const fromRect = useRef(null);       // where the player was before it moved
    const animation = useRef(null);
    const wantsFloat = useRef(false);    // latest scroll position says "mini"
    const isFloating = useRef(false);
    const started = useRef(false);
    const dismissed = useRef(false);

    const [playing, setPlaying] = useState(false);
    const [muted, setMuted] = useState(false);
    const [current, setCurrent] = useState(0);
    const [duration, setDuration] = useState(0);
    const [floating, setFloating] = useState(false);

    // remember the old position, then switch between the article and the corner
    const dock = (next) => {
        if (isFloating.current === next) return;
        isFloating.current = next;
        fromRect.current = playerRef.current.getBoundingClientRect();
        setFloating(next);
    };

    // animate from the old position to the new one (shrink to corner / expand back)
    useLayoutEffect(() => {
        const el = playerRef.current;
        const from = fromRect.current;
        fromRect.current = null;
        if (!from) return;
        animation.current?.cancel();
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

        const to = el.getBoundingClientRect();
        el.style.zIndex = "50";             // stay above the article while expanding back
        animation.current = el.animate(
            [
                {
                    transformOrigin: "top left",
                    transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
                },
                { transformOrigin: "top left", transform: "none" },
            ],
            { duration: 480, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
        animation.current.onfinish = () => { el.style.zIndex = ""; };
    }, [floating]);

    useEffect(() => {
        const v = videoRef.current;
        // metadata may load before React attaches its handlers (server rendering)
        if (v.readyState >= 1) setDuration(v.duration);

        const observer = new IntersectionObserver(
            ([entry]) => {
                const scrolledPast = entry.intersectionRatio < 0.4 && entry.boundingClientRect.top < 0;
                wantsFloat.current = scrolledPast;
                if (!scrolledPast) return dock(false);
                if (dismissed.current) return;

                if (!v.paused) return dock(true);              // carry on from the same moment

                if (!started.current) {                        // never played: start muted from 0
                    v.muted = true;
                    v.currentTime = 0;
                    v.play().then(() => wantsFloat.current && dock(true)).catch(() => { });
                }
                // paused by the reader: leave it paused
            },
            { threshold: [0, 0.4] }
        );
        observer.observe(boxRef.current);
        return () => observer.disconnect();
    }, [src]);

    const toggle = () => {
        const v = videoRef.current;
        if (v.paused) v.play().catch(() => { });
        else v.pause();
    };

    const toggleMute = () => {
        videoRef.current.muted = !videoRef.current.muted;
    };

    const seek = (e) => {
        const t = Number(e.target.value);
        videoRef.current.currentTime = t;
        setCurrent(t);
    };

    const close = () => {
        dismissed.current = true;
        videoRef.current.pause();
        const fade = playerRef.current.animate(
            [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(16px) scale(0.9)" }],
            { duration: 200, easing: "ease-in" }
        );
        fade.onfinish = () => {           // go back silently, without flying up the page
            isFloating.current = false;
            setFloating(false);
        };
    };

    const progress = duration ? (current / duration) * 100 : 0;

    return (
        <div ref={boxRef} className="absolute inset-0">
            <div
                ref={playerRef}
                className={
                    floating
                        ? "group fixed bottom-4 right-4 z-50 aspect-video w-[min(22rem,70vw)] overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-white/20"
                        : "group absolute inset-0 overflow-hidden bg-black"
                }
            >
                <video
                    ref={videoRef}
                    src={src}
                    poster={poster}
                    playsInline
                    preload="metadata"
                    disablePictureInPicture
                    onContextMenu={(e) => e.preventDefault()}
                    onPlay={() => { started.current = true; setPlaying(true); }}
                    onPause={() => setPlaying(false)}
                    onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
                    onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
                    onDurationChange={(e) => setDuration(e.currentTarget.duration)}
                    className="size-full object-contain"
                />

                {/* click anywhere on the picture to play or pause */}
                <button
                    type="button"
                    onClick={toggle}
                    aria-label={playing ? `${title}: रोकें` : `${title}: चलाएं`}
                    className="absolute inset-0 flex items-center justify-center"
                >
                    {!playing && (
                        <span className="flex size-14 items-center justify-center rounded-full bg-black/55 ring-1 ring-white/70 backdrop-blur-sm transition-transform group-hover:scale-110 lg:size-20">
                            <Play className="ml-1 size-6 fill-white text-white lg:size-9" />
                        </span>
                    )}
                </button>

                <div
                    className={`absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2 pt-8 text-white transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${playing ? "opacity-0" : "opacity-100"}`}
                >
                    <button type="button" onClick={toggle} aria-label={playing ? "रोकें" : "चलाएं"} className="p-1">
                        {playing ? <Pause className="size-5 fill-white" /> : <Play className="size-5 fill-white" />}
                    </button>

                    <input
                        type="range"
                        min={0}
                        max={duration || 0}
                        step="0.1"
                        value={current}
                        onChange={seek}
                        aria-label="वीडियो आगे-पीछे करें"
                        aria-valuetext={`${time(current)} / ${time(duration)}`}
                        style={{ background: `linear-gradient(to right, #dc2626 ${progress}%, rgba(255,255,255,.35) ${progress}%)` }}
                        className="h-1 min-w-0 flex-1 cursor-pointer appearance-none rounded-full [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
                    />

                    {!floating && (
                        <span className="text-xs tabular-nums">{time(current)} / {time(duration)}</span>
                    )}

                    <button type="button" onClick={toggleMute} aria-label={muted ? "आवाज़ चालू करें" : "आवाज़ बंद करें"} className="p-1">
                        {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
                    </button>
                </div>

                {floating && (
                    <button type="button" onClick={close} aria-label="मिनी प्लेयर बंद करें" className="absolute right-2 top-2 rounded-full bg-black/70 p-1 text-white">
                        <X className="size-4" />
                    </button>
                )}
            </div>
        </div>
    );
}