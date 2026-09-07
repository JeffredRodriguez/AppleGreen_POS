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
  number: '42',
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
    expect(centrar('ORDEN 42', 48)).toBe(renglonesDelTicket(ticket)[3]);
  });

  /*
   * LA PALABRA LA PONE EL PAPEL, no `numeroVisible`. Un "42" centrado y solo
   * arriba del ticket se lee como un precio; y si la palabra viviera dentro
   * del numero, la pantalla diria "Orden Orden 42".
   */
  it('el numero no va solo en el papel', () => {
    expect(renglonesDelTicket(ticket)[3]?.trim()).toBe('ORDEN 42');
  });

  /*
   * Los tickets de antes de este cambio tienen "K1-042" guardado adentro de su
   * ticket_document y se reimprimen tal cual: ese fue su numero.
   */
  it('reimprime un numero viejo tal como quedo guardado', () => {
    const viejo = renglonesDelTicket({ ...ticket, number: 'K1-042' });
    expect(viejo[3]?.trim()).toBe('ORDEN K1-042');
  });

  /* ==========================================================================
     LA NOTA DE TODA LA ORDEN.

     Va ARRIBA de los productos porque es lo que aplica a todos: puesta al pie
     se leeria despues de haber armado el pedido, que es tarde. Y no es la nota
     de una linea —esa sigue sangrada debajo de su producto— aunque las dos se
     llamen "nota".
     ========================================================================== */

  it('la nota de la orden va arriba de los productos', () => {
    const con = renglonesDelTicket({ ...ticket, notes: 'sin cebolla en nada' });
    const nota = con.findIndex((r) => r.includes('NOTA: sin cebolla en nada'));
    const primerProducto = con.findIndex((r) => r.includes('Café con leche'));
    expect(nota).toBeGreaterThan(-1);
    expect(nota).toBeLessThan(primerProducto);
  });

  it('sin nota no imprime el renglon', () => {
    expect(renglonesDelTicket(ticket).join(' ')).not.toContain('NOTA:');
  });

  it('una nota en blanco no es una nota', () => {
    expect(renglonesDelTicket({ ...ticket, notes: '   ' }).join(' ')).not.toContain('NOTA:');
  });

  /*
   * NINGUN RENGLON SE PASA DEL ROLLO. La sangria de la continuacion son seis
   * caracteres, y sumarselos a un renglon ya lleno lo cortaria la termica sin
   * avisar. Se prueba con un texto que obliga a envolver tres veces.
   */
  it('una nota larga se envuelve sin pasarse del ancho', () => {
    const larga =
      'sin cebolla en nada y la carne bien cocida por favor, ' +
      'y las papas aparte en otro plato, gracias';
    const con = renglonesDelTicket({ ...ticket, notes: larga });
    for (const renglon of con) expect(renglon.length).toBeLessThanOrEqual(48);
    // Y no se perdio ni una palabra por el camino.
    expect(con.join(' ').replace(/\s+/g, ' ')).toContain('las papas aparte en otro plato');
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
