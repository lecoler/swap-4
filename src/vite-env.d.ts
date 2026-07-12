/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_STATIC_DATA_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare const __DEV_EVENT_LOG__: boolean;
