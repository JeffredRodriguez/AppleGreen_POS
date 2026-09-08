import { Cifra } from '@agk/ui-glass';
import { formatearColones, totalVendido } from '@agk/core';
import type { OrdenDelTablero } from '@agk/core';
import { cuantasEnCurso } from './tablero.js';

/**
 * EL ENCABEZADO DE ÓRDENES: cuántas piden algo y cuánto se vendió.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * VA PRIMERO EN LA VISTA, ARRIBA DE LAS CUENTAS ABIERTAS.
 *
 * Estaba adentro del tablero, así que aparecía DEBAJO del panel de cuentas —
 * que se dibuja antes— y el título de la pantalla quedaba a media página. Con
 * tres cuentas abiertas había que desplazar para encontrarlo.
 *
 * Un encabezado partido en dos renglones —el nombre de la pantalla acá, el
 * estado del día allá— es el que se lee dos veces. Arriba de todo se lee una:
 * dónde estoy, cuánto falta, cuánto entró.
 *
 * Por eso salió del tablero a su propio archivo: la vista es la que ordena sus
 * piezas, y el tablero es una de ellas, no el marco.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Solo dibuja: recibe la lista y saca los dos números con las funciones que ya
 * tienen sus pruebas.
 */
export interface EncabezadoDeOrdenesProps {
  ordenes: readonly OrdenDelTablero[];
}

export function EncabezadoDeOrdenes({ ordenes }: EncabezadoDeOrdenesProps) {
  const enCurso = cuantasEnCurso(ordenes);

  return (
    <header className="ordenes-encabezado">
      <h1>Órdenes</h1>
      <div className="ordenes-resumen">
        <span>{enCurso === 1 ? '1 en curso' : `${String(enCurso)} en curso`}</span>
        {/* Lo vendido no cuenta lo anulado (README 5.12). Lo entregado sí: se
            entregó porque se vendió. */}
        <Cifra tamano="total">{formatearColones(totalVendido(ordenes))}</Cifra>
      </div>
    </header>
  );
}
