/// <reference types="vite/client" />

// The build-time values the web app reads (src/site.ts). Each is optional.
interface ImportMetaEnv {
  readonly VITE_HOSTING?: string;
  readonly VITE_MAIL_PROVIDER?: string;
  readonly VITE_PRIVACY_CONTACT?: string;
  readonly VITE_SOURCE_CODE_URL?: string;
  readonly VITE_EXTENSION_STORE_ID?: string;
  readonly VITE_EXTENSION_STORE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
