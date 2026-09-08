// La rebanada de Órdenes: el tablero del día, las cuentas abiertas, sus
// estados y la anulación.
// Se entra por acá y por ningún otro lado (regla 'feature-solo-por-su-index').
export { Ordenes } from './Ordenes.js';
export { TableroDeOrdenes } from './TableroDeOrdenes.js';
export type { TableroDeOrdenesProps } from './TableroDeOrdenes.js';
// El encabezado es de la VISTA y no del tablero: va arriba de las cuentas.
export { EncabezadoDeOrdenes } from './EncabezadoDeOrdenes.js';
// El recorrido sin su consulta: es lo que el banco puede dibujar.
export { Recorrido } from './HistorialDeLaOrden.js';
export { LasCuentas } from './LasCuentas.js';
export type { LasCuentasProps } from './LasCuentas.js';
