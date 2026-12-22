import { verifySubscription, receiveNotification } from '../controller/youtube-webhook.controller.js';

export const youtubeWebhookRoutes = async (fastify) => {
    fastify.removeAllContentTypeParsers();
    fastify.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: 1024 * 1024 }, (request, body, done) => done(null, body));

    fastify.get('/', verifySubscription);
    fastify.post('/', receiveNotification);
};