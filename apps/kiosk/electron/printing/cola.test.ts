import { describe, expect, it } from 'vitest';
import type { PrintResult, PrinterPort, TicketDocument } from '@agk/core';
import { ColaDeImpresion, esperaDelIntento } from './cola.js';

/**
 * LA COLA DE IMPRESION (TESTING capa 3).
 *
 * Lo que protege es una frase del README 5.7: "impresora apagada ≠ ticket
 * perdido". Un error aca no se ve como un error — se ve como una venta sin
 * comprobante, y de esas nadie se entera hasta que el cliente vuelve.
 */

const ticket = (number: string): TicketDocument => ({
  number,
  issuedAt: '2026-09-02T18:30:00.000Z',
  businessDay: '2026-09-02',
  employeeName: 'Jafet',
  orderType: 'Para llevar',
  businessName: 'Apple Green',
  lines: [],
  discounts: [],
  payments: [],
  subtotal: 0,
  discountTotal: 0,
  taxTotal: 0,
  total: 0,
  paperWidth: 80
});

/** Una impresora que contesta lo que se le diga, y anota lo que le llego. */
function impresoraFalsa(respuestas: PrintResult[]): PrinterPort & { salio: string[] } {
  const salio: string[] = [];
  let i = 0;
  return {
    name: 'Falsa',
    salio,
    isReady: () => Promise.resolve(true),
    print: (documento) => {
      salio.push(documento.number);
      const r = respuestas[Math.min(i, respuestas.length - 1)] ?? { ok: true };
      i += 1;
      return Promise.resolve(r);
    }
  };
}

const yaMismo = (): Promise<void> => Promise.resolve();

/** Deja correr las promesas pendientes sin esperar tiempo de verdad. */
const dejarCorrer = async (vueltas = 40): Promise<void> => {
  for (let i = 0; i < vueltas; i += 1) await Promise.resolve();
};

describe('la espera entre intentos', () => {
  it('crece, porque poner papel toma su tiempo', () => {
    expect(esperaDelIntento(1)).toBe(2000);
    expect(esperaDelIntento(2)).toBe(4000);
    expect(esperaDelIntento(3)).toBe(8000);
  });

  it('tiene tope: tampoco tiene sentido esperar media hora', () => {
    expect(esperaDelIntento(20)).toBe(30_000);
  });
});

describe('la cola', () => {
  it('imprime lo que se le encola', async () => {
    const puerto = impresoraFalsa([{ ok: true }]);
    const cola = new ColaDeImpresion(puerto, { dormir: yaMismo });

    cola.encolar(ticket('K1-001'));
    await dejarCorrer();

    expect(puerto.salio).toEqual(['K1-001']);
    expect(cola.cuantosEsperan).toBe(0);
  });

  /** Dos a la vez en una impresora de rollo salen entrelazados. */
  it('procesa de a uno y en orden', async () => {
    const puerto = impresoraFalsa([{ ok: true }]);
    const cola = new ColaDeImpresion(puerto, { dormir: yaMismo });

    cola.encolar(ticket('K1-001'));
    cola.encolar(ticket('K1-002'));
    cola.encolar(ticket('K1-003'));
    await dejarCorrer();

    expect(puerto.salio).toEqual(['K1-001', 'K1-002', 'K1-003']);
  });

  /** LA RAZON DE EXISTIR DE LA COLA: la impresora sin papel vuelve a intentar. */
  it('reintenta lo que puede volver a funcionar', async () => {
    const puerto = impresoraFalsa([
      { ok: false, retryable: true, reason: 'sin papel' },
      { ok: false, retryable: true, reason: 'sin papel' },
      { ok: true }
    ]);
    const cola = new ColaDeImpresion(puerto, { dormir: yaMismo });

    cola.encolar(ticket('K1-001'));
    await dejarCorrer();

    expect(puerto.salio).toEqual(['K1-001', 'K1-001', 'K1-001']);
    expect(cola.cuantosEsperan).toBe(0);
  });

  /** Un driver que no existe no va a existir en el segundo intento tampoco. */
  it('lo que no va a funcionar nunca no se reintenta', async () => {
    const puerto = impresoraFalsa([{ ok: false, retryable: false, reason: 'no hay driver' }]);
    const cola = new ColaDeImpresion(puerto, { dormir: yaMismo });

    cola.encolar(ticket('K1-001'));
    await dejarCorrer();

    expect(puerto.salio).toHaveLength(1);
  });

  it('se rinde despues del maximo, y no se queda trabada', async () => {
    const puerto = impresoraFalsa([{ ok: false, retryable: true, reason: 'sin papel' }]);
    const cola = new ColaDeImpresion(puerto, { dormir: yaMismo, maxIntentos: 3 });

    cola.encolar(ticket('K1-001'));
    cola.encolar(ticket('K1-002'));
    await dejarCorrer();

    expect(puerto.salio.filter((n) => n === 'K1-001')).toHaveLength(3);
    // Y la que venia atras igual se intento: una que falla no bloquea el resto.
    expect(puerto.salio).toContain('K1-002');
  });

  /**
   * Un adaptador que LANZA dejaria de imprimir todo lo que venga detras, no
   * solo su propio ticket.
   */
  it('una excepcion del adaptador no tumba la cola', async () => {
    const salio: string[] = [];
    let primera = true;
    const puerto: PrinterPort = {
      name: 'Explosiva',
      isReady: () => Promise.resolve(true),
      print: (documento) => {
        salio.push(documento.number);
        if (primera) {
          primera = false;
          throw new Error('boom');
        }
        return Promise.resolve({ ok: true });
      }
    };

    const cola = new ColaDeImpresion(puerto, { dormir: yaMismo });
    cola.encolar(ticket('K1-001'));
    await dejarCorrer();

    expect(salio).toEqual(['K1-001', 'K1-001']);
  });

  /** Se elige en Ajustes: lo que ya esperaba tiene que salir por la nueva. */
  it('cambiar de impresora no vacia la cola', async () => {
    const rota = impresoraFalsa([{ ok: false, retryable: true, reason: 'sin papel' }]);
    const buena = impresoraFalsa([{ ok: true }]);
    const cola = new ColaDeImpresion(rota, { dormir: yaMismo, maxIntentos: 100 });

    cola.encolar(ticket('K1-001'));
    await dejarCorrer(6);
    cola.usar(buena);
    await dejarCorrer();

    expect(buena.salio).toEqual(['K1-001']);
    expect(cola.impresora).toBe('Falsa');
  });
});
