/**
 * The OLD image server (IMG_URL). Same code as before, only moved here.
 * When you retire img: delete this file and its uses in utils/uploadImage.js.
 */
import fs from 'fs';
import axios from 'axios';
import FormData from 'form-data';

export const uploadImage = async (buffer, originalName, subfolder = 'group-profile') => {
    try {
        const form = new FormData();
        form.append('image', buffer, {
            filename: originalName,
            contentType: 'image/png', // or dynamic type if you know it
        });
        form.append('subfolder', subfolder);

        const response = await axios.post(`${process.env.IMG_URL}/upload`, form, {
            headers: form.getHeaders()
        });

        return response.data; // Expected: image URL
    } catch (err) {
        console.error('Image upload failed:', err.message);
        throw new Error('Image Upload fail..')
    }
};
export const deleteImage = async (imageUrl) => {
    try {
        const response = await axios.delete(process.env.IMG_URL + '/deleteImage', {
            params: { url: imageUrl }
        });
        return response.data; // { message: 'Image deleted successfully.' }
    } catch (error) {
        console.error('Failed to delete image:', error.message);
        return 1
    }
};




export const uploadVideo = async (buffer, originalName, mimeType = 'video/mp4') => {
    try {
        const form = new FormData();
        form.append('file', buffer, {
            filename: originalName,
            contentType: mimeType
        });

        // Get the form headers including the boundary
        const formHeaders = form.getHeaders();

        const response = await axios.post(
            `${process.env.IMG_URL}/upload-video`,
            form,
            {
                headers: {
                    ...formHeaders, // This includes 'Content-Type': 'multipart/form-data; boundary=...'
                    'Content-Length': form.getLengthSync() // More accurate than buffer.length for multipart
                },
                maxContentLength: Infinity,
                maxBodyLength: Infinity,
                timeout: 600000 // 10 minutes timeout
            }
        );

        return response.data;
    } catch (err) {
        console.error('Video upload failed:', err);
        if (err.response) {
            console.error('Server response:', err.response.data);
        }
        return {
            success: false,
            message: err.message,
            downloadUrl: ""
        };
    }
};

/**
 * Stream a video from disk (the upload plugin's tempFiles mode) to the media server,
 * so big files never sit fully in RAM.
 */
export const uploadVideoFromPath = async (filePath, originalName, mimeType = 'video/mp4') => {
    try {
        const form = new FormData();
        form.append('file', fs.createReadStream(filePath), { filename: originalName, contentType: mimeType });
        const length = await new Promise((resolve, reject) => form.getLength((e, l) => (e ? reject(e) : resolve(l))));
        const response = await axios.post(`${process.env.IMG_URL}/api/v1/upload-stream`, form, {
            headers: { ...form.getHeaders(), 'Content-Length': length },
            maxContentLength: Infinity, maxBodyLength: Infinity, timeout: 15 * 60 * 1000,
        });
        return response.data;
    } catch (err) {
        console.error('Video stream upload failed:', err.message);
        return { success: false, message: err.message, downloadUrl: '' };
    }
};
