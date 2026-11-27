interface ImportMetaEnv {
  /** Address of the ArborGIS API when it is not served from the same origin (e.g. https://api.arborgis.example.ph). */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
