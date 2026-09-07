import { Boton } from '@agk/ui-glass';
import { MOTIVOS_DE_ANULACION } from '@agk/core';
import { Dialogo } from '../../shared/ui/index.js';
import type { OrdenDelTablero } from '@agk/core';

/**
 * ¿POR QUÉ SE ANULA?
 *
 * ────────────────────────────────────────────────────────────────────────────
 * NO ADMITE TEXTO LIBRE, y eso es la mitad de la función.
 *
 * El motivo es lo que hace CONTABLE una anulación (README 5.12). Con texto
 * libre, "se equivocó" y "error" son dos cosas distintas en el reporte de fin
 * de mes, y el dueño que quiere saber cuánto se pierde por errores de cocina no
 * lo puede contar. Seis motivos cerrados se cuentan solos.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ELEGIR EL MOTIVO NO ANULA TODAVÍA: abre la pregunta de quién lo hizo, que es
 * el mismo camino que cualquier otro cambio de estado. Anular es un cambio de
 * estado — el único del que no se vuelve.
 */
export interface MotivoDeAnulacionProps {
  orden: OrdenDelTablero;
  alElegir: (motivo: string) => void;
  alCerrar: () => void;
}

export function MotivoDeAnulacion({ orden, alElegir, alCerrar }: MotivoDeAnulacionProps) {
  return (
    <Dialogo
      titulo={`¿Por qué se anula la orden ${orden.numero}?`}
      /* Lo que hay que saber ANTES de tocar, no después: una anulada no
         vuelve, y si cobró efectivo sale plata del cajón. */
      ayuda="Una orden anulada no vuelve. Si se pagó en efectivo, la devolución sale de la caja."
      alCerrar={alCerrar}
      acciones={
        <Boton variante="fantasma" onClick={alCerrar}>
          Cancelar
        </Boton>
      }
    >
      <div className="anular-motivos">
        {MOTIVOS_DE_ANULACION.map((motivo) => (
          <Boton key={motivo} variante="peligro" onClick={() => alElegir(motivo)}>
            {motivo}
          </Boton>
        ))}
      </div>
    </Dialogo>
  );
}
