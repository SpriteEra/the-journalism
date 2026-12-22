import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';

sharp.concurrency(1);     // image work never takes more than one core per image
sharp.cache(false);

const MAX_IMAGE_WIDTH = () => Number(process.env.MAX_IMAGE_WIDTH) || 1600;

const need = (key) => {
    const value = process.env[key];
    if (!value) throw new Error(`${key} is missing in .env`);
    return value;
};

let client;
const s3 = () => (client ||= new S3Client({
    region: 'auto',
    endpoint: process.env.R2_ENDPOINT || `https://${need('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: { accessKeyId: need('R2_ACCESS_KEY_ID'), secretAccessKey: need('R2_SECRET_ACCESS_KEY') },
}));

const publicBase = () => need('R2_PUBLIC_URL').replace(/\/+$/, '');
export const publicUrl = (key) => `${publicBase()}/${key}`;
export const newKey = (folder, ext) => `${folder}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}${ext}`;

const put = (key, Body, ContentType, extra = {}) => s3().send(new PutObjectCommand({
    Bucket: need('R2_BUCKET'), Key: key, Body, ContentType,
    CacheControl: 'public, max-age=31536000, immutable', ...extra,
}));

export const putFile = async (key, filePath, contentType) => {
    const { size } = await fs.promises.stat(filePath);
    await put(key, fs.createReadStream(filePath), contentType, { ContentLength: size });
    return { url: publicUrl(key), key, size };
};

/** Same contract as before: returns the image url (a string). */
export const uploadImage = async (buffer, originalName, folder = 'group-profile') => {
    const animated = ((await sharp(buffer).metadata()).pages || 1) > 1;
    let image = sharp(buffer, { animated });
    if (!animated) image = image.rotate();                       // phone photos keep their orientation
    const data = await image.resize({ width: MAX_IMAGE_WIDTH(), withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
    const key = newKey(folder, '.webp');
    await put(key, data, 'image/webp');
    return publicUrl(key);
};

export const owns = (url) => !!process.env.R2_PUBLIC_URL && String(url).startsWith(`${publicBase()}/`);

export const deleteByUrl = async (url) => {
    const key = decodeURIComponent(String(url).slice(publicBase().length + 1).split(/[?#]/)[0]);
    await s3().send(new DeleteObjectCommand({ Bucket: need('R2_BUCKET'), Key: key }));
    return { message: 'Deleted' };
};
