import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, ipcMain, shell } from 'electron';
import type { PrinterPort, TicketDocument } from '@agk/core';
import { ColaDeImpresion } from './cola.js';
import { ImpresoraDelSistema, impresorasDelSistema } from './ImpresoraDelSistema.js';
import { NoopPrinter } from './NoopPrinter.js';
import { PdfPreviewPrinter, carpetaDeTickets } from './PdfPreviewPrinter.js';
import { baseLista } from '../sync/replica.js';

/**
 * EL PUERTO DE IMPRESIÓN, ENCHUFADO.
 *
 * README 5.7: la impresora **se elige en Ajustes, nunca hardcodeada**, y
 * `NoopPrinter` queda activo mientras no haya ninguna configurada.
 *
 * La eleccion vive en `impresora.json`, al lado de `dispositivo.json` y
 * `reloj.json`, por lo mismo: es una decision de ESTA maquina —la termica esta
 * enchufada a una sola PC— y no un dato del negocio que tenga que sincronizar.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * REIMPRIMIR LEE EL TICKET GUARDADO, NO LO VUELVE A ARMAR.
 *
 * `orders.ticket_document` tiene el papel exacto de aquel dia, con los precios
 * y los nombres de entonces (README 5.7). Rearmarlo con el catalogo de hoy
 * sacaria un ticket distinto del que firmo el cliente — que es justo lo que esa
 * columna existe para impedir.
 * ────────────────────────────────────────────────────────────────────────────
 */

const ARCHIVO = 'impresora.json';

export const IMPRESORAS = ['sistema', 'ninguna', 'pdf'] as const;
export type TipoDeImpresora = (typeof IMPRESORAS)[number];

const esTipo = (valor: unknown): valor is TipoDeImpresora =>
  typeof valor === 'string' && (IMPRESORAS as readonly string[]).includes(valor);

const donde = (): string => join(app.getPath('userData'), ARCHIVO);

/**
 * POR DEFECTO, LA DEL SISTEMA. Si no hay ninguna, no se imprime.
 *
 * Antes el valor por defecto era la vista previa en PDF fuera del instalador, y
 * eso hacia que en la maquina de desarrollo se abriera un visor de PDF encima
 * de la pantalla de cobro por cada venta. Peor que no imprimir: tapa el
 * mostrador y hay que cerrarlo a mano, una ventana por venta.
 *
 * `ImpresoraDelSistema` se encarga sola del caso "no hay impresora": su
 * `isReady` devuelve `false` y la cola espera en vez de fallar. O sea que este
 * valor por defecto significa exactamente lo que pidio el negocio — imprime si
 * hay con que, y si no, no molesta.
 *
 * La vista previa en PDF sigue existiendo y se elige a mano en Ajustes, que es
 * lo que el README 5.7 pide: la impresora se elige, nunca se hardcodea.
 */
const porDefecto = (): TipoDeImpresora => 'sistema';

export function impresoraElegida(): TipoDeImpresora {
  try {
    const leido: unknown = JSON.parse(readFileSync(donde(), 'utf8'));
    const tipo = (leido as { tipo?: unknown }).tipo;
    return esTipo(tipo) ? tipo : porDefecto();
  } catch {
    // No existe todavia, o quedo ilegible. Cualquiera de las dos es "no hay
    // ninguna configurada", que tiene respuesta: la de por defecto.
    return porDefecto();
  }
}

function guardarLaEleccion(tipo: TipoDeImpresora): void {
  try {
    writeFileSync(donde(), JSON.stringify({ tipo }, null, 2), 'utf8');
  } catch (causa) {
    console.error('[impresion] no se pudo guardar la impresora elegida', causa);
  }
}

/**
 * EL PDF NUNCA SE ABRE SOLO.
 *
 * `PdfPreviewPrinter` sabe abrirlo y ese flag queda en `false` siempre: el
 * archivo se guarda, y quien lo quiera ver abre la carpeta desde Ajustes. Abrir
 * un visor por cada venta es lo que esta pantalla no puede hacer.
 */
const puertoDe = (tipo: TipoDeImpresora): PrinterPort => {
  if (tipo === 'pdf') return new PdfPreviewPrinter(false);
  if (tipo === 'sistema') return new ImpresoraDelSistema();
  return new NoopPrinter();
};

let cola: ColaDeImpresion | null = null;

function laCola(): ColaDeImpresion {
  cola ??= new ColaDeImpresion(puertoDe(impresoraElegida()));
  return cola;
}

/**
 * Manda un ticket a imprimir. No espera: el mostrador no puede quedarse parado
 * mirando el papel (ver la cabecera de `cola.ts`).
 */
export function imprimirTicket(documento: TicketDocument): void {
  laCola().encolar(documento);
}

/** El ticket guardado con una orden, tal como se imprimio. */
async function ticketDeLaOrden(ordenId: string): Promise<TicketDocument | null> {
  const base = await baseLista();
  if (base === null) return null;

  const filas = await base.getAll<{ ticket_document: string | null }>(
    'SELECT ticket_document FROM orders WHERE id = ?',
    [ordenId]
  );
  const crudo = filas[0]?.ticket_document;
  if (typeof crudo !== 'string' || crudo === '') return null;

  try {
    return JSON.parse(crudo) as TicketDocument;
  } catch {
    // Un ticket ilegible no puede tumbar la pantalla de ordenes: se contesta
    // que no se pudo y la orden sigue ahi.
    return null;
  }
}

export function abrirElPuenteDeImpresion(): void {
  ipcMain.handle('impresion:estado', async () => ({
    tipo: impresoraElegida(),
    nombre: laCola().impresora,
    esperando: laCola().cuantosEsperan,
    carpeta: carpetaDeTickets(),
    /*
     * QUE IMPRESORAS VE EL SISTEMA, para que Ajustes pueda decir por que no
     * sale el papel. Sin esto, "Impresora del sistema" elegida y nada saliendo
     * es indistinguible de un problema de la app.
     */
    impresoras: await impresorasDelSistema()
  }));

  ipcMain.handle('impresion:elegir', (_evento, tipo: unknown) => {
    if (!esTipo(tipo)) return { ok: false, motivo: 'Esa impresora no existe.' };
    guardarLaEleccion(tipo);
    // Cambiar de impresora NO vacia la cola: lo que estaba esperando sale por
    // la nueva.
    laCola().usar(puertoDe(tipo));
    return { ok: true, nombre: laCola().impresora };
  });

  ipcMain.handle('impresion:reimprimir', async (_evento, ordenId: unknown) => {
    if (typeof ordenId !== 'string') return { ok: false, motivo: 'Falta la orden.' };

    const documento = await ticketDeLaOrden(ordenId);
    if (documento === null) {
      return { ok: false, motivo: 'Esa orden no tiene un ticket guardado.' };
    }
    imprimirTicket(documento);
    return { ok: true };
  });

  ipcMain.handle('impresion:abrirCarpeta', () => shell.openPath(carpetaDeTickets()));
}
