import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type * as Playwright from '@playwright/test';

/**
 * Draws icon.svg as the PNG sizes Chrome wants, with the browser the e2e tests use. Run by hand after
 * a change to the SVG: `node icons/render.ts`.
 */
const { chromium } = createRequire(new URL('../../../e2e/package.json', import.meta.url))(
  '@playwright/test',
) as typeof Playwright;
const at = (name: string) => new URL(name, import.meta.url);
const svg = readFileSync(at('icon.svg'), 'utf8');

const browser = await chromium.launch();
for (const size of [16, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px}</style>${svg}`);
  writeFileSync(at(`${size}.png`), await page.screenshot({ omitBackground: true }));
}
await browser.close();
