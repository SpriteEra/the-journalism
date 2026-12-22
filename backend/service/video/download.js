import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import axios from 'axios';
import { owns } from '../storage/r2.driver.js';

const origin = (url) => { try { return new URL(url).origin; } catch { return ''; } };

/** Only our own storage is ever downloaded (R2, IMG_URL, OLD_IMG_URLS). */
export const isOurVideo = (url) => {
    if (owns(url)) return true;
    const ours = [process.env.IMG_URL, ...(process.env.OLD_IMG_URLS || '').split(',')].map((u) => origin(u?.trim())).filter(Boolean);
    return ours.includes(origin(url));
};

export const downloadVideo = async (url, dest) => {
    if (!isOurVideo(url)) throw new Error('Video is not from our storage');
    const { data } = await axios.get(url, { responseType: 'stream', maxRedirects: 0, timeout: 60_000 });
    try {
        await pipeline(data, fs.createWriteStream(`${dest}.part`));
        await fs.promises.rename(`${dest}.part`, dest);
    } finally {
        await fs.promises.rm(`${dest}.part`, { force: true });
    }
};
