/**
 * Para que `import logo from './marca.png'` compile con tsc.
 *
 * Vite resuelve la importacion a una URL; tsc solo necesita saber que el
 * modulo existe y que exporta una cadena. Declararlo aca y no depender de
 * `vite/client` mantiene el typecheck del app sin tipos del bundler.
 */
declare module '*.png' {
  const src: string;
  export default src;
}
