import { fork } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PowerSyncDatabase } from '@powersync/node';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { AppSchema, COLUMNAS } from '@agk/db';

/**
 * EL APAGON A MEDIA ORDEN (README 8 F6, criterio 5 del spike).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * YA HABIA UN APAGON EN `diaSimulado.test.ts`, y este no lo repite.
 *
 * Aquel es de capa 7: corre solo con `E2E=1`, dura un dia entero simulado, y lo
 * que comprueba del corte es que la transaccion sin confirmar se DESHIZO y que
 * la cola sobrevivio.
 *
 * Este corre en CADA PR, sin red y sin Supabase, y pregunta las otras tres
 * cosas: que el archivo no se corrompio, que TODO lo que SQLite confirmo sigue
 * ahi, y que despues del corte se puede volver a escribir. La primera venta
 * tras un apagon pasa con un cliente enfrente; que la base abra "para leer" no
 * alcanza.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ────────────────────────────────────────────────────────────────────────────
 * QUE PRUEBA ESTO, Y QUE NO.
 *
 * SI prueba: que matar el proceso de golpe —SIGKILL, sin handler, sin cierre,
 * sin vaciar nada— deja la base integra, con TODAS las ordenes que SQLite ya
 * habia confirmado y sin NINGUNA orden partida por la mitad.
 *
 * NO prueba: que el disco de la PC del negocio diga la verdad cuando le piden
 * un fsync. `synchronous = FULL` le ordena a SQLite esperar al disco; si el
 * disco miente —cache de escritura sin bateria, algunos SSD baratos—, ninguna
 * linea de codigo lo arregla. Eso es hardware, y se cubre con la UPS que el
 * README 13 lista como riesgo abierto, no con un test.
 *
 * Entre esas dos cosas queda todo lo que SI depende de nosotros: los pragmas,
 * el WAL, y que una venta entera entre en UNA transaccion. Un apagon con
 * `synchronous = NORMAL` en WAL puede perder las ultimas transacciones
 * confirmadas — y durante meses el proyecto creyo correr en FULL y corria en
 * NORMAL (ver `pragmas.test.ts`). Este test es la otra mitad de ese arreglo:
 * aquel lee el pragma, este comprueba que sirve para algo.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ES LENTO A PROPOSITO: arranca un proceso de verdad, escribe en un disco de
 * verdad y lo mata. Simular el apagon probaria el simulacro.
 */

const aqui = fileURLToPath(new URL('.', import.meta.url));
const carpeta = mkdtempSync(join(tmpdir(), 'agk-apagon-'));

vi.mock('electron', () => ({ app: { getPath: () => carpeta } }));

const { PRAGMAS_DE_DURABILIDAD } = await import('./replica.js');

afterAll(() => {
  rmSync(carpeta, { recursive: true, force: true });
});

/** Cuantos commits hay que ver antes de tirar del enchufe. */
const ANTES_DE_MATAR = 4;

interface Sobrevivio {
  confirmadas: number;
  base: string;
}

/**
 * Arranca el hijo, espera a que confirme unas cuantas ordenes y lo MATA.
 *
 * SIGKILL y no SIGTERM: un SIGTERM se puede atender, y atenderlo es
 * exactamente lo que un corte de luz no permite. Lo que se quiere reproducir
 * es el proceso que deja de existir entre dos instrucciones.
 */
async function corteDeLuz(nombre: string): Promise<Sobrevivio> {
  const columnas = join(carpeta, 'columnas.json');
  writeFileSync(columnas, JSON.stringify(COLUMNAS), 'utf8');
  const base = join(carpeta, nombre);

  const hijo = fork(join(aqui, 'corteDeLuzHijo.mjs'), [columnas, base], { silent: true });

  const confirmadas = await new Promise<number>((listo, fallar) => {
    let ultima = 0;
    const rendirse = setTimeout(() => {
      hijo.kill('SIGKILL');
      fallar(new Error(`el hijo no confirmo ${String(ANTES_DE_MATAR)} ordenes a tiempo`));
    }, 45_000);

    hijo.on(
      'message',
      (aviso: { confirmada?: number; aMitadDe?: number; murio?: string }) => {
        if (aviso.murio !== undefined) {
          clearTimeout(rendirse);
          fallar(new Error(`el hijo se cayo solo: ${aviso.murio}`));
          return;
        }
        if (aviso.confirmada !== undefined) {
          ultima = aviso.confirmada;
          return;
        }

        /*
         * EL TIRON, Y CUANDO EXACTAMENTE.
         *
         * `aMitadDe` llega desde ADENTRO de una transaccion, con la cabecera
         * escrita y las lineas todavia no. Matar ahi es el caso que importa;
         * matar entre dos transacciones es el caso facil, y el facil pasa
         * aunque las escrituras vayan sueltas — se comprobo sacando el
         * `writeTransaction` del hijo a proposito, y el test seguia en verde.
         *
         * Se espera a tener unas cuantas confirmadas antes, para que haya algo
         * que exigir de vuelta ademas de que la base abra.
         */
        if (aviso.aMitadDe === undefined || ultima < ANTES_DE_MATAR) return;

        clearTimeout(rendirse);
        hijo.kill('SIGKILL');
        listo(ultima);
      }
    );
  });

  // Que el sistema operativo termine de soltar el archivo antes de reabrirlo.
  await new Promise((seguir) => setTimeout(seguir, 300));

  return { confirmadas, base };
}

