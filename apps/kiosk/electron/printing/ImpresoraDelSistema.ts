import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BrowserWindow, app } from 'electron';
import type { PrintResult, PrinterPort, TicketDocument } from '@agk/core';
import { paginaDelTicket } from './paginaDelTicket.js';
import { carpetaDeTickets } from './PdfPreviewPrinter.js';

/**
 * IMPRIMIR EN LA IMPRESORA QUE HAYA, SIN PREGUNTAR NADA.
 *
 * Es el adaptador que faltaba entre "no imprimir" y "abrir un PDF": manda el
 * ticket a una impresora del sistema —la térmica cuando la conecten, la de
 * oficina mientras tanto— con `silent: true`, o sea sin el diálogo de Windows.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE ESTO Y NO EL VISOR DE PDF.
 *
 * Abrir un PDF encima de la pantalla de cobro por cada venta es peor que no
 * imprimir: tapa el mostrador, hay que cerrarlo a mano, y en una fila de tres
 * personas eso son tres ventanas. El papel se imprime o no se imprime; lo que
 * no hace es interrumpir.
 *
 * Y el diálogo de impresión tampoco: `silent: true` es obligatorio acá. Un
 * cuadro de "elegir impresora" por venta es exactamente el mismo problema.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ESC/POS —el adaptador de verdad para una térmica— sigue siendo de F6 (README
 * 5.7). Esto imprime el MISMO HTML que ya arma el PDF, así que el papel sale
 * con el ancho del rollo; lo que ESC/POS agrega es cortar, abrir el cajón y no
 * depender del driver de Windows.
 */
export class ImpresoraDelSistema implements PrinterPort {
  readonly name: string;

  /**
   * `deviceName` vacío significa "la predeterminada del sistema", que es lo que
   * hace falta en una PC con una sola impresora — y ese es el caso.
   */
  constructor(private readonly deviceName: string = '') {
    this.name = deviceName === '' ? 'Impresora del sistema' : deviceName;
  }

  /**
   * LISTA SIGNIFICA "HAY UNA IMPRESORA", no "la app arrancó".
   *
   * Si no hay ninguna instalada, `print` fallaría en cada ticket y la cola
   * reintentaría para siempre. Mejor decirlo acá: la cola sabe esperar a que
   * el puerto esté listo, y quien mire Ajustes ve por qué no sale el papel.
   */
  async isReady(): Promise<boolean> {
    return (await impresorasDelSistema()).length > 0;
  }

  async print(documento: TicketDocument): Promise<PrintResult> {
    let ventana: BrowserWindow | null = null;
    try {
      /*
       * EL HTML SE ESCRIBE EN DISCO Y SE CARGA POR ARCHIVO, igual que el PDF.
       * `loadURL` con un `data:` no sirve: el CSP de la app lo bloquea, y la
       * ventana quedaría en blanco — un papel vacío que además dice `ok`.
       */
      const carpeta = carpetaDeTickets();
      mkdirSync(carpeta, { recursive: true });
      const html = join(carpeta, `${nombreDeArchivo(documento)}.html`);
      writeFileSync(html, paginaDelTicket(documento), 'utf8');

      ventana = new BrowserWindow({
        show: false,
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
      });
      await ventana.loadFile(html);

      const salio = await new Promise<PrintResult>((resolver) => {
        ventana?.webContents.print(
          {
            silent: true,
            printBackground: false,
            margins: { marginType: 'none' },
            ...(this.deviceName === '' ? {} : { deviceName: this.deviceName })
          },
          (ok, motivo) => {
            resolver(
              ok
                ? { ok: true }
                : // REINTENTABLE: lo que falla acá es la impresora —apagada, sin
                  // papel, el spooler caído— y todo eso se arregla solo o con una
                  // segunda vuelta. La cola sabe qué hacer con eso.
                  { ok: false, retryable: true, reason: motivo || 'La impresora no respondió.' }
            );
          }
        );
      });

      if (salio.ok) console.log('[impresion] ticket', documento.number, '->', this.name);
      return salio;
    } catch (causa) {
      console.error('[impresion] no se pudo imprimir', documento.number, causa);
      return { ok: false, retryable: true, reason: 'No se pudo mandar el ticket a la impresora.' };
    } finally {
      if (ventana !== null && !ventana.isDestroyed()) ventana.destroy();
    }
  }
}

/** El mismo nombre de archivo que usa el PDF: un ticket, un archivo. */
const nombreDeArchivo = (documento: TicketDocument): string =>
  `${documento.businessDay}-${documento.number}`.replace(/[^A-Za-z0-9-]/g, '_');

/**
 * QUE IMPRESORAS VE EL SISTEMA.
 *
 * Necesita una ventana para preguntar —Electron cuelga la lista de
 * `webContents`, no de `app`— así que se abre una escondida y se cierra. Es
 * barato y pasa dos veces: al arrancar y cuando alguien abre Ajustes.
 *
 * Devuelve vacío ante cualquier problema: "no se pudo preguntar" y "no hay
 * ninguna" llevan a la misma decisión —no imprimir— y distinguirlas acá solo
 * agregaría una rama que nadie puede accionar.
 */
export async function impresorasDelSistema(): Promise<string[]> {
  if (!app.isReady()) return [];
  let ventana: BrowserWindow | null = null;
  try {
    ventana = new BrowserWindow({
      show: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    /*
     * `displayName` y no `name`: el primero es como la ve la persona en
     * Windows, el segundo como la nombra el sistema. Lo que se muestra tiene
     * que ser reconocible; para imprimir no hace falta ninguno de los dos,
     * porque sin `deviceName` Electron usa la predeterminada — que es lo
     * correcto en una PC con una sola impresora, que es el caso.
     */
    const lista = await ventana.webContents.getPrintersAsync();
    return lista.map((i) => i.displayName || i.name);
  } catch (causa) {
    console.error('[impresion] no se pudo preguntar por las impresoras', causa);
    return [];
  } finally {
    if (ventana !== null && !ventana.isDestroyed()) ventana.destroy();
  }
}
