import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PowerSyncDatabase } from '@powersync/node';
import { afterAll, describe, expect, it } from 'vitest';
import { AppSchema } from '@agk/db';
import { uuidV7 } from '@agk/core';
import { aplicar } from './escrituras.js';
import type { ContextoDeOrden } from './escrituras.js';
import { agrupar } from '../sync/agrupar.js';
import type { OperacionCruda } from '../sync/agrupar.js';

/**
 * LA CAJA DE F5, DE PUNTA A PUNTA Y OFFLINE. Capa 8 de TESTING.
 *
 *   E2E=1 pnpm test apps/kiosk/electron/datos/cajaDeF5
 *
 * Lo que prueba, y no se puede probar de otra forma: que lo que ESCRIBE la
 * pantalla sea exactamente lo que `agrupar` sabe convertir en las tres
 * llamadas del servidor. Son dos archivos que no se importan entre si —uno
 * escribe filas, el otro las lee de la cola del motor de sync— y entre ellos no
 * hay ningun tipo compartido: la unica forma de saber que encajan es hacerlo
 * pasar por una base de verdad.
 *
 * Es la misma clase de agujero que la fase pasada encontro con `order_type` y
 * `customer_name`: columnas conectadas de punta a punta con un tramo suelto que
 * ningun test miraba. Un cierre que `agrupar` rechaza no se ve como un error —
 * se ve como una caja que quedo abierta.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * Y ADEMAS LA CUENTA DEL ARQUEO, con la parte que es facil de equivocar: una
 * venta cobrada ANTES de abrir la caja queda huerfana (README 5.6) y el
 * servidor la adopta al abrir. El numero local tiene que contarla igual, o el
 * cierre sale con una diferencia negativa por el monto de esa venta.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Nunca se llama a `connect`: no hay nube en toda esta prueba.
 */

const carpeta = mkdtempSync(join(tmpdir(), 'agk-caja-'));
const ARCHIVO = join(carpeta, 'caja-e2e.db');

const PRODUCTO = '01930000-1010-7000-8000-000000000009';

const CONTEXTO: ContextoDeOrden = {
  deviceId: 'K1',
  employeeId: '01930000-1010-7000-8000-000000000001',
  employeeName: 'Jafet Duarte',
  employeeRole: 'owner',
  businessDay: '2026-09-02',
  createdAt: '2026-09-02T12:00:00.000Z',
  clockOffsetMs: 0,
  negocio: 'Apple Green',
  paperWidth: 80
};

const APERTURA = [
  { valor: 10000, cantidad: 4 },
  { valor: 5000, cantidad: 2 }
];
const ABIERTA_CON = 50000;

/** La venta que se cobro ANTES de abrir la caja: queda huerfana. */
const HUERFANA = 9900;
/** La que se cobro con el turno ya abierto. */
const CON_TURNO = 12500;
const RETIRO = 20000;

const ESPERADO = ABIERTA_CON + HUERFANA + CON_TURNO - RETIRO;
/** Se cuentan 2 000 de menos: el caso que hay que poder ver escrito. */
const CONTADO = [
  { valor: 10000, cantidad: 5 },
  { valor: 100, cantidad: 4 }
];
const SE_CONTARON = 50400;

let db: PowerSyncDatabase | null = null;
let turnoId = '';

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

/**
 * UNA VENTA EN EFECTIVO, por el camino de verdad.
 *
 * Escribirla a mano con un INSERT seria mas corto y estaria mal: `agrupar`
 * revisa los invariantes de la orden al vaciar la cola, y una cabecera sin
 * lineas la rechaza —con razon—. Lo que quedaria probado seria que se puede
 * ensuciar la cola, no que la caja cuenta bien.
 */
async function cobrarEnEfectivo(base: PowerSyncDatabase, monto: number): Promise<string> {
  const id = uuidV7();
  const r = await aplicar(
    base,
    {
      nombre: 'crearOrden',
      orden: {
        id,
        orderType: 'dine_in',
        items: [
          {
            id: uuidV7(),
            productId: PRODUCTO,
            nombre: 'Casado',
            qty: 1,
            unitPrice: monto,
            variantSelection: []
          }
        ],
        discounts: [],
        payments: [{ id: uuidV7(), method: 'cash', amount: monto }]
      }
    },
    CONTEXTO.createdAt,
    CONTEXTO
  );
  expect(r).toMatchObject({ ok: true });
  return id;
}

