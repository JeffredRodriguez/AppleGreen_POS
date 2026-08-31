/** Lo minimo de `import.meta.env` que usa el renderer, sin traerse los tipos
    del bundler entero. */
interface ImportMetaEnv {
  readonly DEV: boolean;
  readonly PROD: boolean;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
