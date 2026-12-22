import path from 'path';
import fs from 'fs';
import os from 'os';
import { useR2 } from '../service/storage/index.js';
import * as img from '../service/storage/img.driver.js';
import * as r2 from '../service/storage/r2.driver.js';

// Same exports and return values as before, so no controller has to change for images.

const uploadsDir = path.join(path.resolve(), 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

/**
 * GET /<prefix>/*  -> uploads/<subfolder>/<name>.webp (falls back to the default banner).
 * Needs the static plugin registered with { root: <project>/uploads, serve: false } (see app.js).
 */
export const findImage = async (req, reply) => {
    const fullPath = String(req.params['*'] || '');                       // subfolder + image name
    const imageName = fullPath.split('/').pop();
    const subfolder = fullPath.split('/').slice(0, -1).join('/');
    const relative = path.posix.join(subfolder, `${imageName}.webp`);
    const safe = path.resolve(uploadsDir, relative).startsWith(uploadsDir + path.sep);    // no ../ escapes
    if (safe && fs.existsSync(path.join(uploadsDir, relative))) return reply.sendFile(relative);
    return reply.sendFile('vajra-banner.png');
};

export const uploadImage = async (buffer, originalName, subfolder = 'group-profile') => {
    if (!useR2()) return img.uploadImage(buffer, originalName, subfolder);
    try {
        return await r2.uploadImage(buffer, originalName, subfolder);
    } catch (err) {
        console.error('Image upload failed:', err.message);
        throw new Error('Image Upload fail..');
    }
};

/** Routed by the url itself, so files saved before the switch can still be deleted. */
export const deleteImage = async (url) => {
    try {
        if (r2.owns(url)) return await r2.deleteByUrl(url);
        if (process.env.IMG_URL) return await img.deleteImage(url);
    } catch (err) {
        console.error('Failed to delete file:', err.message);
    }
    return 1;
};
export const deleteVideo = deleteImage;

const storeVideo = async (body, originalName, mimeType) => {
    const key = r2.newKey('videos', path.extname(originalName).toLowerCase() || '.mp4');
    const saved = await r2.putFile(key, body, mimeType);
    return { success: true, ...saved, provider: 'cloudflare-r2' };
};

export const uploadVideoFromPath = async (filePath, originalName, mimeType = 'video/mp4') => {
    if (!useR2()) return img.uploadVideoFromPath(filePath, originalName, mimeType);
    try { return await storeVideo(filePath, originalName, mimeType); }
    catch (err) {
        console.error('Video upload failed:', err.message);
        return { success: false, message: err.message, downloadUrl: '' };
    }
};

export const uploadVideo = async (buffer, originalName, mimeType = 'video/mp4') => {
    if (!useR2()) return img.uploadVideo(buffer, originalName, mimeType);
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'video-'));
    const file = path.join(dir, `video${path.extname(originalName) || '.mp4'}`);
    try {
        await fs.promises.writeFile(file, buffer);
        return await uploadVideoFromPath(file, originalName, mimeType);
    } finally {
        await fs.promises.rm(dir, { recursive: true, force: true });
    }
};
