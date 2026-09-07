/**
 * EL TICKET, RENGLÓN POR RENGLÓN.
 *
 * Una impresora térmica no dibuja: escribe caracteres en una grilla de ancho
 * fijo. 32 columnas en el papel de 58 mm, 48 en el de 80 — y el ancho es
 * parametro del documento, no del adaptador (README 5.7).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE ESTO VIVE EN `@agk/core` Y NO EN EL ADAPTADOR.
 *
 * Porque los dos adaptadores tienen que sacar EL MISMO papel. El
 * `PdfPreviewPrinter` existe para poder mirar hoy lo que la impresora va a
 * escribir cuando llegue; si cada uno maquetara por su cuenta, la vista previa
 * mostraria un ticket que nadie va a imprimir nunca, y el dia que llegue el
 * hardware habria que descubrir de nuevo donde caen los cortes de linea.
 *
 * Con los renglones resueltos aca, el PDF los pinta en una fuente monoespaciada
 * y el ESC/POS los manda tal cual. La maqueta se prueba con `expect`, sin
 * impresora y sin Electron.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { formatearColones } from '../money.js';
import type { PaperWidth, TicketDocument } from './TicketDocument.js';

/** Cuantos caracteres entran a lo ancho. Es lo unico que cambia entre los dos. */
export function columnas(ancho: PaperWidth): number {
  return ancho === 58 ? 32 : 48;
}

/** Corta o rellena hasta el ancho exacto: la grilla no se estira. */
const aMedida = (texto: string, ancho: number): string =>
  texto.length > ancho ? texto.slice(0, ancho) : texto.padEnd(ancho, ' ');

export function centrar(texto: string, ancho: number): string {
  if (texto.length >= ancho) return texto.slice(0, ancho);
  const sobra = ancho - texto.length;
  return ' '.repeat(Math.floor(sobra / 2)) + texto;
}

/**
 * Etiqueta a la izquierda, numero a la derecha, y los puntos suspensivos van
 * en la etiqueta: el monto es lo que no se puede recortar.
 */
export function aDosColumnas(izquierda: string, derecha: string, ancho: number): string {
  const espacio = Math.max(0, ancho - derecha.length - 1);
  return `${aMedida(izquierda, espacio)} ${derecha}`;
}

/** Parte un texto largo en renglones sin cortar palabras por la mitad. */
export function envolver(texto: string, ancho: number): string[] {
  const palabras = texto.split(/\s+/).filter((p) => p !== '');
  if (palabras.length === 0) return [];

  const renglones: string[] = [];
  let actual = '';
  for (const palabra of palabras) {
    // Una palabra mas larga que el papel se parte: es eso o perderla.
    if (palabra.length > ancho) {
      if (actual !== '') renglones.push(actual);
      actual = '';
      for (let i = 0; i < palabra.length; i += ancho) renglones.push(palabra.slice(i, i + ancho));
      continue;
    }
    const conEsta = actual === '' ? palabra : `${actual} ${palabra}`;
    if (conEsta.length > ancho) {
      renglones.push(actual);
      actual = palabra;
    } else {
      actual = conEsta;
    }
  }
  if (actual !== '') renglones.push(actual);
  return renglones;
}

