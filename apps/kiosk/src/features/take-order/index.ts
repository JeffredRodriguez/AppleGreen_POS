// UNICA puerta publica de la rebanada (README 3, regla 3).
// `Mostrador` se exporta para el banco, que lo dibuja con datos de muestra sin
// levantar Electron — la misma costura que `ListaDeCatalogo` en Productos.
export { TomarOrden } from './TomarOrden.js';
export { Mostrador } from './Mostrador.js';
export { Cobrada } from './Cobrada.js';
export type { CobradaProps } from './Cobrada.js';
export type { MostradorProps } from './Mostrador.js';
export type { PagoDelCobro, ResultadoDelCobro } from './carrito.js';
