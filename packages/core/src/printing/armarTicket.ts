/**
 * DEL AGREGADO AL PAPEL.
 *
 * El `TicketDocument` se guarda CON la orden, en `Order.ticket_document`, y la
 * columna es NOT NULL a proposito: reimprimir una orden de hace un mes no puede
 * recalcular precios con el catalogo de hoy (README 5.7). Los precios
 * cambiaron, las promos se editaron, y el papel saldria distinto al que firmo
 * el cliente.
 *
 * Por eso esta funcion RESUELVE TODO: nombres, montos y textos. Nada de ids
 * que alguien tenga que ir a buscar despues.
 *
 * Es pura y vive en `@agk/core` porque el ticket se arma en el proceso
 * principal —que es quien sabe el numero, el dia de negocio y el empleado— pero
 * la cuenta no depende de Electron ni de la base.
 */
import type { CreateOrderPayload } from '../schemas/order.js';
import type { PaperWidth, TicketDocument, TicketLine } from './TicketDocument.js';

/** Como se dice cada cosa en el papel. En español, que es lo que se lee. */
const COMO_SE_LLAMA: Record<string, string> = {
  dine_in: 'Para comer aquí',
  pickup: 'Para llevar',
  delivery: 'Entrega',
  cash: 'Efectivo',
  sinpe: 'SINPE',
  card: 'Tarjeta',
  '2x1': '2x1',
  promo: 'Promoción',
  cortesia: 'Cortesía',
  ajuste: 'Ajuste'
};

const enPalabras = (clave: string): string => COMO_SE_LLAMA[clave] ?? clave;

export interface DatosDelTicket {
  /** El numero visible, ya armado: 'K1-042'. */
  numero: string;
  empleado: string;
  negocio: string;
  local?: string;
  /** Como se llamaba cada producto AL VENDER. Por id de linea. */
  nombresPorLinea: Readonly<Record<string, string>>;
  paperWidth: PaperWidth;
  pie?: string;
}

/**
 * Arma el ticket de una orden.
 *
 * `nombresPorLinea` viene de afuera porque el payload guarda `product_id` y no
 * el nombre: quien toma la orden lo tiene en la pantalla, y buscarlo despues
 * en el catalogo daria el nombre de HOY, que es justo lo que este documento
 * existe para evitar.
 */
export function armarTicket(orden: CreateOrderPayload, datos: DatosDelTicket): TicketDocument {
  const lines: TicketLine[] = orden.items.map((i) => {
    const variantes = i.variantSelection.map((v) => v.name);
    const notas = i.notes;
    return {
      name: datos.nombresPorLinea[i.id] ?? 'Producto',
      qty: i.qty,
      // Lo que valia UNA unidad con sus variantes puestas, ya resuelto: en el
      // papel no se hace ninguna cuenta.
      unitPrice: i.qty === 0 ? 0 : Math.round(i.lineTotal / i.qty),
      lineTotal: i.lineTotal,
      ...(variantes.length === 0 ? {} : { variants: variantes }),
      ...(notas === undefined || notas === '' ? {} : { notes: notas })
    };
  });

  return {
    number: datos.numero,
    issuedAt: orden.createdAt,
    businessDay: orden.businessDay,
    employeeName: datos.empleado,
    ...(orden.customerName === undefined ? {} : { customerName: orden.customerName }),
    // Una nota en blanco no es una nota: se cae acá y no llega al papel, igual
    // que las notas de linea dos bloques mas arriba.
    ...(orden.notes === undefined || orden.notes.trim() === ''
      ? {}
      : { notes: orden.notes.trim() }),
    orderType: enPalabras(orden.orderType),

    businessName: datos.negocio,
    ...(datos.local === undefined ? {} : { businessLocation: datos.local }),

    lines,
    discounts: orden.discounts.map((d) => ({
      reason: enPalabras(d.reason),
      amount: d.amount
    })),
    payments: orden.payments.map((p) => ({
      method: enPalabras(p.method),
      amount: p.amount
    })),

    subtotal: orden.subtotal,
    discountTotal: orden.discountTotal,
    taxTotal: orden.taxTotal,
    total: orden.total,

    paperWidth: datos.paperWidth,
    ...(datos.pie === undefined ? {} : { footer: datos.pie })
  };
}