/** La hora, para el papel. Sin segundos: en un ticket no sirven de nada. */
function hora(iso: string): string {
  const cuando = new Date(iso);
  if (Number.isNaN(cuando.getTime())) return iso;
  const dd = String(cuando.getDate()).padStart(2, '0');
  const mm = String(cuando.getMonth() + 1).padStart(2, '0');
  const hh = String(cuando.getHours()).padStart(2, '0');
  const mi = String(cuando.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${mi}`;
}

/**
 * EL TICKET ENTERO.
 *
 * El orden no es decorativo: arriba el numero —que es lo que se lee en voz
 * alta y lo que el cliente busca cuando vuelve a preguntar—, despues lo que se
 * lleva, y abajo lo que pago. Un ticket se mira de arriba hacia abajo una sola
 * vez.
 */
export function renglonesDelTicket(doc: TicketDocument): string[] {
  const ancho = columnas(doc.paperWidth);
  const raya = '-'.repeat(ancho);
  const fuera: string[] = [];

  fuera.push(centrar(doc.businessName, ancho));
  if (doc.businessLocation !== undefined) fuera.push(centrar(doc.businessLocation, ancho));
  fuera.push('');
  // LA PALABRA VA ACA Y NO EN EL NUMERO. `numeroVisible` devuelve "42" pelado
  // porque es lo que se dice en voz alta; centrado y solo en un papel, "42"
  // no se lee como el numero de la orden sino como un precio.
  //
  // Los tickets VIEJOS traen "K1-042" guardado en su ticket_document y siguen
  // reimprimiendose tal cual: "ORDEN K1-042". Es correcto — ese fue su numero.
  fuera.push(centrar(`ORDEN ${doc.number}`, ancho));
  fuera.push(aDosColumnas(hora(doc.issuedAt), doc.orderType, ancho));
  fuera.push(aDosColumnas(`Atendió: ${doc.employeeName}`, '', ancho).trimEnd());
  if (doc.customerName !== undefined) fuera.push(`Cliente: ${doc.customerName}`);

  /* LA NOTA DE LA ORDEN, ARRIBA DE LOS PRODUCTOS.
     Es lo que aplica a todo lo de abajo —"sin cebolla en nada", "para las
     3pm"— y por eso se lee antes. Con su propia raya: pegada a "Cliente:" se
     confundiria con un dato mas de la cabecera, y eso es justo lo que no es.
     Se envuelve al ancho del rollo, sangrando la continuacion, para que un
     texto largo no se corte en la mitad de una palabra. */
  if (doc.notes !== undefined && doc.notes.trim() !== '') {
    fuera.push(raya);
    // Se envuelve a `ancho - 6` y NO a `ancho`: la sangria de la continuacion
    // son seis caracteres, y sumarselos a un renglon ya lleno lo pasaria del
    // rollo — la termica lo cortaria sin avisar.
    const renglones = envolver(`NOTA: ${doc.notes.trim()}`, ancho - 6);
    for (const [i, renglon] of renglones.entries()) {
      fuera.push(i === 0 ? renglon : `      ${renglon}`);
    }
  }

  fuera.push(raya);

  for (const linea of doc.lines) {
    fuera.push(
      aDosColumnas(`${String(linea.qty)} x ${linea.name}`, formatearColones(linea.lineTotal), ancho)
    );
    // Las variantes y la nota van sangradas: son de la linea de arriba, y sin
    // la sangria se leen como otro producto.
    for (const variante of linea.variants ?? []) {
      for (const renglon of envolver(variante, ancho - 2)) fuera.push(`  ${renglon}`);
    }
    if (linea.notes !== undefined) {
      for (const renglon of envolver(linea.notes, ancho - 2)) fuera.push(`  ${renglon}`);
    }
  }

  fuera.push(raya);
  fuera.push(aDosColumnas('Subtotal', formatearColones(doc.subtotal), ancho));
  for (const descuento of doc.discounts) {
    fuera.push(aDosColumnas(descuento.reason, `-${formatearColones(descuento.amount)}`, ancho));
  }
  fuera.push(aDosColumnas('TOTAL', formatearColones(doc.total), ancho));
  fuera.push('');

  for (const pago of doc.payments) {
    fuera.push(aDosColumnas(pago.method, formatearColones(pago.amount), ancho));
  }

  if (doc.footer !== undefined) {
    fuera.push('');
    for (const renglon of envolver(doc.footer, ancho)) fuera.push(centrar(renglon, ancho));
  }

  return fuera;
}

/** El mismo ticket, como un solo texto. Lo que manda el adaptador. */
export const textoDelTicket = (doc: TicketDocument): string =>
  renglonesDelTicket(doc).join('\n');
