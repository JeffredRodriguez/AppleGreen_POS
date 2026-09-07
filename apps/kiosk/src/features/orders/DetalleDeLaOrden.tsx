import type { ReactNode } from 'react';
import { Boton } from '@agk/ui-glass';
import { formatearColones } from '@agk/core';
import { Dialogo } from '../../shared/ui/index.js';
import { COMO_SE_DICE } from './tablero.js';
import type { OrdenDelTablero } from '@agk/core';

/**
 * LA ORDEN ENTERA, para mirarla.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ES UN DIÁLOGO Y NO UN DESPLIEGUE ADENTRO DE LA TARJETA.
 *
 * Lo que se muestra acá no cabe en una columna del tablero: el ticket son 48
 * columnas de monoespaciada —desplegado adentro traía su propia barra
 * horizontal— y el recorrido tiene una hora y un nombre por renglón, que a un
 * cuarto del ancho se cortaban en «Ja…».
 *
 * Y sobre todo: los botones. Desplegados adentro de una columna con scroll
 * quedaban debajo del borde, así que **anular no se podía hacer**. Acá están a
 * la vista y con el ancho para leerse.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * NO SE EDITA NADA. Una orden escrita es un documento (README 5.1); lo que se
 * puede hacer con ella es reimprimirla o anularla.
 */
export interface DetalleDeLaOrdenProps {
  orden: OrdenDelTablero;
  /** El ticket guardado. Ausente = no se puede leer (el banco, sin réplica). */
  ticket?: ReactNode;
  /** Por dónde pasó y quién la movió. */
  historial?: ReactNode;
  alReimprimir: () => void;
  alAnular: () => void;
  alCerrar: () => void;
}

export function DetalleDeLaOrden({
  orden,
  ticket,
  historial,
  alReimprimir,
  alAnular,
  alCerrar
}: DetalleDeLaOrdenProps) {
  const anulada = orden.estado === 'cancelled';

  return (
    <Dialogo
      titulo={`Orden ${orden.numero}`}
      /* Estado, total y cliente en una frase: son los tres datos que uno viene
         a confirmar al abrirla, y repetirlos como campos gastaría tres
         renglones para decir lo mismo. */
      ayuda={`${COMO_SE_DICE[orden.estado] ?? orden.estado} · ${formatearColones(orden.total)}${
        orden.cliente === null ? '' : ` · ${orden.cliente}`
      }`}
      tamano="ancho"
      alCerrar={alCerrar}
      acciones={
        <>
          <Boton variante="fantasma" onClick={alCerrar}>
            Cerrar
          </Boton>
          <Boton variante="fantasma" onClick={alReimprimir}>
            Reimprimir
          </Boton>
          {/* ACÁ SÍ VA EN ROJO. En la tarjeta el mismo botón es fantasma:
              cinco botones de peligro en una columna hacen que el tablero se
              lea como una alarma. El color va donde se decide. */}
          {anulada ? null : (
            <Boton variante="peligro" onClick={alAnular}>
              Anular
            </Boton>
          )}
        </>
      }
    >
      {anulada ? (
        <p className="orden-detalle-anulada">
          Anulada: {orden.motivoDeAnulacion ?? 'sin motivo anotado'}
        </p>
      ) : null}

      {ticket}

      {historial === undefined ? null : (
        <div className="orden-detalle-recorrido">
          {/* Un título, porque debajo del ticket un recorrido sin nombre se lee
              como si fuera parte del papel. */}
          <h4>Por dónde pasó</h4>
          {historial}
        </div>
      )}
    </Dialogo>
  );
}
