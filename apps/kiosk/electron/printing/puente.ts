import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, ipcMain, shell } from 'electron';
import type { PrinterPort, TicketDocument } from '@agk/core';
import { ColaDeImpresion } from './cola.js';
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

export const IMPRESORAS = ['ninguna', 'pdf'] as const;
export type TipoDeImpresora = (typeof IMPRESORAS)[number];

const esTipo = (valor: unknown): valor is TipoDeImpresora =>
  typeof valor === 'string' && (IMPRESORAS as readonly string[]).includes(valor);

const donde = (): string => join(app.getPath('userData'), ARCHIVO);

/**
 * Por defecto: la vista previa en desarrollo, ninguna en la maquina del
 * negocio. Al reves seria abrir un PDF por cada venta en el mostrador.
 */
const porDefecto = (): TipoDeImpresora => (app.isPackaged ? 'ninguna' : 'pdf');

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

const puertoDe = (tipo: TipoDeImpresora): PrinterPort =>
  tipo === 'pdf' ? new PdfPreviewPrinter(!app.isPackaged) : new NoopPrinter();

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
  ipcMain.handle('impresion:estado', () => ({
    tipo: impresoraElegida(),
    nombre: laCola().impresora,
    esperando: laCola().cuantosEsperan,
    carpeta: carpetaDeTickets()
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
