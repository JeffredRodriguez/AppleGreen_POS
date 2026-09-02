import { textoDelTicket } from '@agk/core';
import type { PrintResult, PrinterPort, TicketDocument } from '@agk/core';

/**
 * LA IMPRESORA QUE NO IMPRIME.
 *
 * Es la que queda activa mientras el negocio no tenga ninguna configurada
 * (README 5.7), y no es un adaptador de mentira: es el estado REAL del sistema
 * hoy. La impresora no existe todavia y el mostrador tiene que poder vender
 * igual.
 *
 * Registra el ticket en el log en vez de tirarlo en silencio. Un cobro sin
 * papel no es un error, pero tampoco es un no-evento: cuando alguien pregunte
 * "¿por qué no salió el ticket de la orden K1-042?", la respuesta tiene que
 * estar escrita en alguna parte.
 */
export class NoopPrinter implements PrinterPort {
  readonly name = 'Sin impresora';

  /** Siempre lista: no hay nada que pueda fallar. */
  isReady(): Promise<boolean> {
    return Promise.resolve(true);
  }

  print(documento: TicketDocument): Promise<PrintResult> {
    console.log(
      `[impresion] sin impresora configurada; el ticket ${documento.number} no se imprimio:\n` +
        textoDelTicket(documento)
    );
    return Promise.resolve({ ok: true });
  }
}
