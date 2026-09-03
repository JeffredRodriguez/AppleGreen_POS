import { ticketGuardadoSchema, renglonesDelTicket } from '@agk/core';
import type { TicketDocument } from '@agk/core';
import { useConsulta } from '../../shared/datos/index.js';

/**
 * QUÉ LLEVA UNA ORDEN: el ticket guardado, tal cual.
 *
 * No se rearma con el catálogo de hoy. `orders.ticket_document` tiene el papel
 * de aquel día, con los precios y los nombres de entonces (README 5.7), y
 * volver a calcularlo daría un ticket distinto del que firmó el cliente — que
 * es justo lo que esa columna existe para impedir.
 *
 * Y se muestra con los MISMOS renglones que imprime la térmica, en
 * monoespaciada. No es un capricho de estilo: quien anula una orden está
 * mirando el papel que tiene el cliente en la mano, y si la pantalla lo
 * reordenara habría que compararlos línea por línea.
 */

export interface TicketDeLaOrdenProps {
  ordenId: string;
}

export function TicketDeLaOrden({ ordenId }: TicketDeLaOrdenProps) {
  const filas = useConsulta('ticketDeLaOrden', ticketGuardadoSchema, [ordenId]);

  if (filas.estado === 'cargando') return <p className="orden-detalle-vacio">Abriendo…</p>;
  if (filas.estado === 'sin-datos') {
    return <p className="orden-detalle-vacio">{filas.motivo}</p>;
  }

  const crudo = filas.filas[0]?.ticket;
  if (crudo === undefined || crudo === null || crudo === '') {
    return <p className="orden-detalle-vacio">Esta orden no tiene un ticket guardado.</p>;
  }

  const documento = leerElTicket(crudo);
  if (documento === null) {
    // Un ticket ilegible no puede tumbar la pantalla de órdenes: la orden sigue
    // ahí y se puede anular igual.
    return <p className="orden-detalle-vacio">El ticket de esta orden no se pudo leer.</p>;
  }

  return <pre className="orden-detalle-papel">{renglonesDelTicket(documento).join('\n')}</pre>;
}

function leerElTicket(crudo: string): TicketDocument | null {
  try {
    const leido = JSON.parse(crudo) as Partial<TicketDocument>;
    // Lo mínimo para poder pintarlo. No se valida entero con Zod a propósito:
    // este documento se guardó tal como se imprimió, y un ticket viejo con un
    // campo que hoy sería obligatorio se tiene que poder seguir leyendo.
    if (!Array.isArray(leido.lines) || typeof leido.number !== 'string') return null;
    return leido as TicketDocument;
  } catch {
    return null;
  }
}
