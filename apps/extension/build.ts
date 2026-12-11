import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, defaultClientConditions } from 'vite';
import { buildSettings, manifest } from './src/manifest.ts';

/**
 * Builds the unpacked extension into dist/ (or JOBFILY_EXTENSION_DIR): the manifest for
 * JOBFILY_ORIGIN, the options page, the icons, and each script as one self-contained file. One file each because
 * a content script cannot import another file; not minified, so the code in the browser can be read.
 */
const SCRIPTS = ['background', 'content', 'options'];

const root = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(root, process.env.JOBFILY_EXTENSION_DIR || 'dist');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  version: string;
};
const settings = buildSettings(process.env, version);

for (const [i, name] of SCRIPTS.entries())
  await build({
    root,
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    // packages/shared from its source, so nothing has to be built first.
    resolve: { conditions: ['development', ...defaultClientConditions] },
    build: {
      outDir,
      emptyOutDir: i === 0,
      minify: false,
      target: 'chrome120',
      lib: {
        entry: join(root, `src/${name}.ts`),
        formats: ['iife'],
        name: `jobfily_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
copyFileSync(join(root, 'src/options.html'), join(outDir, 'options.html'));
mkdirSync(join(outDir, 'icons'), { recursive: true });
for (const icon of Object.values(manifest(settings).icons))
  copyFileSync(join(root, icon), join(outDir, icon));
writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest(settings), null, 2)}\n`);
console.warn(`Jobfily extension ${version} for ${settings.origin}: ${outDir}`);
