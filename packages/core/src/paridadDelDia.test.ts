import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { businessDayOf } from './time.js';

/**
 * businessDayOf EN TYPESCRIPT == business_day_of EN SQL.
 *
 * Punto 3 de la lista corta de TESTING, y el §4.1 lo llama OBLIGATORIO:
 *
 * > Si divergen, los totales del mes se corren de a una venta y nadie lo
 * > detecta hasta que el dueno reclama.
 *
 * Estuvo verificado A MANO desde que se escribio la funcion —un SELECT contra
 * dev, once casos, todos coincidiendo—, que es exactamente el tipo de
 * verificacion que vale una vez y despues nadie repite. Esto lo automatiza.
 *
 * Corre contra la base de verdad porque no hay otra forma: lo que se compara es
 * el motor de zonas horarias de Postgres contra el de Node, y simular uno de
 * los dos seria comparar la simulacion consigo misma.
 *
 *   E2E=1 pnpm test packages/core/src/paridadDelDia
 */

const raw = readFileSync('.env', 'utf8');
const env = Object.fromEntries(
  [...raw.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [k, (v ?? '').trim()])
) as Record<string, string>;

/**
 * Los bordes que TESTING nombra uno por uno, mas los que aparecieron al
 * escribir la funcion. Costa Rica es UTC-6, asi que la hora local + 6 es la UTC.
 */
const CASOS = [
  { instante: '2026-08-27T20:00:00Z', porque: 'una venta de la tarde' },
  { instante: '2026-08-28T06:00:00Z', porque: 'medianoche exacta' },
  { instante: '2026-08-28T06:30:00Z', porque: '00:30, antes del corte' },
  { instante: '2026-08-28T10:59:59Z', porque: 'un segundo antes del corte' },
  { instante: '2026-08-28T11:00:00Z', porque: 'EL CORTE EXACTO' },
  { instante: '2026-08-28T11:00:01Z', porque: 'un segundo despues' },
  { instante: '2026-09-01T09:00:00Z', porque: 'cruce de mes hacia atras' },
  { instante: '2027-01-01T08:00:00Z', porque: 'cruce de anio hacia atras' },
  { instante: '2024-03-01T09:00:00Z', porque: 'retrocede al 29 de febrero' },
  { instante: '2024-02-29T07:00:00Z', porque: 'sale del 29 de febrero' },
  { instante: '2025-03-01T09:00:00Z', porque: 'anio no bisiesto' }
];

describe.skipIf(process.env['E2E'] !== '1')('paridad del dia de negocio', () => {
  it('TypeScript y SQL dan el MISMO dia en los once casos', async () => {
    const respuesta = await fetch(`${env['SUPABASE_URL']}/rest/v1/rpc/business_day_of`, {
      method: 'POST',
      headers: {
        apikey: env['SUPABASE_ANON_KEY'] as string,
        Authorization: `Bearer ${env['SUPABASE_ANON_KEY']}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ instant: CASOS[0]?.instante })
    });

    // La funcion es STABLE y esta expuesta por PostgREST. Si no lo estuviera,
    // este test lo dice en vez de pasar en falso.
    expect(respuesta.status, `business_day_of no responde: ${await respuesta.clone().text()}`).toBe(
      200
    );

    const divergencias: string[] = [];
    for (const caso of CASOS) {
      const r = await fetch(`${env['SUPABASE_URL']}/rest/v1/rpc/business_day_of`, {
        method: 'POST',
        headers: {
          apikey: env['SUPABASE_ANON_KEY'] as string,
          Authorization: `Bearer ${env['SUPABASE_ANON_KEY']}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ instant: caso.instante })
      });
      const sql = String(await r.json()).replace(/"/g, '');
      const ts = businessDayOf(new Date(caso.instante));
      if (sql !== ts) {
        divergencias.push(`${caso.instante} (${caso.porque}): SQL=${sql} TS=${ts}`);
      }
    }

    expect(divergencias).toEqual([]);
  }, 60000);
});
