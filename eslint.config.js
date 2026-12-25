// @ts-check
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Clean-architecture layers in apps/api/src/modules/<context>/:
 *   domain/          pure rules and types. No framework, no database, no I/O.
 *   application/     use cases and the ports (interfaces) they need. No framework, no database, no I/O.
 *   infrastructure/  adapters that fill the ports: Kysely, pg-boss, HTTP clients, LLM providers.
 *   interface/       NestJS controllers, queue handlers, module wiring.
 * src/shared/ is imported by all of them and gets the domain rules.
 * "No I/O" covers imports (either spelling of a builtin, HTTP clients, import()), globals (fetch,
 * process) and the clock (new Date(), Date.now()): time comes from a Clock, and only
 * src/shared/clock.ts reads it. Dependencies point inward only. These rules make CI fail when they
 * don't; src/architecture.spec.ts proves each one bites.
 */
const FRAMEWORK_AND_IO = [
  {
    group: ['@nestjs/*'],
    message: 'Framework code belongs in interface/ (wiring) or infrastructure/.',
  },
  {
    group: ['kysely', 'kysely/*', 'pg', 'pg-boss', '**/database/*'],
    message: 'Database access belongs in infrastructure/.',
  },
  {
    // src/config reached from modules/<context>/<layer>/, one or two folders deeper.
    group: [
      '**/src/config/*',
      '../../../config/*',
      '../../../../config/*',
      '../../../../../config/*',
    ],
    message:
      'Settings are loaded in src/config/ and passed in by interface/; inner layers never import config/.',
  },
  {
    group: ['**/*.module', '**/*.module.js', '**/*.module.ts'],
    message: 'A NestJS module is wiring; it belongs in interface/.',
  },
  {
    group: ['undici/*'],
    message: 'HTTP clients belong in infrastructure/.',
  },
  {
    group: ['@langchain/*', '@anthropic-ai/*', 'openai'],
    message: 'AI providers belong in infrastructure/.',
  },
];

/**
 * Node builtins that do I/O (files, network, processes, the host), banned by exact name in both
 * spellings: 'fs' reaches the same module as 'node:fs'. Exact names (`paths`), not `patterns`, so a
 * relative import through a folder named http/ is not caught. Pure builtins (node:crypto) stay allowed.
 */
const IO_BUILTINS = [
  'fs',
  'fs/promises',
  'http',
  'https',
  'http2',
  'net',
  'tls',
  'dgram',
  'dns',
  'dns/promises',
  'child_process',
  'cluster',
  'worker_threads',
  'readline',
  'os',
  'process',
];
const IO_PATHS = IO_BUILTINS.flatMap((name) => [name, `node:${name}`]).map((name) => ({
  name,
  message: 'I/O belongs in infrastructure/.',
}));
/** HTTP client libraries: board fetches go through the HttpClient port, filled in infrastructure/. */
const HTTP_CLIENTS = ['undici', 'axios', 'node-fetch', 'got', 'ky'];
const INNER_PATHS = [
  ...IO_PATHS,
  ...HTTP_CLIENTS.map((name) => ({ name, message: 'HTTP clients belong in infrastructure/.' })),
];
const OUTER = (...layers) =>
  layers.map((layer) => ({
    group: [`**/${layer}/**`, `../${layer}/*`, `../../${layer}/*`],
    message: `Inner layers must not import ${layer}/.`,
  }));

/** The bounded contexts in apps/api/src/modules/ (CLAUDE.md). */
const CONTEXTS = [
  'platform',
  'catalog',
  'identity',
  'shortlist',
  'tracker',
  'autofill',
  'profile',
  'places',
  'stats',
  'prepare',
  'mcp',
];
const OTHER_CONTEXTS = (self) =>
  CONTEXTS.filter((context) => context !== self).map((context) => ({
    group: [`**/modules/${context}/**`, `../../${context}/**`, `../../../${context}/**`],
    message: `${self}/ is shared by every context and must not import ${context}/.`,
  }));

/** Globals that do I/O or read the host. HTTP goes through a port; settings are passed in. */
const IO_GLOBALS = [
  { name: 'fetch', message: 'HTTP belongs in infrastructure/: use the HttpClient port.' },
  { name: 'XMLHttpRequest', message: 'HTTP belongs in infrastructure/: use the HttpClient port.' },
  { name: 'WebSocket', message: 'Network I/O belongs in infrastructure/.' },
  {
    name: 'process',
    message:
      'Settings come from config/ and are passed in; domain and use cases never read process.',
  },
];
/**
 * Reading the clock. Time comes from a Clock (src/shared/clock.ts), passed in, so rules about days
 * are testable. Only the zero-argument forms read the clock: new Date(posting.published) is allowed.
 */
const CLOCK_MESSAGE =
  'Time comes from a Clock (src/shared/clock.ts), passed in; never read the clock here.';
