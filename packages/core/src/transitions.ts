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

export const ORDER_STATUSES = [
  'pending',
  'preparing',
  'ready',
  'delivered',
  'cancelled'
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * LOS CUATRO ESTADOS VIVOS SE MUEVEN LIBREMENTE ENTRE SI.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ANTES ERA UN CAMINO DE UNA SOLA MANO, Y ESTABA MAL.
 *
 * `pending → preparing → ready → delivered`, sin vuelta atras. La idea era que
 * los estados cuentan lo que paso y lo que paso no se deshace.
 *
 * Usandolo se ve el problema: quien toca "Empezar" en la orden equivocada
 * —dos tarjetas seguidas, un mostrador lleno— no tenia NINGUNA forma de
 * arreglarlo. La orden quedaba en preparacion para siempre, o habia que
 * anularla: contarla como una perdida y devolver la plata por un toque de mas.
 * El tablero empujaba a mentir el rastro o a mentir la caja.
 *
 * Moverse entre los cuatro no cuesta nada: son estados de COCINA, no de
 * dinero. Nadie cobra ni devuelve por pasar de "lista" a "en preparacion", y
 * el historial guarda las dos vueltas — que es mas honesto que un camino
 * perfecto que nadie pudo corregir.
 *
 * `cancelled` SIGUE SIENDO EL FINAL. No es una inconsistencia:
 *
 *   - anular MUEVE PLATA. Sale un `payout` del cajon (5.12), y volver atras
 *     tendria que volver a cobrar — una operacion que no existe y que ninguna
 *     pantalla deberia poder hacer de un toque.
 *   - es la unica que esta tabla tiene que hacer IMPOSIBLE: un evento de sync
 *     atrasado con un `preparing` emitido antes de la anulacion reviviria una
 *     orden anulada, y nadie entenderia por que reaparecio en el tablero.
 *
 * O sea que lo que se abre es el movimiento sin consecuencias, y lo que se
 * cierra con llave sigue cerrado.
 * ────────────────────────────────────────────────────────────────────────────
 */
const VIVOS = ['pending', 'preparing', 'ready', 'delivered'] as const;

/** Cualquiera de los vivos, menos uno mismo, mas anular. */
const desdeUnVivo = (estado: OrderStatus): readonly OrderStatus[] => [
  ...VIVOS.filter((v) => v !== estado),
  'cancelled'
];

const DESTINOS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: desdeUnVivo('pending'),
  preparing: desdeUnVivo('preparing'),
  ready: desdeUnVivo('ready'),
  delivered: desdeUnVivo('delivered'),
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
