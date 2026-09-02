import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BrowserWindow, app, shell } from 'electron';
import type { PrintResult, PrinterPort, TicketDocument } from '@agk/core';
import { OPCIONES_DE_PDF, paginaDelTicket } from './paginaDelTicket.js';

/**
 * LA IMPRESORA DE DESARROLLO: el ticket como PDF.
 *
 * Existe para poder mirar HOY el papel que la termica va a escribir cuando
 * llegue (README 5.7). No es una maqueta aparte: pinta los mismos renglones
 * que arma `@agk/core`, en una pagina del ancho del rollo, con una fuente
 * monoespaciada. Lo que se ve en el PDF es lo que va a salir del rollo, salvo
 * la tipografia.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * UNA VENTANA OCULTA, Y UN ARCHIVO EN VEZ DE UN `data:`.
 *
 * `printToPDF` necesita un `webContents` que haya cargado la pagina, asi que
 * hay una ventana — invisible, sin nodeIntegration y sin poder navegar a
 * ningun lado. Se cierra siempre, tambien cuando la conversion falla: una
 * ventana huerfana por cada ticket termina siendo un proceso por cada venta
 * del dia.
 *
 * El HTML va a un ARCHIVO y se carga con `loadFile`. Un `data:` URL larguisimo
 * choca con limites de longitud y con la CSP segun como este configurada la
 * app; un archivo temporal no depende de ninguna de las dos.
 * ────────────────────────────────────────────────────────────────────────────
 */

/** Donde quedan los tickets. Se abre en el explorador cuando hace falta. */
export const carpetaDeTickets = (): string => join(app.getPath('userData'), 'tickets');

/** Un nombre de archivo que no depende de lo que traiga el ticket adentro. */
const nombreDeArchivo = (documento: TicketDocument): string =>
  `${documento.businessDay}-${documento.number}`.replace(/[^A-Za-z0-9-]/g, '_');

export class PdfPreviewPrinter implements PrinterPort {
  readonly name = 'Vista previa PDF';

  /**
   * `abrir` decide si ademas se muestra. En el mostrador de verdad no: abrir un
   * visor de PDF encima de la pantalla de cobro por cada venta seria peor que
   * no imprimir. En desarrollo si, que es para lo que existe.
   */
  constructor(private readonly abrir: boolean = false) {}

  isReady(): Promise<boolean> {
    return Promise.resolve(app.isReady());
  }

  async print(documento: TicketDocument): Promise<PrintResult> {
    let ventana: BrowserWindow | null = null;
    try {
      const carpeta = carpetaDeTickets();
      mkdirSync(carpeta, { recursive: true });

      const base = nombreDeArchivo(documento);
      const html = join(carpeta, `${base}.html`);
      const pdf = join(carpeta, `${base}.pdf`);
      writeFileSync(html, paginaDelTicket(documento), 'utf8');

      ventana = new BrowserWindow({
        show: false,
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
      });
      await ventana.loadFile(html);

      // Las MISMAS opciones que usa el E2E de la salida de F4: una prueba que
      // imprime distinto no prueba nada sobre lo que sale en el mostrador.
      const bytes = await ventana.webContents.printToPDF({ ...OPCIONES_DE_PDF });
      writeFileSync(pdf, bytes);

      if (this.abrir) void shell.openPath(pdf);
      console.log('[impresion] ticket', documento.number, '->', pdf);
      return { ok: true };
    } catch (causa) {
      console.error('[impresion] no se pudo armar el PDF de', documento.number, causa);
      /*
       * REINTENTABLE. Lo que puede fallar aca es el disco —lleno, la carpeta
       * bloqueada por el antivirus, la ventana que no alcanzo a cargar— y todo
       * eso se arregla solo o con una segunda vuelta. Un documento invalido no
       * llega hasta aca: lo valido el schema al crear la orden.
       */
      return { ok: false, retryable: true, reason: 'No se pudo armar el PDF del ticket.' };
    } finally {
      if (ventana !== null && !ventana.isDestroyed()) ventana.destroy();
    }
  }
}
