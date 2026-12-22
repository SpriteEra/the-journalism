import os from 'node:os';
import ffmpeg from 'fluent-ffmpeg';

const threads = () => Number(process.env.FFMPEG_THREADS) || 1;

/** H.264 mp4, short side at most 720px (never upscaled), limited threads, low CPU priority. */
export const compressVideo = (input, output, onProgress) => new Promise((resolve, reject) => {
    const command = ffmpeg(input)
        .inputOptions([`-threads ${threads()}`])
        .videoCodec('libx264')
        .audioCodec('aac')
        .outputOptions([
            `-threads ${threads()}`, '-filter_threads 1',
            '-preset veryfast', '-crf 24', '-maxrate 2M', '-bufsize 4M',
            '-pix_fmt yuv420p', '-movflags +faststart', '-b:a 128k', '-ac 2',
        ])
        .videoFilters("scale=w='if(gt(iw,ih),-2,trunc(min(720,iw)/2)*2)':h='if(gt(iw,ih),trunc(min(720,ih)/2)*2,-2)'")
        .format('mp4');

    // a stuck ffmpeg must not block the queue forever
    const timer = setTimeout(() => command.kill('SIGKILL'), 20 * 60 * 1000);

    command
        .on('start', () => {
            try { os.setPriority(command.ffmpegProc.pid, Number(process.env.FFMPEG_NICE ?? 10)); } catch { /* not allowed: keep normal */ }
        })
        .on('progress', ({ percent }) => { if (percent > 0) onProgress?.(Math.min(99, Math.round(percent))); })
        .on('end', () => { clearTimeout(timer); resolve(); })
        .on('error', (err) => { clearTimeout(timer); reject(err); })
        .save(output);
});
