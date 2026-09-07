/**
 * EL TICKET, COMO DATOS.
 *
 * Ni HTML ni ESC/POS: una estructura que cualquier adaptador sabe pintar
 * (README 5.7). La impresora todavia no existe y el puerto se construye igual,
 * porque agregarlo despues cuesta reescribir la vista de orden.
 *
 * DOS DECISIONES QUE VIVEN EN ESTE ARCHIVO:
 *
 * 1. El TicketDocument serializado SE GUARDA CON LA ORDEN, en
 *    `Order.ticket_document`. Reimprimir una orden de hace un mes no puede
 *    recalcular precios con el catalogo de hoy — los precios cambiaron, las
 *    promos se editaron, y el papel saldria distinto al que firmo el cliente.
 *    Por eso todo lo que se imprime esta AQUI ADENTRO ya resuelto: nombres,
 *    montos y textos, no ids que haya que ir a buscar.
 *
 * 2. El ancho de papel es parametro del documento, no del adaptador. Se decide
 *    cuando compren la impresora, sin tocar codigo de negocio.
 */
import type { Colones } from '../money.js';

/** 58 u 80 mm. Lo unico que cambia entre los dos es cuantas columnas entran. */
export const PAPER_WIDTHS = [58, 80] as const;
export type PaperWidth = (typeof PAPER_WIDTHS)[number];

export interface TicketLine {
  /** El nombre tal como se vendio, no el id: el producto puede renombrarse. */
  name: string;
  qty: number;
  /** Lo que valia una unidad con sus variantes puestas, ya resuelto. */
  unitPrice: Colones;
  lineTotal: Colones;
  /** 'Extra grande', 'chantilly'. Ya en texto, listas para imprimir. */
  variants?: readonly string[];
  notes?: string;
}

export interface TicketDiscount {
  /** Lo que el cliente pregunta: por que tiene menos. */
  reason: string;
  amount: Colones;
}

export interface TicketPayment {
  method: string;
  amount: Colones;
}

export interface TicketDocument {
  /** El numero visible, ya armado: 'K1-042' (README 7). */
  number: string;
  /** ISO-8601 con Z. El adaptador lo formatea para el papel. */
  issuedAt: string;
  businessDay: string;
  /** Quien la tomo. El rastro tambien va en el papel. */
  employeeName: string;
  customerName?: string;
  orderType: string;
  /**
   * LA NOTA DE TODA LA ORDEN, no la de una linea (esa va en `TicketLine`).
   *
   * Va arriba, con la cabecera y antes de los productos, porque eso es lo que
   * significa: aplica a todo lo que viene abajo. Puesta al final se leeria
   * despues de haber armado el pedido, que es tarde.
   */
  notes?: string;

  businessName: string;
  businessLocation?: string;

  lines: readonly TicketLine[];
  discounts: readonly TicketDiscount[];
  payments: readonly TicketPayment[];

  subtotal: Colones;
  discountTotal: Colones;
  taxTotal: Colones;
  total: Colones;

  paperWidth: PaperWidth;
  /** Aviso al pie: 'Gracias por su compra'. */
  footer?: string;
}
