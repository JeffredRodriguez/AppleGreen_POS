import { Estado } from '@agk/ui-glass';

export interface PropsConexion {
  /** Si la maquina ve la red. */
  hay: boolean;
}

/**
 * Si la maquina ve la red. Nada mas que eso.
 *
 * Va con etiqueta y no solo con el punto: un punto de color sin texto no dice
 * de que es el color. Compartia uno con el nombre de la sesion, y ahi decia
 * dos cosas a la vez — verde al lado de un nombre se lee como "el nombre esta
 * bien", que no es lo que mide.
 *
 * `navigator.onLine` solo sabe de la red LOCAL: con el wifi pegado al router y
 * el internet caido mas adelante dice `true` igual. Alcanza para avisar antes
 * de teclear y no promete que algo se haya subido. Lo que de verdad falta
 * sincronizar es la cola de subida, que es OTRO indicador y llega con el motor
 * de sync en F2 (README 5.3). Va al lado de este, no encima.
 */
export function Conexion({ hay }: PropsConexion) {
  return (
    <Estado forma="punto" tono={hay ? 'ok' : 'aviso'} hueco={!hay}>
      {hay ? 'En línea' : 'Sin conexión'}
    </Estado>
  );
}
