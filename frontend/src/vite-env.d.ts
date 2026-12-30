/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_AYDA_SERVICE_MODE?: "mock" | "api";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
