import { Panel } from '@agk/ui-glass';
import type { ViewId } from './navigation.js';

/**
 * El relleno de las ocho vistas hasta que cada una exista.
 *
 * Dibuja contenido y nunca cromo: no sabe que hay una barra lateral, no sabe
 * su ancho y no pone margenes para esquivarla. Por eso se ve igual en los dos
 * shells, que es lo que esta pantalla tiene que probar hoy.
 */

/**
 * El Record es exhaustivo sobre ViewId a proposito: agregar un renglon a
 * navigation.ts sin decir en que fase llega la vista no compila. Las fases
 * salen del README 8, no de una estimacion inventada aca.
 */
const FASE: Record<ViewId, string> = {
  dashboard: 'F5',
  'take-order': 'F4',
  orders: 'F4',
  products: 'F3',
  cash: 'F5',
  reports: 'F5',
  reminders: 'F6',
  settings: 'F5'
};

export function VistaPendiente({ id, etiqueta }: { id: ViewId; etiqueta: string }) {
  return (
    <div className="vista-pendiente">
      <h1>{etiqueta}</h1>
      <Panel>
        <p>
          Llega en <strong>{FASE[id]}</strong>. Lo que ya funciona es la costura: el fondo, el
          shell, la navegación y el cambio de tema.
        </p>
      </Panel>
    </div>
  );
}
