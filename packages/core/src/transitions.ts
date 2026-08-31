/**
 * LAS TRANSICIONES DE ORDEN.
 *
 * Los estados no se asignan, se transicionan (README 5.20). `canTransition` es
 * la unica puerta, y la misma regla se replica como restriccion en el servidor.
 *
 * Sin esto, un evento de sync fuera de orden puede REVIVIR UNA ORDEN ANULADA
 * —llega tarde un 'preparing' que se emitio antes de la anulacion— y reaparece
 * en el tablero sin que nadie entienda por que. Es el caso que esta tabla
 * existe para hacer imposible.
 *
 * Cuatro estados no justifican una libreria de maquinas de estado: una tabla
 * tipada y una funcion pura alcanzan, y se prueban con expect.
 */
import { can, isRole } from './roles.js';

export const ORDER_STATUSES = ['pending', 'preparing', 'ready', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * A donde puede ir cada estado. `cancelled` no va a ningun lado: una orden
 * anulada no se borra ni se revive, queda (README 5.12).
 */
const DESTINOS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['cancelled'],
  cancelled: []
};

function esEstadoConocido(estado: string): estado is OrderStatus {
  return (ORDER_STATUSES as readonly string[]).includes(estado);
}

/** Los destinos validos desde un estado. Vacio si el estado no existe. */
export function nextStatuses(from: string): readonly OrderStatus[] {
  return esEstadoConocido(from) ? DESTINOS[from] : [];
}

/**
 * La unica puerta.
 *
 * Lleva `role` aunque hoy no cambie ninguna respuesta: los dos roles pueden
 * anular (README 5.8, 5.12), porque el control es el rastro —`cancelled_by`,
 * `OrderStatusHistory`— y no el permiso. El parametro esta para que el dia que
 * eso deje de ser cierto la firma no cambie, y para que el permiso se lea de la
 * matriz y no de un `if` suelto.
 */
export function canTransition(from: string, to: string, role: string): boolean {
  // Falla cerrado antes que nada: un rol que no esta en la matriz no mueve
  // ordenes, aunque la transicion sea de las validas.
  if (!isRole(role)) return false;
  if (!esEstadoConocido(from) || !esEstadoConocido(to)) return false;
  if (!DESTINOS[from].includes(to)) return false;
  // Anular pasa por la matriz; hoy los dos roles pueden, y si eso cambia
  // cambia en un solo lugar. El resto del avance lo hace quien esta en la caja.
  return to === 'cancelled' ? can(role, 'void-order') : true;
}
