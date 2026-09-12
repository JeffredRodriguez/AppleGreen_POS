// UNICA puerta publica de la rebanada (README 3, regla 3).
//
// `Recordatorios` se exporta para el banco, que la dibuja con datos de muestra
// sin levantar Electron. Y las cuentas de `avisos.ts` salen a la luz porque las
// necesita el CROMO: la insignia de la barra lateral y los avisos que flotan
// sobre las ocho pantallas son del shell, no de esta vista — una vista dibuja
// contenido, nunca cromo.
export { LosRecordatorios } from './LosRecordatorios.js';
export type { LosRecordatoriosProps } from './LosRecordatorios.js';
export { Recordatorios } from './Recordatorios.js';
export type { RecordatoriosProps } from './Recordatorios.js';

export {
  AVISOS,
  armarLaLista,
  avisosCumplidos,
  comoFalta,
  diasQueFaltan,
  estaVencido,
  laInsignia,
  loQueFaltaAvisar,
  urgencia
} from './avisos.js';
export type { AvisoPendiente, LaLista, Urgencia } from './avisos.js';
