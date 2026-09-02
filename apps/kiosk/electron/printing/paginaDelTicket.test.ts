import { describe, expect, it } from 'vitest';
import type { TicketDocument } from '@agk/core';
import { OPCIONES_DE_PDF, paginaDelTicket } from './paginaDelTicket.js';

/**
 * LA PÁGINA DEL TICKET (TESTING capa 3).
 *
 * Es pura y no importa Electron a propósito: lo único que decide —cómo se le
 * pide a Chromium una página del ancho del rollo y tan alta como el contenido—
 * se puede mirar sin levantar nada.
 */

const ticket = (cambios: Partial<TicketDocument> = {}): TicketDocument => ({
  number: 'K1-042',
  issuedAt: '2026-09-02T18:30:00.000Z',
  businessDay: '2026-09-02',
  employeeName: 'Jafet',
  orderType: 'Para llevar',
  businessName: 'Apple Green',
  lines: [{ name: 'Café', qty: 1, unitPrice: 1500, lineTotal: 1500 }],
  discounts: [],
  payments: [{ method: 'Efectivo', amount: 1500 }],
  subtotal: 1500,
  discountTotal: 0,
  taxTotal: 0,
  total: 1500,
  paperWidth: 80,
  ...cambios
});

describe('la página del ticket', () => {
  /**
   * UN ROLLO NO TIENE ALTO. Con una página fija, un ticket corto sale con
   * veinte centímetros de blanco y uno largo sale partido en dos — que en un
   * rollo es un corte a la mitad de la cuenta.
   */
  it('pide una página del ancho del rollo y tan alta como haga falta', () => {
    expect(paginaDelTicket(ticket())).toContain('@page { size: 80mm auto; margin: 0; }');
    expect(paginaDelTicket(ticket({ paperWidth: 58 }))).toContain('@page { size: 58mm auto');
  });

  it('respeta el CSS en vez del tamaño que se le pase por parámetro', () => {
    expect(OPCIONES_DE_PDF.preferCSSPageSize).toBe(true);
  });

  /**
   * Los renglones ya vienen alineados por CARÁCTER: con una fuente proporcional
   * los montos de la derecha bailan y la columna deja de existir.
   */
  it('pinta en monoespaciada y respeta los espacios', () => {
    const pagina = paginaDelTicket(ticket());
    expect(pagina).toContain('monospace');
    expect(pagina).toContain('white-space: pre');
  });

  /** Un producto llamado `<b>` no puede convertirse en negrita. */
  it('escapa lo que viene del catálogo', () => {
    const pagina = paginaDelTicket(
      ticket({ lines: [{ name: '<b>Café</b>', qty: 1, unitPrice: 1500, lineTotal: 1500 }] })
    );
    expect(pagina).toContain('&lt;b&gt;Café&lt;/b&gt;');
    expect(pagina).not.toContain('<b>Café');
  });

  it('lleva el número en el título, que es el nombre del archivo', () => {
    expect(paginaDelTicket(ticket())).toContain('<title>K1-042</title>');
  });
});
