import { createApi } from './bootstrap.js';
import { APP_CONFIG } from './config/config.module.js';
import type { AppConfig } from './config/config.js';

const app = await createApi(process.env);
// The port from the config the api was built with: the environment is read and checked once.
await app.listen(app.get<symbol, AppConfig>(APP_CONFIG).port);
