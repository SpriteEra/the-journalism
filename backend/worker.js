// Optional separate process:  node worker.js   (same machine as the API, because it reads VIDEO_QUEUE_DIR)
import 'dotenv/config';
import mongoose from 'mongoose';
import { startVideoWorker } from './service/video/worker.js';

await mongoose.connect(process.env.MONGO_URL);
startVideoWorker();
console.log(`Video worker ${process.pid} started`);