const READS_CLOCK = [
  { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: CLOCK_MESSAGE },
  { selector: "MemberExpression[object.name='Date'][property.name='now']", message: CLOCK_MESSAGE },
  { selector: "CallExpression[callee.name='Date']", message: CLOCK_MESSAGE },
];
/** The same globals (and Date) reached as properties of globalThis, which the rules above do not see. */
const HIDDEN_GLOBALS = [
  {
    selector: `MemberExpression[object.name=/^(globalThis|global)$/][property.name=/^(${[...IO_GLOBALS.map((g) => g.name), 'Date'].join('|')})$/]`,
    message: 'No reaching I/O, process or the clock through globalThis.',
  },
];
/** import() loads a module the import rules never see: import('kysely') would slip past them. */
const RUNTIME_IMPORT = [
  {
    selector: 'ImportExpression',
    message: 'No import() here: it slips past the layer import rules. Import statically.',
  },
];
/** Rules on code (not imports) for every inner layer. */
const INNER_CODE_RULES = {
  'no-restricted-globals': ['error', ...IO_GLOBALS],
  'no-restricted-syntax': ['error', ...READS_CLOCK, ...HIDDEN_GLOBALS, ...RUNTIME_IMPORT],
};

/** `no-restricted-imports` options for an inner layer (domain/, application/, src/shared/). */
const INNER = (...patterns) => ({
  paths: INNER_PATHS,
  patterns: [...FRAMEWORK_AND_IO, ...patterns],
});

/** src/shared/ is imported by every layer of every context, so it keeps the domain rules and imports no context. */
const SHARED_IMPORTS = INNER(
  {
    group: ['**/modules/**', '../modules/*'],
    message: 'src/shared/ is used by every context and must not import one.',
  },
  {
    group: ['../config/*'],
    message:
      'Settings are loaded in src/config/ and passed in by interface/; inner layers never import config/.',
  },
);

/**
 * The extension's only way to click a button is press(), which refuses one that could submit the
 * application (apps/extension/src/form/safety.ts).
 */
const NO_CLICK = [
  "CallExpression[callee.property.name='click']",
  "CallExpression[callee.name='fire'][arguments.1.value='click']",
].map((selector) => ({
  selector,
  message: 'Click a button with press() (form/safety.ts): it refuses one that could submit.',
}));
/** These click what is no button: a radio, a checkbox, a list's text box, or an option of an open list. */
const CLICKS_NO_BUTTON = [
  'form/safety.ts', // press() itself
  'sites/ashby.ts',
  'sites/ashby-page.ts',
  'sites/ashby-schools.ts',
  'sites/greenhouse.ts',
  'sites/workable.ts',
  'sites/workable-page.ts',
  'sites/workable-rows.ts',
  'sites/general/fill.ts',
  'sites/general/list.ts',
].map((file) => `apps/extension/src/${file}`);

/** What each layer may not import, in every context. interface/ may import everything. */
const LAYER_IMPORTS = {
  domain: INNER(...OUTER('application', 'infrastructure', 'interface')),
  application: INNER(...OUTER('infrastructure', 'interface')),
  infrastructure: { patterns: OUTER('interface') },
};

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-store/**',
      '**/coverage/**',
      '**/reports/**',
      '**/.stryker-tmp/**',
      '**/playwright-report/**',
      '**/test-results/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  ...Object.entries(LAYER_IMPORTS).map(([layer, options]) => ({
    files: [`apps/api/src/modules/*/${layer}/**/*.ts`],
    rules: { 'no-restricted-imports': ['error', options] },
  })),
  {
    files: ['apps/api/src/modules/*/{domain,application}/**/*.ts'],
    rules: INNER_CODE_RULES,
  },
  // platform (health, the shared queue) is used by every context, so it may import none of them.
  // These come after the layer rules and repeat them: a later block replaces the rule's options.
  ...[...Object.entries(LAYER_IMPORTS), ['interface', { patterns: [] }]].map(
    ([layer, options]) => ({
      files: [`apps/api/src/modules/platform/${layer}/**/*.ts`],
      rules: {
        'no-restricted-imports': [
          'error',
          { ...options, patterns: [...options.patterns, ...OTHER_CONTEXTS('platform')] },
        ],
      },
    }),
  ),
  {
    files: ['apps/api/src/shared/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', SHARED_IMPORTS], ...INNER_CODE_RULES },
  },
  {
    // systemClock is the one place that reads the clock; every other rule still holds here.
    files: ['apps/api/src/shared/clock.ts'],
    rules: { 'no-restricted-syntax': ['error', ...HIDDEN_GLOBALS, ...RUNTIME_IMPORT] },
  },
  {
    files: ['apps/extension/src/**/*.ts'],
    ignores: CLICKS_NO_BUTTON,
    rules: { 'no-restricted-syntax': ['error', ...NO_CLICK] },
  },
  {
    // Tests may import and call anything; the layer rules guard production code.
    files: [
      '**/*.spec.ts',
      '**/*.spec.tsx',
      'e2e/**',
      'apps/api/src/testing/**',
      'apps/api/src/database/migrate.cli.ts',
    ],
    rules: {
      'no-restricted-imports': 'off',
      'no-restricted-globals': 'off',
      'no-restricted-syntax': 'off',
      'no-console': 'off',
    },
  },
  {
    // Command-line scripts print their report to stdout.
    files: ['apps/api/src/**/*.cli.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
);
