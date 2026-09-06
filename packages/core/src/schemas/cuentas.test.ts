import { describe, expect, it } from 'vitest';
import { agruparLasCuentas } from './cuentas.js';
import type { RondaDeLaCuenta } from './cuentas.js';

/**
 * LAS RONDAS, JUNTADAS POR CUENTA.
 *
 * Una cuenta son varias ordenes (README 5.24): agregarle algo no reescribe la
 * de antes, escribe otra que apunta a la primera. De la replica sale una fila
 * por ronda y esto las junta.
 *
 * Se prueba con `expect` y no mirando la pantalla porque lo que decide es
 * PLATA: si dos rondas de la misma mesa no se juntan, se cobran por separado y
 * el cliente paga dos veces o se va sin pagar la mitad.
 */

const UNA = (
  cambios: Partial<RondaDeLaCuenta> & Pick<RondaDeLaCuenta, 'id'>
): RondaDeLaCuenta => ({
  cuentaId: cambios.id,
  numero: 'K1-001',
  tipo: 'dine_in',
  cliente: null,
  total: 1000,
  pagado: 0,
  falta: 1000,
  creadaEn: '2026-09-06T18:00:00.000Z',
  ...cambios
});

describe('agrupar las cuentas', () => {
  it('sin rondas no hay cuentas', () => {
    expect(agruparLasCuentas([])).toEqual([]);
  });

  /** Una orden sola ES una cuenta: su `tab_id` es nulo y el coalesce da su id. */
  it('una ronda sola es una cuenta de una ronda', () => {
    const [cuenta] = agruparLasCuentas([
      UNA({ id: 'a', numero: 'K1-038', cliente: 'Don Beto', total: 8400, falta: 8400 })
    ]);

    expect(cuenta?.id).toBe('a');
    expect(cuenta?.numero).toBe('K1-038');
    expect(cuenta?.cliente).toBe('Don Beto');
    expect(cuenta?.falta).toBe(8400);
    expect(cuenta?.rondas).toHaveLength(1);
  });

  /** Lo que se cobra es la SUMA. Si esto se rompe, se cobra media mesa. */
  it('las rondas de la misma cuenta suman', () => {
    const [cuenta] = agruparLasCuentas([
      UNA({ id: 'a', cliente: 'Don Beto', total: 8400, falta: 8400 }),
      UNA({ id: 'b', cuentaId: 'a', total: 2600, falta: 2600 }),
      UNA({ id: 'c', cuentaId: 'a', total: 1500, falta: 1500 })
    ]);

    expect(cuenta?.total).toBe(12_500);
    expect(cuenta?.falta).toBe(12_500);
    expect(cuenta?.rondas.map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('dos cuentas distintas no se mezclan', () => {
    const cuentas = agruparLasCuentas([
      UNA({ id: 'a', falta: 8400 }),
      UNA({ id: 'b', cuentaId: 'a', falta: 2600 }),
      UNA({ id: 'z', falta: 3200 })
    ]);

    expect(cuentas).toHaveLength(2);
    expect(cuentas[0]?.falta).toBe(11_000);
    expect(cuentas[1]?.falta).toBe(3200);
  });

  /**
   * EL NOMBRE SALE DE LA PRIMERA RONDA QUE TENGA UNO.
   *
   * La segunda puede venir sin nombre —quien la tomo ya sabia de que mesa
   * era— y una cuenta sin nombre no se puede ir a cobrar: "lo de don Beto" es
   * como se busca, porque el papel con el numero se quedo en la mesa.
   */
  it('el nombre lo pone la ronda mas vieja que tenga uno', () => {
    const [conNombreArriba] = agruparLasCuentas([
      UNA({ id: 'a', cliente: 'Don Beto' }),
      UNA({ id: 'b', cuentaId: 'a', cliente: null })
    ]);
    expect(conNombreArriba?.cliente).toBe('Don Beto');

    const [conNombreAbajo] = agruparLasCuentas([
      UNA({ id: 'a', cliente: null }),
      UNA({ id: 'b', cuentaId: 'a', cliente: 'Marcela' })
    ]);
    expect(conNombreAbajo?.cliente).toBe('Marcela');
  });

  /**
   * ANULADA LA PRIMERA RONDA, LA CUENTA SIGUE.
   *
   * Las anuladas no salen de la consulta, asi que la cabecera pasa a ser la
   * ronda mas vieja que sigue VIVA — y con ella el numero, que es con el que
   * se busca. El `id` de la cuenta NO cambia: sigue apuntando a la orden
   * anulada, que es lo que las otras rondas tienen escrito y no se reescribe.
   */
  it('anulada la primera, la cuenta conserva su id y toma el numero de la que sigue', () => {
    const [cuenta] = agruparLasCuentas([
      UNA({
        id: 'b',
        cuentaId: 'a',
        numero: 'K1-044',
        creadaEn: '2026-09-06T18:52:00.000Z',
        falta: 2600
      })
    ]);

    expect(cuenta?.id).toBe('a');
    expect(cuenta?.numero).toBe('K1-044');
    expect(cuenta?.falta).toBe(2600);
  });

  /**
   * EL ORDEN ES EL DE LA PRIMERA RONDA VIVA DE CADA CUENTA.
   *
   * Lo mas viejo primero, igual que la consulta: lo que urge es la mesa que
   * lleva mas rato sin cobrarse, y una ronda nueva no la hace menos urgente.
   */
  it('las cuentas salen en el orden de su primera ronda', () => {
    const cuentas = agruparLasCuentas([
      UNA({ id: 'vieja', creadaEn: '2026-09-06T18:00:00.000Z' }),
      UNA({ id: 'nueva', creadaEn: '2026-09-06T19:00:00.000Z' }),
      // Una ronda nueva de la cuenta vieja no la manda al final.
      UNA({ id: 'x', cuentaId: 'vieja', creadaEn: '2026-09-06T19:30:00.000Z' })
    ]);

    expect(cuentas.map((c) => c.id)).toEqual(['vieja', 'nueva']);
    expect(cuentas[0]?.creadaEn).toBe('2026-09-06T18:00:00.000Z');
  });

  /** Lo que ya entro tambien suma: hoy siempre cero, pero se lee de la fila. */
  it('lo pagado se suma igual que el total', () => {
    const [cuenta] = agruparLasCuentas([
      UNA({ id: 'a', total: 5000, pagado: 2000, falta: 3000 }),
      UNA({ id: 'b', cuentaId: 'a', total: 1000, pagado: 0, falta: 1000 })
    ]);

    expect(cuenta?.total).toBe(6000);
    expect(cuenta?.pagado).toBe(2000);
    expect(cuenta?.falta).toBe(4000);
  });
});
