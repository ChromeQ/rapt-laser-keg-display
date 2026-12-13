// The web app's shared files read Vite's import.meta.env, as in tapAddress in
// app/web/src/library.ts, but only inside functions the service never calls.
// This describes it for the type check; when running, it's undefined.
declare global {
  interface ImportMetaEnv {
    readonly DEV: boolean;
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}

export {};
