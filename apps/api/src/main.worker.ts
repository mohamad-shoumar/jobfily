import { createWorker } from './bootstrap-worker.js';

await createWorker(process.env);
