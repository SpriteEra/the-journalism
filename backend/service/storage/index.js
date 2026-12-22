/**
 * Which storage is used. Read at call time, so dotenv is already loaded.
 *   STORAGE_DRIVER=img  -> the old image server (IMG_URL)
 *   STORAGE_DRIVER=r2   -> Cloudflare R2 (dev bucket or production bucket, decided only by env)
 * Not set: r2 in production, img otherwise.
 */
export const storageDriver = () => process.env.STORAGE_DRIVER || (process.env.NODE_ENV === 'production' ? 'r2' : 'img');
export const useR2 = () => storageDriver() === 'r2';
