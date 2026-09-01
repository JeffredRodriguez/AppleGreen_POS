import { describe, expect, it } from 'vitest';
import { instanteSchema } from '@agk/core';
import { agrupar } from './agrupar.js';

/**
 * LA FORMA EN QUE LA REPLICA DEVUELVE LOS DATOS.
 *
 * Todo esto se MIDIO contra la replica de verdad, leyendo una fila que habia
 * bajado del servicio. Antes eran supuestos de `agrupar` que nadie habia
 * comprobado — y un supuesto sobre la forma de un dato es de los que fallan
 * callados: el JSON se lee como cadena, la orden se rechaza, y el motivo dice
 * cualquier otra cosa.
 */
describe('el instante tal como lo devuelve la replica', () => {
  for (const valor of [
    // EL QUE DEVUELVE POWERSYNC, medido: microsegundos, seis decimales.
    '2026-09-01T05:52:50.761000Z',
    '2026-09-01T05:52:50.761Z', // milisegundos, el de toISOString()
    '2026-09-01T05:52:50Z' // sin fraccion
  ]) {
    it(`acepta '${valor}'`, () => {
      expect(instanteSchema.safeParse(valor).success).toBe(true);
    });
  }

  it('rechaza el offset +00:00, aunque signifique lo mismo que Z', () => {
    // A proposito. El README 5.5 pide ISO-8601 CON Z, y aceptar dos formas para
    // el mismo instante es como una termina guardada en la otra. PowerSync
    // devuelve Z, asi que no cierra ninguna puerta que estuviera abierta.
    expect(instanteSchema.safeParse('2026-09-01T05:52:50.761000+00:00').success).toBe(false);
  });
});

describe('el JSON viaja como texto y se reconstruye', () => {
  it('un arreglo serializado se reconstruye', () => {
    const base = {
      op: 'PUT' as const, table: 'order_items', id: '01930000-7777-7000-8000-000000000002',
      opData: {
        order_id: '01930000-7777-7000-8000-000000000001',
        product_id: '01930000-7777-7000-8000-000000000003',
        qty: 1, unit_price: 100, line_total: 100,
        // Como lo devuelve Postgres via PowerSync: con espacio tras los dos puntos
        variant_selection: '[{"groupId": "01930000-7777-7000-8000-000000000004", "variantId": "01930000-7777-7000-8000-000000000005", "name": "Grande", "priceDelta": 0}]'
      }
    };
    const cabecera = {
      op: 'PUT' as const, table: 'orders', id: '01930000-7777-7000-8000-000000000001',
      opData: {
        device_id: 'K1', seq: 1, order_source: 'admin', order_type: 'dine_in',
        status: 'pending', subtotal: 100, discount_total: 0, tax_total: 0, total: 100,
        business_day: '2026-09-01', employee_id: '01930000-7777-7000-8000-000000000006',
        created_at: '2026-09-01T05:52:50.761000Z',
        ticket_document: '{"number": "K1-1"}'
      }
    };
    const pago = {
      op: 'PUT' as const, table: 'order_payments', id: '01930000-7777-7000-8000-000000000007',
      opData: { order_id: '01930000-7777-7000-8000-000000000001', method: 'cash', amount: 100 }
    };

    const { trabajos, rechazos } = agrupar([cabecera, base, pago]);
    if (rechazos.length) console.log('RECHAZO:', rechazos[0]?.motivo);
    expect(rechazos).toEqual([]);
    const t = trabajos[0];
    if (t?.tipo !== 'rpc' || t.funcion !== 'create_order') throw new Error('no se rearmo');
    expect(t.payload.items[0]?.variantSelection).toHaveLength(1);
    expect(t.payload.ticketDocument).toEqual({ number: 'K1-1' });
  });
});
