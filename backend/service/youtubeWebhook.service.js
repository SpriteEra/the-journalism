/**
 * Instant YouTube import (WebSub push) logic. Shorts -> ShortVideo, long videos -> YtNews.
 *
 * env: YT_CHANNEL_IDS=UCxxx,UCyyy
 *      YT_WEBHOOK_URL=https://api.yourdomain.com/webhook/youtube   (public URL of the webhook route)
 *      YT_WEBSUB_SECRET=any-long-random-string
 *      YOUTUBE_API_KEY=...   (recommended: gives duration, tags, description)
 */
import axios from 'axios';
import cron from 'node-cron';
import crypto from 'crypto';
import mongoose from 'mongoose';
import YtNews from '../model/yt-news.models.js';
import ShortVideo from '../model/short-video.model.js';
import { channelIds, parseFeed, fetchYoutubeMeta, isShort, importOnce, logSystemUpdate } from './youtube.service.js';

const HUB_URL = 'https://pubsubhubbub.appspot.com/subscribe';
const topicFor = (channelId) => `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${channelId}`;

// the hub often sends the same video twice within seconds
const inFlight = new Set();

const ingest = async (entry) => {
    const meta = await fetchYoutubeMeta(entry.id);
    if (!meta) return console.warn(`YT push: ${entry.id} not available yet`);
    if (meta.live && meta.live !== 'none') return; // live/upcoming: the polling sync picks it up after it ends

    const video = {
        ...meta,
        channelId: meta.channelId || entry.channelId,
        channelTitle: meta.channelTitle || entry.channelTitle,
        publishedAt: process.env.YOUTUBE_API_KEY ? meta.publishedAt : entry.publishedAt,
    };

    const fields = 'title thumbnail description update_stack';
    const [long, short] = await Promise.all([
        YtNews.findOne({ videoLinkId: video.id }).select(`${fields} tags source`).lean(),
        ShortVideo.findOne({ videoLinkId: video.id }).select(`${fields} keywords sourceType`).lean(),
    ]);

    // already saved: this notification is an edit on YouTube (slug stays the same)
    const found = long || short;
    if (found) {
        // manually added videos keep the team's title and description
        if ((long ? found.source : found.sourceType) !== 'youtube_auto') return;

        const Model = long ? YtNews : ShortVideo;
        const type = long ? 'YtNews' : 'ShortVideo';
        const tagField = long ? 'tags' : 'keywords';

        const incoming = { title: video.title, thumbnail: video.thumbnail };
        if (video.description) incoming.description = video.description;
        if (video.tags.length) incoming[tagField] = video.tags;

        // keep only real changes, so repeated notifications don't fill the history
        const changes = Object.fromEntries(
            Object.entries(incoming).filter(([key, value]) => JSON.stringify(found[key]) !== JSON.stringify(value)),
        );
        const changed = Object.keys(changes);
        if (!changed.length) return;

        const stackId = found.update_stack || new mongoose.Types.ObjectId();
        await Model.updateOne({ _id: found._id }, { ...changes, update_stack: stackId });
        await logSystemUpdate(found._id, type, `Updated from YouTube: ${changed.join(', ')}`, stackId);
        return console.log(`YT push: ${type} updated ${video.id}`);
    }

    const asShort = await isShort(video);
    if (await importOnce(video, asShort)) console.log(`YT push: new ${asShort ? 'SHORT' : 'VIDEO'} saved ${video.id}`);
};

export const isOwnTopic = (topic) => channelIds().some((id) => topicFor(id) === topic);

export const isValidSignature = (body, signature = '') => {
    const secret = process.env.YT_WEBSUB_SECRET;
    if (!secret) return true;
    if (!Buffer.isBuffer(body)) return false;
    const expected = Buffer.from(`sha1=${crypto.createHmac('sha1', secret).update(body).digest('hex')}`);
    const received = Buffer.from(signature);
    return expected.length === received.length && crypto.timingSafeEqual(expected, received);
};

export const processPush = async (xml) => {
    for (const entry of parseFeed(xml)) {
        if (!channelIds().includes(entry.channelId) || inFlight.has(entry.id)) continue;
        inFlight.add(entry.id);
        try {
            await ingest(entry);
        } catch (err) {
            if (err.code !== 11000) console.error(`YT push failed for ${entry.id}:`, err.message);
        } finally {
            inFlight.delete(entry.id);
        }
    }
};

const subscribeAll = async () => {
    const callback = process.env.YT_WEBHOOK_URL;
    for (const channelId of channelIds()) {
        const params = new URLSearchParams({
            'hub.mode': 'subscribe',
            'hub.topic': topicFor(channelId),
            'hub.callback': callback,
            'hub.verify': 'async',
            'hub.lease_seconds': '432000', // 5 days
        });
        if (process.env.YT_WEBSUB_SECRET) params.set('hub.secret', process.env.YT_WEBSUB_SECRET);

        try {
            await axios.post(HUB_URL, params, { timeout: 15000 });
            console.log(`YT push: subscription requested for ${channelId}`);
        } catch (err) {
            console.error(`YT push: subscribe failed for ${channelId}:`, err.message);
        }
    }
};

/** Call once, after the DB is connected and fastify.listen() has resolved. */
export const startYoutubeWebhook = () => {
    if (!process.env.YT_WEBHOOK_URL || !channelIds().length) {
        console.warn('YT push disabled: set YT_WEBHOOK_URL and YT_CHANNEL_IDS');
        return;
    }
    subscribeAll();
    cron.schedule('0 0 * * *', subscribeAll); // renew daily, before the lease ends
};