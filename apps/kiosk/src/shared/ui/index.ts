// Componentes de negocio usados por DOS o mas rebanadas.
// Un componente sube aca solo cuando eso ya paso (README 3).
export { PagoDeLaOrden, METODOS, comoSeLlama } from './PagoDeLaOrden.js';
export type { Metodo, PagoDeLaOrdenProps, ResultadoDelCobro } from './PagoDeLaOrden.js';

export { Confirmacion, Dialogo } from './Dialogo.js';
export type { ConfirmacionProps, DialogoProps } from './Dialogo.js';

export { QuienLoHizo } from './QuienLoHizo.js';
export type { QuienLoHizoProps } from './QuienLoHizo.js';
