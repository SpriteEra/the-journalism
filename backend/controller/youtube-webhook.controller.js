import { isOwnTopic, isValidSignature, processPush } from '../service/youtubeWebhook.service.js';

/** Echo the challenge only for our own channels. */
export const verifySubscription = async (request, reply) => {
    const topic = request.query['hub.topic'];
    const challenge = request.query['hub.challenge'];
    if (!challenge || !isOwnTopic(topic)) return reply.code(404).send();
    return reply.code(200).type('text/plain').send(String(challenge));
};

export const receiveNotification = async (request, reply) => {
    if (!isValidSignature(request.body, request.headers['x-hub-signature'])) {
        request.log.warn('YT push: bad signature, ignored');
    } else {
        // not awaited: the hub gets its answer while we keep processing
        processPush(request.body.toString('utf8')).catch((err) => request.log.error({ err }, 'YT push error'));
    }
    return reply.code(200).send('OK');
};