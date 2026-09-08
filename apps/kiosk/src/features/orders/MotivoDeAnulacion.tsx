import { useState } from 'react';
import { Boton, Campo } from '@agk/ui-glass';
import { Dialogo } from '../../shared/ui/index.js';

/**
 * ¿POR QUÉ SE ANULA?
 *
 * ────────────────────────────────────────────────────────────────────────────
 * UN RENGLÓN LIBRE Y OPCIONAL. Antes eran seis motivos cerrados.
 *
 * La lista tenía un argumento bueno —con texto libre, «se equivocó» y «error»
 * son dos cosas distintas en el reporte de fin de mes— y un problema que solo
 * se ve usándola: quien anula tiene a alguien enfrente esperando, y ninguna de
 * las seis dice lo que de verdad pasó. Se elige la más parecida, y el reporte
 * termina contando frases que nadie eligió por su significado.
 *
 * Lo que hace auditable una anulación no es esto. Es `order_status_history`
 * —quién la anuló y cuándo— y `cancelled_by`, que dice desde qué sesión se
 * autorizó la devolución. El motivo ayuda a ENTENDERLA después; no es lo que
 * la separa de un borrado (README 5.12).
 *
 * EL COSTO, escrito para que nadie lo descubra después: no hay forma de agrupar
 * las anulaciones por causa. El día que el dueño quiera ese número va a haber
 * que leer los textos a mano, o volver a cerrar la lista.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ESCRIBIR EL MOTIVO NO ANULA TODAVÍA: abre la pregunta de quién lo hizo, que
 * es el mismo camino que cualquier otro cambio de estado. Anular es un cambio
 * de estado — el único del que no se vuelve.
 */
export interface MotivoDeAnulacionProps {
  /** El número que se lee en voz alta. Sirve igual para una orden o una ronda. */
  numero: string;
  alElegir: (motivo: string) => void;
  alCerrar: () => void;
}

/** Lo mismo que aguantan el schema del puente y `cancel_reason`. */
const LARGO_MAXIMO = 200;

export function MotivoDeAnulacion({ numero, alElegir, alCerrar }: MotivoDeAnulacionProps) {
  const [motivo, setMotivo] = useState('');

  const anular = (): void => alElegir(motivo.trim());

  return (
    <Dialogo
      titulo={`¿Por qué se anula la orden ${numero}?`}
      /* Lo que hay que saber ANTES de tocar, no después: una anulada no
         vuelve, y si cobró efectivo sale plata del cajón. */
      ayuda="Una orden anulada no vuelve. Si se pagó en efectivo, la devolución sale de la caja."
      alCerrar={alCerrar}
      acciones={
        <>
          <Boton variante="fantasma" onClick={alCerrar}>
            Cancelar
          </Boton>
          {/* El rojo está acá y no en la tarjeta: este es el lugar donde se
              decide, y es el único botón de la pantalla que no tiene vuelta. */}
          <Boton variante="peligro" onClick={anular}>
            Anular
          </Boton>
        </>
      }
    >
      {/* El campo del kit, no un `<input>` suelto: trae su etiqueta atada, su
          foco y su estado de error, que es justo lo que se olvida al copiarlo. */}
      <Campo
        etiqueta="Motivo (opcional)"
        type="text"
        value={motivo}
        maxLength={LARGO_MAXIMO}
        placeholder="Qué pasó, en pocas palabras"
        /*
         * SIN `autoFocus`, y no es un olvido. Esto corre en un monitor táctil
         * de Windows: un campo enfocado levanta el teclado del sistema encima
         * de la pantalla, y como el motivo es OPCIONAL, enfocarlo haría que el
         * teclado tape el diálogo todas las veces que alguien anula sin
         * escribir nada. Quien quiera escribir toca el campo.
         */
        onChange={(e) => setMotivo(e.target.value)}
        /* Enter confirma: es un renglón, y quien acaba de escribirlo tiene la
           mano en el teclado. */
        onKeyDown={(e) => {
          if (e.key === 'Enter') anular();
        }}
      />
    </Dialogo>
  );
}