/** La misma base, abierta como la abre la app. */
const reabrir = (archivo: string): PowerSyncDatabase =>
  new PowerSyncDatabase({
    schema: AppSchema,
    database: { dbFilename: archivo, initializeConnection: PRAGMAS_DE_DURABILIDAD }
  });

describe('un corte de luz a media orden', () => {
  it('la base abre entera, con todo lo confirmado y nada a medias', async () => {
    const { confirmadas, base } = await corteDeLuz('apagon.db');
    expect(confirmadas).toBeGreaterThanOrEqual(ANTES_DE_MATAR);

    const db = reabrir(base);
    try {
      /*
       * 1. LA BASE NO SE CORROMPIO. Es la pregunta de fondo: un archivo roto
       *    no se arregla con un reintento — se pierde el dia entero.
       */
      const integridad = await db.getAll<{ integrity_check: string }>('PRAGMA integrity_check');
      expect(integridad[0]?.integrity_check).toBe('ok');

      /*
       * 2. NO SE PERDIO NADA CONFIRMADO. El hijo avisa DESPUES del commit, asi
       *    que cada aviso es una promesa que SQLite ya habia hecho. Puede haber
       *    mas de las avisadas —una que commiteo entre el aviso y el tiron— y
       *    eso esta bien; lo que no puede haber es menos.
       */
      const cuantas = await db.getAll<{ n: number }>('SELECT count(*) AS n FROM orders');
      expect(cuantas[0]?.n).toBeGreaterThanOrEqual(confirmadas);

      /*
       * 3. Y NINGUNA ORDEN QUEDO PARTIDA. Este es el punto del "a media orden":
       *    el corte cae adentro de una transaccion, y lo que no puede pasar es
       *    que sobreviva la cabecera sin sus lineas o sin su pago. El schema
       *    local no tiene claves foraneas (README 5.3), asi que lo unico que lo
       *    impide es que la venta entera entre en UNA transaccion.
       */
      const partidas = await db.getAll<{ id: string }>(
        `SELECT o.id FROM orders o
         WHERE (SELECT count(*) FROM order_items i WHERE i.order_id = o.id) <> 2
            OR (SELECT count(*) FROM order_payments p WHERE p.order_id = o.id) <> 1`
      );
      expect(partidas).toEqual([]);

      /* Y al reves: ni una linea ni un pago huerfano de una orden que no llego. */
      const sueltas = await db.getAll<{ id: string }>(
        `SELECT i.id FROM order_items i
         WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = i.order_id)
         UNION ALL
         SELECT p.id FROM order_payments p
         WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = p.order_id)`
      );
      expect(sueltas).toEqual([]);
    } finally {
      await db.close();
    }
  }, 90_000);

  /**
   * Y SE PUEDE SEGUIR VENDIENDO. Que la base abra no alcanza: despues del
   * corte, la primera cosa que pasa en el local es que alguien cobra. Si el
   * WAL quedo en un estado que solo permite leer, el negocio se entera con un
   * cliente enfrente.
   */
  it('despues del corte se puede escribir de nuevo', async () => {
    const { base } = await corteDeLuz('apagon-escribir.db');

    const db = reabrir(base);
    try {
      await db.writeTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO orders (id, device_id, seq, order_type, status, total, business_day,
             created_at)
           VALUES ('01930000-0000-7000-8000-999999999999', 'K1', 9999, 'takeout', 'pending',
             1000, '2026-09-03', '2026-09-03T18:00:00.000Z')`
        );
      });

      const puesta = await db.getAll<{ n: number }>(
        `SELECT count(*) AS n FROM orders WHERE seq = 9999`
      );
      expect(puesta[0]?.n).toBe(1);
    } finally {
      await db.close();
    }
  }, 90_000);
});
