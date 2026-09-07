import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PowerSyncDatabase } from '@powersync/node';
import { afterAll, describe, expect, it } from 'vitest';
import { AppSchema } from '@agk/db';
import { paymentsBalance, uuidV7 } from '@agk/core';
import { OPCIONES_DE_PDF, paginaDelTicket } from './paginaDelTicket.js';
import type { TicketDocument } from '@agk/core';
import { aplicar } from '../datos/escrituras.js';
import type { ContextoDeOrden } from '../datos/escrituras.js';
import { agrupar } from '../sync/agrupar.js';
import type { OperacionCruda } from '../sync/agrupar.js';

/**
 * EL CRITERIO DE SALIDA DE F4. Capa 8 de TESTING.
 *
 *   E2E=1 pnpm test apps/kiosk/electron/printing/ordenDeF4
 *
 * README 8, la salida de la fase, palabra por palabra:
 *
 * > una orden con 2x1 y pago dividido entre efectivo y SINPE, tomada offline,
 * > con su ticket generado como PDF.
 *
 * Las cuatro cosas pasan de verdad en este archivo:
 *
 *   - OFFLINE: una base PowerSync real que NUNCA se conecta. La venta se
 *     escribe en el disco de la PC antes de que la nube exista, que es la razon
 *     de ser de toda la arquitectura (README 6).
 *   - 2x1: el descuento se calcula sobre la linea y baja el total a la mitad.
 *   - PAGO DIVIDIDO: efectivo + SINPE, y `Σ pagos == total` EXACTO.
 *   - EL TICKET COMO PDF: se levanta Electron de verdad y sale un archivo que
 *     empieza con `%PDF`. Sin esto, "genera un PDF" seria una afirmacion sobre
 *     codigo que nadie ejecuto nunca.
 *
 * Lo que ademas queda demostrado sin decirlo: que la orden escrita offline SE
 * PUEDE SUBIR. `agrupar` rearma el agregado desde la cola del motor de sync y
 * saca una llamada a `create_order` — la misma que haria el conector con red.
 */

const carpeta = mkdtempSync(join(tmpdir(), 'agk-f4-'));
const ARCHIVO = join(carpeta, 'f4-e2e.db');

const CAT = '01930000-4444-7000-8000-000000000001';
const PROD = '01930000-4444-7000-8000-000000000002';

const CONTEXTO: ContextoDeOrden = {
  deviceId: 'K1',
  employeeId: '01930000-4444-7000-8000-000000000003',
  employeeName: 'Jafet Duarte',
  employeeRole: 'owner',
  businessDay: '2026-09-02',
  createdAt: '2026-09-02T18:30:00.000Z',
  clockOffsetMs: -381,
  negocio: 'Apple Green',
  local: 'Bagaces, Guanacaste',
  paperWidth: 80,
  pie: '¡Gracias por su compra!'
};

/** El batido verde de la prueba del dueño: dos, con 2x1. */
const PRECIO = 4950;
const DOS = PRECIO * 2;
const REGALA_UNO = PRECIO;
const TOTAL = DOS - REGALA_UNO;
const CLIENTE = 'Marcela';
const NOTA = 'sin hielo';
const EN_EFECTIVO = 1000;
const POR_SINPE = TOTAL - EN_EFECTIVO;

let db: PowerSyncDatabase | null = null;
/** El ticket que armo la venta. El PDF se imprime de ESTE, no de uno de mentira. */
let ticketReal: TicketDocument | null = null;

afterAll(async () => {
  try {
    await db?.close();
  } catch {
    /* ya estaba cerrada */
  }
  try {
    rmSync(carpeta, { recursive: true, force: true });
  } catch {
    /* en Windows el antivirus a veces todavia tiene el archivo */
  }
});

const corre = process.env['E2E'] === '1';

