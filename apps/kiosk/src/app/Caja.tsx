import { Estado } from '@agk/ui-glass';
import { turnoDeCajaSchema } from '@agk/core';
import { useConsulta } from '../shared/datos/index.js';

/**
 * SI LA CAJA ESTÁ ABIERTA. Nada más que eso.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE EN EL SHELL Y NO EN UNA PANTALLA.
 *
 * El turno de caja no es de la pantalla de Caja: es del TURNO, y sigue siendo
 * verdad mientras alguien toma órdenes, mira reportes o no está mirando nada.
 * Ponerlo dentro de una vista lo dejaría invisible justo donde importa —en
 * Tomar Orden, que es donde se pasa el día—, y obligaría a ir a buscarlo.
 *
 * Va al lado de la conexión y del nombre, que es donde ya vive el estado de la
 * máquina y de la sesión. Ahí no interrumpe nada: se mira cuando se busca.
 *
 * NO BLOQUEA NADA, y eso es una decisión del dueño ya cerrada (README 12): un
 * POS no frena una venta por un trámite interno. Si hay fila y nadie abrió
 * caja, se vende igual y las órdenes se adjudican al abrir (§5.6). Por eso esto
 * es un aviso y no una puerta — y por eso el tono es `aviso` y nunca `error`.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * El punto hueco cuando está cerrada es lo que lo hace legible sin distinguir
 * verde de ámbar: relleno contra hueco se ve en escala de grises.
 */
export function Caja() {
  const turnos = useConsulta('turnoAbierto', turnoDeCajaSchema);

  /*
   * Mientras la consulta no está lista NO se dibuja nada.
   *
   * Un "cerrada" mientras carga es peor que un hueco: aparecería en cada
   * arranque, diría algo falso durante un instante y cambiaría solo. Un aviso
   * que miente aunque sea un segundo enseña a no mirarlo.
   */
  if (turnos.estado !== 'listo') return null;

  const abierta = turnos.filas.length > 0;

  return (
    <Estado forma="punto" tono={abierta ? 'ok' : 'aviso'} hueco={!abierta}>
      {abierta ? 'Caja abierta' : 'Caja cerrada'}
    </Estado>
  );
}
