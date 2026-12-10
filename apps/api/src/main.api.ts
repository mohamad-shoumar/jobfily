import { createApi } from './bootstrap.js';
import { APP_CONFIG } from './config/config.module.js';
import type { AppConfig } from './config/config.js';

const app = await createApi(process.env);
// The port and address from the config the api was built with: the environment is read and checked once.
const { port, listenHost } = app.get<symbol, AppConfig>(APP_CONFIG);
await (listenHost === undefined ? app.listen(port) : app.listen(port, listenHost));
