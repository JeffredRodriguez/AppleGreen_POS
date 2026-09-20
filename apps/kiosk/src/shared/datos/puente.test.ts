import { describe, expect, it } from 'vitest';
import { ESPERA_ENTRE_INTENTOS_MS, REINTENTOS_POR_REPLICA, comoSeguir } from './puente.js';

/**
 * QUE PASA CUANDO EL MAIN CONTESTA QUE NO (TESTING capa 3).
 *
 * El hook no se puede probar acá —no hay DOM en las capas 1-6— así que la
 * decisión entera vive en `comoSeguir`, que es una función y no un efecto. Es
 * la misma costura que `avisos.ts`: lo que decide algo se separa de lo que lo
 * dibuja, justamente para poder romperlo a propósito.
 *
 * El bug que esto guarda salió en producción: la sección de recordatorios decía
 * "La base local todavía no abrió" hasta que alguien recargaba la ventana.
 */
describe('comoSeguir', () => {
  it('vuelve a preguntar mientras la replica esta abriendo', () => {
    expect(comoSeguir('sin-replica', 0)).toEqual({ que: 'reintentar' });
    expect(comoSeguir('sin-replica', REINTENTOS_POR_REPLICA - 1)).toEqual({ que: 'reintentar' });
  });

  it('se rinde cuando gasto todos los intentos, y lo dice con esas palabras', () => {
    expect(comoSeguir('sin-replica', REINTENTOS_POR_REPLICA)).toEqual({
      que: 'rendirse',
      motivo: 'La base local todavía no abrió.'
    });
  });

  /**
   * LA OTRA MITAD, Y PESA IGUAL.
   *
   * Un nombre de consulta que no existe o un parámetro inválido son bugs del
   * programa: no cambian solos, así que reintentarlos quince veces solo tarda
   * seis segundos más en mostrar el mismo error.
   */
  it('no reintenta lo que no va a cambiar solo', () => {
    for (const motivo of ['consulta-desconocida', 'parametros-invalidos', undefined, '']) {
      expect(comoSeguir(motivo, 0)).toEqual({
        que: 'rendirse',
        motivo: 'No se pudo hacer esa consulta.'
      });
    }
  });

  /**
   * La ventana total tiene que aguantar a una PC lenta abriendo un SQLite, y no
   * tanto como para que un error de verdad se quede seis minutos callado.
   */
  it('la ventana de espera es de segundos, no de milisegundos ni de minutos', () => {
    const total = REINTENTOS_POR_REPLICA * ESPERA_ENTRE_INTENTOS_MS;
    expect(total).toBeGreaterThanOrEqual(4000);
    expect(total).toBeLessThanOrEqual(30_000);
  });
});
