import type { PrintResult, PrinterPort, TicketDocument } from '@agk/core';

/**
 * LA COLA DE IMPRESIÓN.
 *
 * README 5.7: **impresora apagada ≠ ticket perdido**. Sin cola, un cobro con la
 * termica sin papel pierde el ticket y lo unico que queda es volver a cobrar —
 * que es exactamente lo que no se puede hacer.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * DE A UNO Y EN ORDEN.
 *
 * Dos tickets al mismo tiempo en una impresora de rollo salen entrelazados. La
 * cola procesa en serie: mientras hay una impresion andando, las que llegan se
 * apilan.
 *
 * Y COBRAR NO ESPERA AL PAPEL. `encolar` devuelve al instante; la venta ya se
 * escribio y la orden ya tiene su numero. Que el ticket tarde diez segundos en
 * salir no puede tener a alguien parado frente a la caja.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LO QUE SE REINTENTA Y LO QUE NO.
 *
 * El puerto distingue las dos cosas a proposito (`PrinterPort`): el papel, el
 * cable y la impresora apagada vuelven a la cola; un documento invalido o un
 * driver que no existe no van a funcionar nunca, y reintentarlos es un bucle.
 *
 * Despues de `MAX_INTENTOS` se rinde y lo dice fuerte en el log. NO se pierde
 * nada: el `TicketDocument` esta guardado con la orden (README 5.7), asi que
 * el tablero de ordenes puede volver a mandarlo cuando el papel vuelva.
 * ────────────────────────────────────────────────────────────────────────────
 */

export const MAX_INTENTOS = 5;

/**
 * Cuanto esperar antes del proximo intento.
 *
 * Crece porque las fallas de impresora no se arreglan en un segundo: alguien
 * tiene que poner papel. Con un tope, porque tampoco tiene sentido esperar
 * media hora cuando ya lo pusieron.
 */
export function esperaDelIntento(intento: number, base = 2000, tope = 30_000): number {
  return Math.min(tope, base * 2 ** Math.max(0, intento - 1));
}

interface EnLaCola {
  documento: TicketDocument;
  intentos: number;
}

export interface OpcionesDeCola {
  /** Se inyecta en los tests para no esperar de verdad. */
  dormir?: (ms: number) => Promise<void>;
  maxIntentos?: number;
}

const dormirDeVerdad = (ms: number): Promise<void> =>
  new Promise((listo) => setTimeout(listo, ms));

export class ColaDeImpresion {
  private readonly pendientes: EnLaCola[] = [];
  private andando = false;
  private readonly dormir: (ms: number) => Promise<void>;
  private readonly maxIntentos: number;

  constructor(
    private puerto: PrinterPort,
    opciones: OpcionesDeCola = {}
  ) {
    this.dormir = opciones.dormir ?? dormirDeVerdad;
    this.maxIntentos = opciones.maxIntentos ?? MAX_INTENTOS;
  }

  /**
   * Cambiar de impresora no vacia la cola.
   *
   * Se elige en Ajustes (README 5.7), y lo que ya estaba esperando tiene que
   * salir por la nueva. Vaciarla seria perder tickets al configurar.
   */
  usar(puerto: PrinterPort): void {
    this.puerto = puerto;
  }

  get impresora(): string {
    return this.puerto.name;
  }

  /** Cuantos esperan. Para poder mostrarlo en Ajustes. */
  get cuantosEsperan(): number {
    return this.pendientes.length;
  }

  /** Devuelve al instante: el mostrador no espera al papel. */
  encolar(documento: TicketDocument): void {
    this.pendientes.push({ documento, intentos: 0 });
    void this.vaciar();
  }

  private async vaciar(): Promise<void> {
    if (this.andando) return;
    this.andando = true;
    try {
      while (this.pendientes.length > 0) {
        const trabajo = this.pendientes[0];
        if (trabajo === undefined) break;

        trabajo.intentos += 1;
        const resultado = await this.intentar(trabajo.documento);

        if (resultado.ok) {
          this.pendientes.shift();
          continue;
        }

        if (!resultado.retryable) {
          console.error(
            `[impresion] el ticket ${trabajo.documento.number} no se puede imprimir: ${resultado.reason}`
          );
          this.pendientes.shift();
          continue;
        }

        if (trabajo.intentos >= this.maxIntentos) {
          console.error(
            `[impresion] se agotaron los intentos con el ticket ${trabajo.documento.number} ` +
              `(${resultado.reason}). Sigue guardado con la orden: se puede reimprimir desde Órdenes.`
          );
          this.pendientes.shift();
          continue;
        }

        await this.dormir(esperaDelIntento(trabajo.intentos));
      }
    } finally {
      this.andando = false;
    }
  }

  /**
   * Una excepcion del adaptador se trata como falla reintentable en vez de
   * tumbar la cola: un adaptador que lanza deja de imprimir TODO lo que venga
   * detras, no solo su propio ticket.
   */
  private async intentar(documento: TicketDocument): Promise<PrintResult> {
    try {
      return await this.puerto.print(documento);
    } catch (causa) {
      console.error('[impresion] el adaptador lanzo', causa);
      return { ok: false, retryable: true, reason: 'la impresora falló sin decir por qué' };
    }
  }
}
