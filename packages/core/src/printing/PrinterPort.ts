/**
 * EL PUERTO DE IMPRESION.
 *
 * La interface que implementan los adaptadores del main (README 5.7):
 *
 *   electron/printing/NoopPrinter.ts        hoy: registra y descarta
 *   electron/printing/PdfPreviewPrinter.ts  hoy: ver el ticket en desarrollo
 *   electron/printing/EscPosPrinter.ts      cuando llegue el hardware
 *
 * El dominio conoce ESTA interface y ninguna impresora concreta. Es lo que
 * permite que el hardware se compre despues sin tocar codigo de negocio.
 *
 * La impresora se elige en Ajustes, nunca hardcodeada: `NoopPrinter` queda
 * activo mientras no haya ninguna configurada.
 */
import type { TicketDocument } from './TicketDocument.js';

/**
 * Por que un resultado y no una excepcion: una impresora apagada NO es un
 * ticket perdido (README 5.7). La cola necesita distinguir "reintentar en un
 * minuto" de "esto no va a funcionar nunca", y una excepcion suelta obliga a
 * adivinar cual de las dos es leyendo un mensaje.
 */
export type PrintResult =
  | { ok: true }
  /** El papel, el cable, la impresora apagada. Vuelve a la cola. */
  | { ok: false; retryable: true; reason: string }
  /** Un documento invalido, un driver que no existe. Va al buzon, no al bucle. */
  | { ok: false; retryable: false; reason: string };

export interface PrinterPort {
  /** Como se llama en Ajustes: 'Sin impresora', 'Vista previa PDF', 'EPSON TM-T20'. */
  readonly name: string;

  /**
   * Si el adaptador esta en condiciones de imprimir AHORA. Se consulta antes de
   * encolar para poder avisar en el mostrador, no despues.
   */
  isReady(): Promise<boolean>;

  print(documento: TicketDocument): Promise<PrintResult>;
}
