/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the API server when it differs from the page origin (e.g. GitHub Pages). */
  readonly VITE_API_ORIGIN?: string;
  /** Origin shown as the short-link prefix; defaults to VITE_API_ORIGIN, then the page origin. */
  readonly VITE_SHORT_LINK_ORIGIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
