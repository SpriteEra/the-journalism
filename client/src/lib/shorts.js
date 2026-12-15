export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.yourdomain.com";

export const getYouTubeId = (url = "") => {
    const m = url.match(
        /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/
    );
    return m ? m[1] : null;
};

export const absUrl = (path = "") =>
    path.startsWith("http") ? path : `${SITE_URL}${path.startsWith("/") ? "" : "/"}${path}`;

export const posterOf = (s) => {
    const yt = getYouTubeId(s.videoUrl);
    return s.image || (yt ? `https://img.youtube.com/vi/${yt}/hqdefault.jpg` : "/banner.png");
};