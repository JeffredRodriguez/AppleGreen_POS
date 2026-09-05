/// <reference types="electron-vite/node" />

/**
 * Los assets que importa el PROCESO PRINCIPAL.
 *
 * `?asset` es de electron-vite: copia el archivo al bundle y devuelve su ruta
 * en disco. Es lo unico que sirve para el icono de la ventana — `icon:` quiere
 * una RUTA, no una URL, asi que el `declare module '*.png'` del renderer (que
 * resuelve a una URL para un `<img>`) no vale de este lado.
 */
declare module '*?asset' {
  const ruta: string;
  export default ruta;
}