describe.runIf(corre)('la salida de F4: una orden con 2x1, pago dividido y su ticket', () => {
  it('se toma OFFLINE y queda escrita en el disco de la PC', async () => {
    // Nunca se llama a `connect`: no hay nube en toda esta prueba.
    db = new PowerSyncDatabase({ schema: AppSchema, database: { dbFilename: ARCHIVO } });
    await db.init();

    await db.execute(
      'INSERT INTO categories (id, name, sort_order, is_active) VALUES (?, ?, ?, ?)',
      [CAT, 'Bebidas', 1, 1]
    );
    await db.execute(
      'INSERT INTO products (id, category_id, name, price, is_available, is_active) ' +
        'VALUES (?, ?, ?, ?, ?, ?)',
      [PROD, CAT, 'Batido Verde', PRECIO, 1, 1]
    );
    /*
     * Y el empleado, que ahora hace falta: anular firma el rastro con QUIEN LA
     * MOVIO —elegido en la pantalla— y la escritura lo comprueba contra la
     * replica antes de tocar nada.
     */
    await db.execute(
      'INSERT INTO employees (id, name, role, pin_hash, is_active) VALUES (?, ?, ?, ?, ?)',
      [CONTEXTO.employeeId, CONTEXTO.employeeName, 'owner', 'no-importa', 1]
    );

    const lineaId = uuidV7();
    const orden = {
      id: uuidV7(),
      /*
       * LAS TRES COSAS QUE EL MOSTRADOR NO PODIA MANDAR HASTA AHORA.
       *
       * El tipo, el nombre del cliente y la nota de la linea viajaban enteros
       * por el schema, la replica, el motor de sync y el papel — pero la
       * pantalla mandaba siempre `dine_in`, sin nombre y sin nota. Cables
       * conectados de punta a punta sin interruptor. Van en ESTA prueba porque
       * es la unica que los sigue hasta el PDF.
       */
      orderType: 'pickup' as const,
      customerName: CLIENTE,
      items: [
        {
          id: lineaId,
          productId: PROD,
          nombre: 'Batido Verde',
          qty: 2,
          unitPrice: PRECIO,
          variantSelection: [],
          notes: NOTA
        }
      ],
      // EL 2x1: de cada dos se cobra una, y lo que se regala es lo que esa
      // unidad costaba. Lo calcula `descuentoDe2x1` en la pantalla.
      discounts: [
        {
          id: uuidV7(),
          orderItemId: lineaId,
          kind: 'amount' as const,
          value: REGALA_UNO,
          reason: '2x1' as const,
          amount: REGALA_UNO
        }
      ],
      // EL PAGO DIVIDIDO.
      payments: [
        { id: uuidV7(), method: 'cash' as const, amount: EN_EFECTIVO },
        { id: uuidV7(), method: 'sinpe' as const, amount: POR_SINPE, referenceNumber: '77881234' }
      ]
    };

    const hecho = await aplicar(db, { nombre: 'crearOrden', orden }, CONTEXTO.createdAt, CONTEXTO);
    expect(hecho.ok).toBe(true);
    if (!hecho.ok) return;

    expect(hecho.numero).toBe('K1-001');

    /*
     * EL PAPEL DICE LO QUE PASO. `armarTicket` traduce el tipo al español, y
     * las tres columnas nuevas tienen que llegar hasta acá: si alguna se
     * pierde en el camino, el ticket de un pedido para llevar sigue diciendo
     * "Para comer aquí" y la cocina nunca se entera de la nota.
     */
    ticketReal = hecho.ticket ?? null;
    expect(ticketReal?.orderType).toBe('Para llevar');
    expect(ticketReal?.customerName).toBe(CLIENTE);
    expect(ticketReal?.lines[0]?.notes).toBe(NOTA);

    const [comoQuedo] = await db.getAll<{ customer_name: string | null; order_type: string }>(
      'SELECT customer_name, order_type FROM orders WHERE id = ?',
      [orden.id]
    );
    expect(comoQuedo?.customer_name).toBe(CLIENTE);
    expect(comoQuedo?.order_type).toBe('pickup');

    const [laLinea] = await db.getAll<{ notes: string | null }>(
      'SELECT notes FROM order_items WHERE order_id = ?',
      [orden.id]
    );
    expect(laLinea?.notes).toBe(NOTA);

    const [cabecera] = await db.getAll<{ total: number; discount_total: number; status: string }>(
      'SELECT total, discount_total, status FROM orders WHERE id = ?',
      [orden.id]
    );
    expect(cabecera?.total).toBe(TOTAL);
    expect(cabecera?.discount_total).toBe(REGALA_UNO);
    expect(cabecera?.status).toBe('pending');

    const pagos = await db.getAll<{ amount: number }>(
      'SELECT amount FROM order_payments WHERE order_id = ?',
      [orden.id]
    );
    expect(pagos).toHaveLength(2);
    // EXACTO, que es todo el punto de guardar el dinero como entero.
    expect(paymentsBalance(pagos.map((p) => p.amount), TOTAL)).toBe(true);

    // La fila del rastro NO se escribe local: la crea `create_order` del lado
    // del servidor, y una local llegaria duplicada al bajar.
    const rastro = await db.getAll('SELECT id FROM order_status_history WHERE order_id = ?', [
      orden.id
    ]);
    expect(rastro).toEqual([]);
  });

  it('la venta offline queda lista para subir como UNA llamada a create_order', async () => {
    const base = db;
    if (base === null) throw new Error('la base no se abrio');

    /*
     * La cola trae una tanda POR TRANSACCION, y antes de la venta estan las dos
     * del catalogo que sembro la prueba. Se recorren igual que las recorre el
     * conector —una por una, cada una agrupada por su cuenta— hasta encontrar
     * la de la orden. Agrupar la primera y afirmar sobre ella seria afirmar
     * sobre el INSERT de la categoria.
     */
    let orden: Extract<ReturnType<typeof agrupar>['trabajos'][number], { tipo: 'rpc' }> | null =
      null;

    for (let vuelta = 0; vuelta < 10 && orden === null; vuelta += 1) {
      const tanda = await base.getNextCrudTransaction();
      if (tanda === null) break;

      const operaciones: OperacionCruda[] = tanda.crud.map((c) => ({
        // El SDK tipa `op` con su propio enum; la cola solo produce estos tres.
        op: String(c.op) as OperacionCruda['op'],
        table: c.table,
        id: c.id,
        opData: (c.opData ?? null) as Record<string, unknown> | null
      }));

      const { trabajos, rechazos } = agrupar(operaciones);
      expect(rechazos).toEqual([]);

      for (const trabajo of trabajos) {
        if (trabajo.tipo === 'rpc' && trabajo.funcion === 'create_order') orden = trabajo;
      }
      await tanda.complete();
    }

    expect(orden).not.toBeNull();
    if (orden === null || orden.funcion !== 'create_order') return;
    expect(orden.payload.total).toBe(TOTAL);
    expect(orden.payload.payments).toHaveLength(2);
    // Una sola llamada lleva la orden ENTERA: cabecera, lineas, pagos y
    // descuentos. Es la regla que define el proyecto (README 5.1).
    expect(orden.payload.items).toHaveLength(1);
    expect(orden.payload.discounts).toHaveLength(1);
    // Y lo que la pantalla acaba de aprender a mandar sube con ella.
    expect(orden.payload.orderType).toBe('pickup');
    expect(orden.payload.customerName).toBe(CLIENTE);
    expect(orden.payload.items[0]?.notes).toBe(NOTA);
  });

  /**
   * Y LA ANULACIÓN, CON LAS FILAS QUE PRODUCE POWERSYNC DE VERDAD.
   *
   * Las pruebas de `agrupar` le dan operaciones escritas a mano. Esta le da las
   * que el motor de sync genera solo al escribir en la réplica: si un nombre de
   * columna no coincide, acá se ve — y en las otras no.
   */
  it('anular offline sale como UNA llamada a change_order_status', async () => {
    const base = db;
    if (base === null) throw new Error('la base no se abrio');

    const [suya] = await base.getAll<{ id: string }>('SELECT id FROM orders LIMIT 1');
    const ordenId = suya?.id;
    if (ordenId === undefined) throw new Error('no quedo ninguna orden');

    const hecho = await aplicar(
      base,
      {
        nombre: 'cambiarEstado',
        id: ordenId,
        estado: 'cancelled',
        porQuien: CONTEXTO.employeeId,
        motivo: 'Se cayó o se dañó'
      },
      CONTEXTO.createdAt,
      CONTEXTO
    );
    // Sin caja abierta y con efectivo en la orden, la anulación no se puede
    // hacer: "el dinero que sale de la caja siempre deja rastro" (README 5.12).
    expect(hecho).toEqual({
      ok: false,
      motivo: 'Hay efectivo que devolver y la caja está cerrada. Abrila primero.'
    });

    // Con la caja abierta sí, y las tres filas salen como una sola llamada.
    await base.execute(
      'INSERT INTO cash_shifts (id, opened_at, opened_by, opening_amount, opening_breakdown) ' +
        'VALUES (?, ?, ?, ?, ?)',
      // El desglose TIENE que sumar la apertura: es lo que comprueba
      // `openShiftPayloadSchema` antes de dejar subir el turno.
      [
        uuidV7(),
        CONTEXTO.createdAt,
        CONTEXTO.employeeId,
        10_000,
        JSON.stringify([{ valor: 10_000, cantidad: 1 }])
      ]
    );

    const anulada = await aplicar(
      base,
      {
        nombre: 'cambiarEstado',
        id: ordenId,
        estado: 'cancelled',
        porQuien: CONTEXTO.employeeId,
        motivo: 'Se cayó o se dañó'
      },
      CONTEXTO.createdAt,
      CONTEXTO
    );
    expect(anulada.ok).toBe(true);

    let cambio: Extract<ReturnType<typeof agrupar>['trabajos'][number], { tipo: 'rpc' }> | null =
      null;

    for (let vuelta = 0; vuelta < 10 && cambio === null; vuelta += 1) {
      const tanda = await base.getNextCrudTransaction();
      if (tanda === null) break;

      const operaciones: OperacionCruda[] = tanda.crud.map((c) => ({
        op: String(c.op) as OperacionCruda['op'],
        table: c.table,
        id: c.id,
        opData: (c.opData ?? null) as Record<string, unknown> | null
      }));

      const { trabajos, rechazos } = agrupar(operaciones);
      expect(rechazos).toEqual([]);
      for (const trabajo of trabajos) {
        if (trabajo.tipo === 'rpc' && trabajo.funcion === 'change_order_status') cambio = trabajo;
      }
      await tanda.complete();
    }

    expect(cambio).not.toBeNull();
    if (cambio === null || cambio.funcion !== 'change_order_status') return;
    expect(cambio.payload.status).toBe('cancelled');
    expect(cambio.payload.reason).toBe('Se cayó o se dañó');
    // El payout viaja adentro: la devolución y la anulación son una operación.
    expect(cambio.payload.payoutId).toBeDefined();
  });

  /**
   * EL PDF, CON ELECTRON DE VERDAD.
   *
   * Se levanta el binario que trae el proyecto, se carga el MISMO HTML que arma
   * `paginaDelTicket` y se imprime con LAS MISMAS opciones que usa
   * `PdfPreviewPrinter`. Comprobar el HTML solamente no diria nada sobre si
   * Chromium sabe paginar `@page { size: 80mm auto }`, que es justo la parte
   * que se puede romper.
   */
  it('el ticket sale como PDF, del ancho del rollo', () => {
    const base = db;
    if (base === null) throw new Error('la base no se abrio');

    /*
     * EL DOCUMENTO ES EL DE LA VENTA, no uno escrito a mano acá.
     *
     * Antes esta prueba armaba un ticket de mentira con los mismos números:
     * comprobaba que Chromium sabe paginar, pero no que lo que se imprime sea
     * lo que se vendió. Ahora imprime el que devolvió `crearOrden` — con su
     * "Para llevar", su cliente y su nota adentro.
     */
    const documento = ticketReal;
    if (documento === null) throw new Error('la venta no dejo ticket');
    expect(documento.paperWidth).toBe(80);

    const html = join(carpeta, 'ticket.html');
    const pdf = join(carpeta, 'ticket.pdf');
    writeFileSync(html, paginaDelTicket(documento), 'utf8');

    const guion = join(carpeta, 'imprimir.cjs');
    writeFileSync(
      guion,
      `const { app, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const v = new BrowserWindow({ show: false });
  await v.loadFile(${JSON.stringify(html)});
  const bytes = await v.webContents.printToPDF(${JSON.stringify(OPCIONES_DE_PDF)});
  require('node:fs').writeFileSync(${JSON.stringify(pdf)}, bytes);
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
`,
      'utf8'
    );

    // El binario que trae el propio proyecto: la misma version de Electron que
    // corre en la PC del negocio.
    const binario = join(
      'node_modules',
      'electron',
      'dist',
      process.platform === 'win32' ? 'electron.exe' : 'electron'
    );

    const salida = spawnSync(binario, [guion], {
      encoding: 'utf8',
      timeout: 90_000,
      env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' }
    });

    expect(salida.error).toBeUndefined();
    expect(salida.status).toBe(0);
    expect(existsSync(pdf)).toBe(true);

    // Un PDF de verdad empieza con `%PDF-`. Un archivo vacio o un HTML mal
    // convertido no.
    const bytes = readFileSync(pdf);
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(1000);

    // Y lo que se ve en el papel es lo que se vendio.
    const pagina = readFileSync(html, 'utf8');
    expect(pagina).toContain('K1-001');
    expect(pagina).toContain('2 x Batido Verde');
    expect(pagina).toContain('2x1');
    expect(pagina).toContain('@page { size: 80mm auto; margin: 0; }');
  }, 120_000);
});
