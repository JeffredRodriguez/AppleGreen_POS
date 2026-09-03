// UNICA puerta publica de la rebanada (README 3, regla 3).
// `Tablero` se exporta para el banco, que lo dibuja con datos de muestra sin
// levantar Electron — la misma costura que `Mostrador`, `Caja` y `Reportes`.
export { ElTablero } from './ElTablero.js';
export { Tablero } from './Tablero.js';
export type { TableroProps } from './Tablero.js';
