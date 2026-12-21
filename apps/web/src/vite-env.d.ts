/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SHORT_LINK_ORIGIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