/** Las operaciones de la cola, agrupadas tanda por tanda como hace el conector. */
async function trabajosDeLaCola(
  base: PowerSyncDatabase
): Promise<ReturnType<typeof agrupar>['trabajos']> {
  const todos: ReturnType<typeof agrupar>['trabajos'] = [];
  for (let vuelta = 0; vuelta < 30; vuelta += 1) {
    const tanda = await base.getNextCrudTransaction();
    if (tanda === null) break;

    const operaciones: OperacionCruda[] = tanda.crud.map((c) => ({
      op: String(c.op) as OperacionCruda['op'],
      table: c.table,
      id: c.id,
      opData: (c.opData ?? null) as Record<string, unknown> | null
    }));

    const { trabajos, rechazos } = agrupar(operaciones);
    // NINGUN rechazo: si la caja escribe algo que `agrupar` no acepta, esa
    // operacion termina en el buzon y la caja se queda abierta para siempre.
    expect(rechazos).toEqual([]);
    todos.push(...trabajos);
    await tanda.complete();
  }
  return todos;
}

const corre = process.env['E2E'] === '1';

describe.runIf(corre)('la caja de F5: abrir, mover plata y cerrar, sin nube', () => {
  it('la venta anterior a la apertura queda huerfana', async () => {
    db = new PowerSyncDatabase({ schema: AppSchema, database: { dbFilename: ARCHIVO } });
    await db.init();

    await cobrarEnEfectivo(db, HUERFANA);

    const sinTurno = await db.getAll<{ cuantas: number }>(
      'SELECT count(*) AS cuantas FROM orders WHERE shift_id IS NULL AND business_day = ?',
      [CONTEXTO.businessDay]
    );
    expect(sinTurno[0]?.cuantas).toBe(1);
  });

  it('abrir escribe el turno y la cola saca un open_shift con el desglose', async () => {
    if (db === null) return;
    turnoId = uuidV7();

    const r = await aplicar(
      db,
      { nombre: 'abrirTurno', id: turnoId, monto: ABIERTA_CON, desglose: APERTURA },
      '2026-09-02T12:10:00.000Z',
      CONTEXTO
    );
    expect(r).toEqual({ ok: true, id: turnoId });

    const trabajos = await trabajosDeLaCola(db);
    const abrir = trabajos.find((t) => t.tipo === 'rpc' && t.funcion === 'open_shift');
    expect(abrir).toBeDefined();
    if (abrir === undefined || abrir.tipo !== 'rpc' || abrir.funcion !== 'open_shift') return;

    expect(abrir.payload.id).toBe(turnoId);
    expect(abrir.payload.openingAmount).toBe(ABIERTA_CON);
    expect(abrir.payload.openingBreakdown).toEqual(APERTURA);
    // La hora es la que le pasaron, no la del reloj de la maquina (README 5.5).
    expect(abrir.payload.openedAt).toBe('2026-09-02T12:10:00.000Z');
  });

  it('con una caja abierta no se abre otra', async () => {
    if (db === null) return;
    const r = await aplicar(
      db,
      { nombre: 'abrirTurno', id: uuidV7(), monto: ABIERTA_CON, desglose: APERTURA },
      undefined,
      CONTEXTO
    );
    expect(r).toEqual({ ok: false, motivo: 'Ya hay una caja abierta.' });
  });

  it('una venta nueva se cuelga sola del turno abierto', async () => {
    if (db === null) return;
    const orden = await cobrarEnEfectivo(db, CON_TURNO);

    const fila = await db.getAll<{ shift_id: string | null }>(
      'SELECT shift_id FROM orders WHERE id = ?',
      [orden]
    );
    expect(fila[0]?.shift_id).toBe(turnoId);
    await trabajosDeLaCola(db);
  });

  it('un retiro se anota en negativo y sale como add_cash_movement', async () => {
    if (db === null) return;
    const movId = uuidV7();

    const r = await aplicar(
      db,
      {
        nombre: 'movimientoDeCaja',
        id: movId,
        tipo: 'drop',
        monto: RETIRO,
        motivo: 'Retiro a la bóveda'
      },
      '2026-09-02T17:00:00.000Z'
    );
    expect(r).toEqual({ ok: true, id: movId });

    const trabajos = await trabajosDeLaCola(db);
    const mover = trabajos.find((t) => t.tipo === 'rpc' && t.funcion === 'add_cash_movement');
    expect(mover).toBeDefined();
    if (mover === undefined || mover.tipo !== 'rpc' || mover.funcion !== 'add_cash_movement') {
      return;
    }

    expect(mover.payload.shiftId).toBe(turnoId);
    expect(mover.payload.kind).toBe('drop');
    expect(mover.payload.amount).toBe(-RETIRO);
    expect(mover.payload.reason).toBe('Retiro a la bóveda');
  });

  /**
   * EL NUMERO QUE TIENE QUE CUADRAR.
   *
   * La huerfana de arriba nunca recibio `shift_id` —la adopcion pasa en el
   * servidor— y sin embargo tiene que contar: es exactamente lo que va a hacer
   * `close_shift` cuando esto suba. Sin ella, el arqueo sale ¢9 900 mas bajo y
   * la diferencia queda escrita para siempre.
   */
  it('cerrar calcula lo esperado contando tambien la huerfana del dia', async () => {
    if (db === null) return;

    const r = await aplicar(
      db,
      { nombre: 'cerrarTurno', id: turnoId, monto: SE_CONTARON, desglose: CONTADO },
      '2026-09-02T23:00:00.000Z',
      CONTEXTO
    );
    expect(r).toEqual({ ok: true, id: turnoId });

    const fila = await db.getAll<{
      counted_amount: number;
      expected_amount: number;
      cash_sales: number;
      movements_total: number;
      difference: number;
    }>(
      'SELECT counted_amount, expected_amount, cash_sales, movements_total, difference ' +
        'FROM cash_shifts WHERE id = ?',
      [turnoId]
    );
    const turno = fila[0];
    expect(turno?.cash_sales).toBe(HUERFANA + CON_TURNO);
    expect(turno?.movements_total).toBe(-RETIRO);
    expect(turno?.expected_amount).toBe(ESPERADO);
    expect(turno?.counted_amount).toBe(SE_CONTARON);
    expect(turno?.difference).toBe(SE_CONTARON - ESPERADO);
  });

  it('la cola saca un close_shift, y sin los numeros que calcula el servidor', async () => {
    if (db === null) return;

    const trabajos = await trabajosDeLaCola(db);
    const cerrar = trabajos.find((t) => t.tipo === 'rpc' && t.funcion === 'close_shift');
    expect(cerrar).toBeDefined();
    if (cerrar === undefined || cerrar.tipo !== 'rpc' || cerrar.funcion !== 'close_shift') return;

    expect(cerrar.payload.id).toBe(turnoId);
    expect(cerrar.payload.countedAmount).toBe(SE_CONTARON);
    expect(cerrar.payload.closingBreakdown).toEqual(CONTADO);

    /*
     * LO ESPERADO NO VIAJA. Lo calcula `close_shift` con las ordenes que
     * EXISTEN en el servidor; el numero local es solo para mostrar mientras el
     * cierre espera en la cola (README 5.6). Mandarlo seria cerrar un arqueo
     * que cuadra en la PC y no cuadra en los reportes.
     */
    expect(Object.keys(cerrar.payload)).toEqual([
      'id',
      'closedAt',
      'countedAmount',
      'closingBreakdown'
    ]);
  });

  it('un turno cerrado no se vuelve a cerrar', async () => {
    if (db === null) return;
    const r = await aplicar(
      db,
      { nombre: 'cerrarTurno', id: turnoId, monto: SE_CONTARON, desglose: CONTADO },
      undefined,
      CONTEXTO
    );
    expect(r).toEqual({ ok: false, motivo: 'Esa caja ya estaba cerrada.' });
  });

  it('con la caja cerrada no se puede anotar un movimiento', async () => {
    if (db === null) return;
    const r = await aplicar(db, {
      nombre: 'movimientoDeCaja',
      id: uuidV7(),
      tipo: 'add',
      monto: 1000,
      motivo: 'Fondo adicional'
    });
    expect(r).toEqual({ ok: false, motivo: 'No hay caja abierta donde anotarlo.' });
  });
});
