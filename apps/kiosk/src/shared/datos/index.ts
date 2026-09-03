// La capa reactiva sobre IPC del README 5.2, del lado de la pantalla.
// Es infraestructura compartida: la usan Productos hoy, Tomar Orden y Caja
// despues. Por eso vive en shared/ y no adentro de una rebanada.
export {
  NOMBRES_DE_CONSULTA,
  UN_NUMERO,
  abrirLosTickets,
  elegirImpresora,
  escribir,
  estadoDeImpresion,
  reimprimir,
  subirFoto,
  urlDeFoto,
  useConsulta
} from './puente.js';
export type {
  Consulta,
  EstadoDeImpresion,
  NombreDeConsulta,
  ResultadoDeEscritura,
  ResultadoDeFoto
} from './puente.js';
