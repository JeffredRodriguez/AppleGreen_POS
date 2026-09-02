/**
 * EL TICKET, COMO PÁGINA.
 *
 * Lo unico que hace es envolver los renglones que arma `@agk/core` en un HTML
 * que Chromium sepa paginar. La maqueta —donde cae cada monto, cuantas
 * columnas entran, como se sangran las variantes— no esta aca: esta en
 * `aTexto.ts`, y es la misma que va a mandar el ESC/POS cuando llegue el
 * hardware (README 5.7).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * `@page { size: 80mm auto }` Y `preferCSSPageSize`.
 *
 * Un rollo termico no tiene alto: sale el papel que haga falta. Con una pagina
 * de alto fijo, un ticket de tres lineas saldria con veinte centimetros de
 * blanco y uno de veinte lineas saldria partido en dos hojas — que en un rollo
 * significa un corte a la mitad de la cuenta.
 *
 * `auto` le pide a Chromium una pagina tan alta como el contenido, y
 * `preferCSSPageSize: true` es lo que hace que respete el CSS en vez del
 * tamaño que se le pase por parametro.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ES PURA Y NO IMPORTA ELECTRON: se prueba con un `expect` sobre el texto.
 */
import { renglonesDelTicket } from '@agk/core';
import type { TicketDocument } from '@agk/core';

/**
 * LAS OPCIONES DE `printToPDF`, en un solo lugar.
 *
 * Viven aca —y no adentro del adaptador— porque el E2E que demuestra la salida
 * de F4 tiene que generar el PDF con EXACTAMENTE las mismas: una prueba que
 * imprime con otras opciones no prueba nada sobre lo que sale en el mostrador.
 * Y este archivo no importa Electron, asi que se pueden leer desde cualquier
 * lado.
 */
export const OPCIONES_DE_PDF = {
  /* El CSS manda: `@page { size: 80mm auto }` es lo que da una pagina tan alta
     como el ticket, sin blanco de sobra ni cortes a la mitad. */
  preferCSSPageSize: true,
  printBackground: true,
  margins: { top: 0, bottom: 0, left: 0, right: 0 }
} as const;

/** Lo que no se escapa termina siendo HTML: un producto llamado `<b>` lo seria. */
const escapar = (texto: string): string =>
  texto
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

export function paginaDelTicket(doc: TicketDocument): string {
  const renglones = renglonesDelTicket(doc);
  const ancho = `${String(doc.paperWidth)}mm`;

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>${escapar(doc.number)}</title>
<style>
  /* El rollo no tiene alto: sale el papel que haga falta. */
  @page { size: ${ancho} auto; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  pre {
    /* Monoespaciada a la fuerza: los renglones ya vienen alineados por
       CARACTER, y con una proporcional los montos de la derecha bailan. */
    font-family: 'Consolas', 'DejaVu Sans Mono', monospace;
    font-size: 9pt;
    line-height: 1.25;
    margin: 0;
    padding: 4mm 3mm;
    color: #000;
    white-space: pre;
  }
</style>
</head>
<body><pre>${escapar(renglones.join('\n'))}</pre></body>
</html>`;
}
