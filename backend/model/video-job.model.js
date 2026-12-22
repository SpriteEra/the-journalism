import mongoose, { Schema } from 'mongoose';

const videoJobSchema = new Schema({
    videoId: { type: Schema.Types.ObjectId, ref: 'ShortVideo' },   // empty for news videos
    kind: { type: String, enum: ['short', 'news'], default: 'short' },
    owner: { type: Schema.Types.ObjectId, ref: 'User' },
    progress: { type: Number, default: 0 },          // compression percent
    url: { type: String, default: '' },              // news videos: compressed url
    rawUrl: { type: String, default: '' },           // news videos: original, playable until swapped
    cleaned: { type: Boolean, default: false },
    originalSize: { type: Number, default: 0 },      // bytes
    compressedSize: { type: Number, default: 0 },
    inputPath: { type: String, required: true },
    key: { type: String },                          // short videos: final R2 object key
    publishOnDone: { type: Boolean, default: false },
    status: { type: String, enum: ['queued', 'running', 'done', 'failed'], default: 'queued' },
    attempts: { type: Number, default: 0 },
    lockedAt: { type: Date },
    error: { type: String, default: '' },
}, { timestamps: true });

videoJobSchema.index({ status: 1, createdAt: 1 });

export default mongoose.model('VideoJob', videoJobSchema);
