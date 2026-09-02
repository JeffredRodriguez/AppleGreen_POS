import { describe, expect, it } from 'vitest';
import { formatearColones } from '../money.js';
import { aDosColumnas, centrar, columnas, envolver, renglonesDelTicket } from './aTexto.js';
import type { TicketDocument } from './TicketDocument.js';

/**
 * LA MAQUETA DEL PAPEL (TESTING capa 1).
 *
 * Se prueba aca y no mirando un PDF porque los dos adaptadores —la vista previa
 * de hoy y el ESC/POS de cuando llegue el hardware— tienen que sacar el MISMO
 * papel. Si cada uno maquetara por su cuenta, la vista previa mostraria un
 * ticket que nadie va a imprimir nunca.
 */

const ticket: TicketDocument = {
  number: 'K1-042',
  issuedAt: '2026-09-02T18:30:00.000Z',
  businessDay: '2026-09-02',
  employeeName: 'Jafet',
  orderType: 'Para llevar',
  businessName: 'Apple Green',
  businessLocation: 'Bagaces',
  lines: [
    {
      name: 'Café con leche',
      qty: 2,
      unitPrice: 2400,
      lineTotal: 4800,
      variants: ['Grande', 'Leche de almendra'],
      notes: 'sin azúcar'
    }
  ],
  discounts: [{ reason: '2x1', amount: 2400 }],
  payments: [
    { method: 'Efectivo', amount: 1000 },
    { method: 'SINPE', amount: 1400 }
  ],
  subtotal: 4800,
  discountTotal: 2400,
  taxTotal: 0,
  total: 2400,
  paperWidth: 80,
  footer: '¡Gracias por su compra!'
};

describe('el ancho del papel', () => {
  it('58 mm son 32 columnas y 80 mm son 48', () => {
    expect(columnas(58)).toBe(32);
    expect(columnas(80)).toBe(48);
  });

  /** La grilla no se estira: un renglon de mas ancho corre el monto de lugar. */
  it('ningun renglon pasa del ancho del papel', () => {
    for (const ancho of [58, 80] as const) {
      const renglones = renglonesDelTicket({ ...ticket, paperWidth: ancho });
      for (const renglon of renglones) expect(renglon.length).toBeLessThanOrEqual(columnas(ancho));
    }
  });
});

describe('las dos columnas', () => {
  it('el monto queda pegado a la derecha', () => {
    const renglon = aDosColumnas('Total', '₡2 400', 20);
    expect(renglon).toHaveLength(20);
    expect(renglon.endsWith('₡2 400')).toBe(true);
  });

  /**
   * SE RECORTA LA ETIQUETA, NUNCA EL MONTO. Un nombre de producto cortado se
   * entiende igual; un monto cortado es otro precio.
   */
  it('con una etiqueta larguisima el monto sigue entero', () => {
    const renglon = aDosColumnas('Casado con pollo, ensalada y plátano maduro', '₡4 500', 20);
    expect(renglon).toHaveLength(20);
    expect(renglon.endsWith('₡4 500')).toBe(true);
  });
});

describe('envolver', () => {
  it('parte por palabras, sin cortarlas', () => {
    expect(envolver('sin azúcar y con hielo aparte', 12)).toEqual([
      'sin azúcar y',
      'con hielo',
      'aparte'
    ]);
  });

  /** Una palabra mas larga que el papel se parte: es eso o perderla. */
  it('una palabra que no cabe se parte', () => {
    expect(envolver('supercalifragilistico', 8)).toEqual(['supercal', 'ifragili', 'stico']);
  });

  it('un texto vacio no produce renglones', () => {
    expect(envolver('   ', 10)).toEqual([]);
  });
});

describe('el ticket entero', () => {
  const papel = renglonesDelTicket(ticket).join('\n');

  it('el numero va arriba, que es lo que se lee en voz alta', () => {
    expect(centrar('K1-042', 48)).toBe(renglonesDelTicket(ticket)[3]);
  });

  it('lleva lo que se vendio, con sus variantes sangradas', () => {
    expect(papel).toContain('2 x Café con leche');
    expect(papel).toContain('  Grande');
    expect(papel).toContain('  sin azúcar');
  });

  /*
   * Los montos se arman con `formatearColones` y no se escriben a mano: el
   * separador de miles de es-CR es un espacio DURO, y un literal con el espacio
   * normal no coincide aunque en la pantalla se vea igual.
   */
  it('el descuento se ve, y el total es el de despues del descuento', () => {
    expect(papel).toContain(`-${formatearColones(2400)}`);
    expect(papel).toContain(aDosColumnas('TOTAL', formatearColones(2400), 48));
  });

  /** El pago dividido de la salida de F4, en el papel. */
  it('los dos pagos salen por separado', () => {
    expect(papel).toContain(aDosColumnas('Efectivo', formatearColones(1000), 48));
    expect(papel).toContain(aDosColumnas('SINPE', formatearColones(1400), 48));
  });

  it('sin pie y sin local no se rompe', () => {
    const pelado = { ...ticket };
    delete pelado.footer;
    delete pelado.businessLocation;
    expect(() => renglonesDelTicket(pelado)).not.toThrow();
  });
});
