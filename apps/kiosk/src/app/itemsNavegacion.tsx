import { VIEWS } from './navigation.js';
import type { ViewId } from './navigation.js';
import type { ItemNavegacion } from './shells/index.js';
import {
  IconoAjustes,
  IconoCaja,
  IconoOrdenes,
  IconoProductos,
  IconoRecordatorios,
  IconoReportes,
  IconoTablero,
  IconoTomarOrden
} from './iconos.js';

/**
 * El Record es exhaustivo sobre ViewId a proposito: si alguien agrega un
 * renglon a navigation.ts y se olvida de la etiqueta, no compila. Es la unica
 * forma de que los dos archivos compartidos entre los tres devs no se
 * desincronicen en silencio (README 9).
 */
const DEFINICION: Record<ViewId, { etiqueta: string; icono: ItemNavegacion['icono'] }> = {
  dashboard: { etiqueta: 'Tablero', icono: <IconoTablero /> },
  'take-order': { etiqueta: 'Tomar orden', icono: <IconoTomarOrden /> },
  orders: { etiqueta: 'Órdenes', icono: <IconoOrdenes /> },
  products: { etiqueta: 'Productos', icono: <IconoProductos /> },
  cash: { etiqueta: 'Caja', icono: <IconoCaja /> },
  reports: { etiqueta: 'Reportes', icono: <IconoReportes /> },
  reminders: { etiqueta: 'Recordatorios', icono: <IconoRecordatorios /> },
  settings: { etiqueta: 'Ajustes', icono: <IconoAjustes /> }
};

/** El orden lo manda navigation.ts, no este archivo. */
export const ITEMS_NAVEGACION: readonly ItemNavegacion[] = VIEWS.map((id) => ({
  id,
  etiqueta: DEFINICION[id].etiqueta,
  icono: DEFINICION[id].icono
}));
