import { Estado } from '@agk/ui-glass';
import { describirDesfase } from './desfase.js';
import type { EstadoDelReloj } from './puente.js';

export interface PropsReloj {
  /** Lo que sabe el proceso principal. `undefined` = no se pudo medir. */
  estado: EstadoDelReloj | undefined;
}

/**
 * EL AVISO DE QUE LA HORA DE ESTA PC ESTA MAL.
 *
 * README 5.5: "Convierte un bug invisible en un aviso visible". Ese es todo el
 * trabajo de este componente — corregir la hora es cosa de Windows.
 *
 * NO SE PUEDE CERRAR, y no es un descuido. Un toast que se va deja la PC
 * corrida el resto del turno con la unica senal ya desaparecida; el aviso tiene
 * que seguir ahi mientras el problema siga ahi. Es la misma regla que el aviso
 * de vender sin caja abierta (README 5.6).
 *
 * Y no se dibuja como una franja de ancho completo con un icono adentro: es una
 * barra de estado del kit, la misma que usan las listas. Un POS que grita cada
 * vez que algo esta raro es un POS al que se le deja de creer.
 *
 * Cuando no se pudo medir NO dice nada. Una PC que nunca se conecto no tiene
 * con que comparar, y "no se sabe" no es lo mismo que "esta mal".
 */
export function Reloj({ estado }: PropsReloj) {
  if (estado === undefined || !estado.corrido) return null;

  return (
    <div className="aviso-del-reloj">
      <Estado forma="barra" tono="aviso">
        {/* Un solo hijo: `.estado` es flex con gap, y partir el texto en varios
            nodos lo convertiria en varios items separados por 9px. */}
        <span>
          La hora de esta PC está <b>{describirDesfase(estado.offsetMs)}</b>. Corregila en
          Windows: mientras siga así, las ventas de la madrugada se cuentan en el día
          equivocado y eso no se arregla después.
        </span>
      </Estado>
    </div>
  );
}
