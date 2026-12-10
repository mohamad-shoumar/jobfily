import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, type BrowserContext, chromium, type Worker } from '@playwright/test';
import { webUrl } from '../mail.js';

const extensionDir = fileURLToPath(new URL('../../../apps/extension', import.meta.url));

/** A browser with the Jobfily extension in it. */
export interface ExtensionBrowser {
  context: BrowserContext;
  /** The extension's service worker. It still answers after stopWorker, as the worker Chrome starts next. */
  worker: Worker;
  id: string;
  /** Opens one of the extension's own pages, such as "options.html". */
  open(page: string): ReturnType<BrowserContext['newPage']>;
  /**
   * Stops the service worker, as Chrome does after 30 idle seconds. It never does by itself here,
   * because Playwright is attached to it. What the extension kept in memory is gone.
   */
  stopWorker(): Promise<void>;
}

interface Fixtures {
  extension: ExtensionBrowser;
}
interface WorkerFixtures {
  /** The folder of the extension built for this run's web app (its port is new each run). */
  extensionBuild: string;
  /** More match patterns the extension may read without asking: where a test serves its forms. */
  extraHosts: string[];
}

export const test = base.extend<Fixtures, WorkerFixtures>({
  extraHosts: [[], { option: true, scope: 'worker' }],

  extensionBuild: [
    async ({ extraHosts }, use) => {
      const dir = mkdtempSync(join(tmpdir(), 'jobfily-extension-'));
      const built = spawnSync(process.execPath, ['build.ts'], {
        cwd: extensionDir,
        env: {
          PATH: process.env.PATH ?? '',
          JOBFILY_ORIGIN: webUrl(),
          JOBFILY_EXTRA_HOSTS: extraHosts.join(','),
          JOBFILY_EXTENSION_DIR: dir,
        },
        encoding: 'utf8',
      });
      if (built.status !== 0) throw new Error(`building the extension failed:\n${built.stderr}`);
      await use(dir);
      rmSync(dir, { recursive: true, force: true });
    },
    { scope: 'worker' },
  ],

  extension: async ({ extensionBuild }, use) => {
    const profile = mkdtempSync(join(tmpdir(), 'jobfily-profile-'));
    const context = await chromium.launchPersistentContext(profile, {
      // Full Chromium in its new headless mode: the default headless shell runs no extensions.
      channel: 'chromium',
      args: [`--disable-extensions-except=${extensionBuild}`, `--load-extension=${extensionBuild}`],
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const id = new URL(worker.url()).host;
    const devtools = await context.browser()!.newBrowserCDPSession();
    const running = async () =>
      (await devtools.send('Target.getTargets')).targetInfos.filter(
        (target) => target.type === 'service_worker' && target.url === worker.url(),
      );
    await use({
      context,
      worker,
      id,
      async open(name) {
        const page = await context.newPage();
        await page.goto(`chrome-extension://${id}/${name}`);
        return page;
      },
      async stopWorker() {
        for (const { targetId } of await running())
          await devtools.send('Target.closeTarget', { targetId });
        while ((await running()).length > 0) await new Promise((r) => setTimeout(r, 10));
      },
    });
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  },
});

export { expect } from '@playwright/test';
