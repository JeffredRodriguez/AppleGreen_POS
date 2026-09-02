import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CADA_CUANTO_SE_MIRA_MS,
  arrancarElRelojDiario,
  correrSiToca,
  guardarUltimoDia,
  hayQueCorrer,
  leerUltimoDia,
  pararElRelojDiario
} from './trabajoDiario.js';

/**
 * EL DISPARO DIARIO.
 *
 * Lo que hay que probar no es que corra: es que corra UNA VEZ POR DIA y que
 * sobreviva a que la PC pase apagada la noche entera, que es como funciona un
 * negocio de comida con una sola computadora.
 */

const raiz = mkdtempSync(join(tmpdir(), 'agk-diario-'));

afterAll(() => {
  rmSync(raiz, { recursive: true, force: true });
});

beforeEach(() => {
  rmSync(raiz, { recursive: true, force: true });
});

afterEach(() => {
  pararElRelojDiario();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Un doble que anota que se le pidio y que puede fallar a pedido. */
function espia(hoy: string, respaldoSale = true) {
  const respaldos: string[] = [];
  const reconciliados: string[] = [];
  let recogidas = 0;
  return {
    respaldos,
    reconciliados,
    cuantasRecolecciones: () => recogidas,
    que: {
      hoy: () => hoy,
      respaldar: (dia: string) => {
        respaldos.push(dia);
        return Promise.resolve(respaldoSale);
      },
      reconciliar: (dia: string) => {
        reconciliados.push(dia);
        return Promise.resolve();
      },
      recogerFotos: () => {
        recogidas += 1;
        return Promise.resolve();
      }
    }
  };
}

describe('si toca o no', () => {
  it('el mismo dia no vuelve a correr', () => {
    expect(hayQueCorrer('2026-09-01', '2026-09-01')).toBe(false);
  });

  it('un dia nuevo si', () => {
    expect(hayQueCorrer('2026-08-31', '2026-09-01')).toBe(true);
  });

  it('sin marca previa, corre', () => {
    expect(hayQueCorrer(null, '2026-09-01')).toBe(true);
  });
});

describe('la marca', () => {
  it('sobrevive: se guarda y se lee', () => {
    guardarUltimoDia(raiz, '2026-09-01');
    expect(leerUltimoDia(raiz)).toBe('2026-09-01');
  });

  it('sin archivo, null', () => {
    expect(leerUltimoDia(raiz)).toBeNull();
  });

  it('un archivo roto se trata como "nunca corrio"', () => {
    // Es el lado seguro del error: se respalda de mas, no de menos.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    guardarUltimoDia(raiz, '2026-09-01');
    writeFileSync(join(raiz, 'trabajo-diario.json'), 'esto no es json', 'utf8');

    expect(leerUltimoDia(raiz)).toBeNull();
  });
});

describe('lo que hace cuando toca', () => {
  it('la primera vez respalda y NO reconcilia', async () => {
    // No hay dia anterior que cerrar. Reconciliar "el dia anterior" sin
    // saber cual seria compararse contra nada.
    const e = espia('2026-09-01');

    expect(await correrSiToca(raiz, e.que)).toBe('primera-vez');
    expect(e.respaldos).toEqual(['2026-09-01']);
    expect(e.reconciliados).toEqual([]);
  });

  it('al dia siguiente respalda HOY y reconcilia AYER', async () => {
    // Un dia se compara cuando ya cerro. Comparar el que arranca daria cero
    // contra cero y diria que todo cuadra sin haber mirado nada.
    guardarUltimoDia(raiz, '2026-08-31');
    const e = espia('2026-09-01');

    expect(await correrSiToca(raiz, e.que)).toBe('corrio');
    expect(e.respaldos).toEqual(['2026-09-01']);
    expect(e.reconciliados).toEqual(['2026-08-31']);
  });

  it('dos veces el mismo dia hace el trabajo UNA sola vez', async () => {
    const e = espia('2026-09-01');

    await correrSiToca(raiz, e.que);
    expect(await correrSiToca(raiz, e.que)).toBe('ya-estaba');
    expect(await correrSiToca(raiz, e.que)).toBe('ya-estaba');

    expect(e.respaldos).toHaveLength(1);
  });

  it('LA PC APAGADA TRES DIAS: al encenderla corre igual', async () => {
    // Es el caso que mata a un `setTimeout` a las 3 de la mañana. Vigilando la
    // condicion en vez de programar el instante, esto sale solo.
    guardarUltimoDia(raiz, '2026-08-28');
    const e = espia('2026-09-01');

    expect(await correrSiToca(raiz, e.que)).toBe('corrio');
    expect(e.respaldos).toEqual(['2026-09-01']);
    // Se reconcilia el ultimo dia que se sabe cerrado, no los tres.
    expect(e.reconciliados).toEqual(['2026-08-28']);
  });

  it('si el respaldo falla NO se marca el dia: se reintenta', async () => {
    // Marcarlo dejaria el dia como respaldado sin estarlo, y el proximo
    // respaldo seria el de mañana. Con el disco lleno, eso es un dia entero
    // sin copia y sin que nadie lo note.
    const malo = espia('2026-09-01', false);

    expect(await correrSiToca(raiz, malo.que)).toBe('fallo-el-respaldo');
    expect(leerUltimoDia(raiz)).toBeNull();

    // Y cuando se libera el disco, el siguiente ciclo lo hace.
    const bueno = espia('2026-09-01');
    expect(await correrSiToca(raiz, bueno.que)).toBe('primera-vez');
    expect(bueno.respaldos).toEqual(['2026-09-01']);
  });

  it('que falle la reconciliacion no bloquea la marca', async () => {
    // Es informativa: el boton de Ajustes la puede volver a correr. Bloquear el
    // respaldo por eso seria cambiar lo importante por lo accesorio.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    guardarUltimoDia(raiz, '2026-08-31');

    const resultado = await correrSiToca(raiz, {
      hoy: () => '2026-09-01',
      respaldar: () => Promise.resolve(true),
      reconciliar: () => Promise.reject(new Error('sin red')),
      recogerFotos: () => Promise.resolve()
    });

    expect(resultado).toBe('corrio');
    expect(leerUltimoDia(raiz)).toBe('2026-09-01');
  });

  it('recoge las fotos sueltas cuando corre', async () => {
    const espiado = espia('2026-09-01');
    await correrSiToca(raiz, espiado.que);
    expect(espiado.cuantasRecolecciones()).toBe(1);
  });

  it('no recoge nada si el dia ya estaba hecho', async () => {
    guardarUltimoDia(raiz, '2026-09-01');
    const espiado = espia('2026-09-01');
    expect(await correrSiToca(raiz, espiado.que)).toBe('ya-estaba');
    expect(espiado.cuantasRecolecciones()).toBe(0);
  });

  it('que falle la recoleccion tampoco bloquea la marca', async () => {
    // Una foto suelta que no se borro hoy no le hace nada a nadie; el respaldo
    // —que si importa— ya salio bien.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const resultado = await correrSiToca(raiz, {
      hoy: () => '2026-09-01',
      respaldar: () => Promise.resolve(true),
      reconciliar: () => Promise.resolve(),
      recogerFotos: () => Promise.reject(new Error('sin red'))
    });

    expect(resultado).toBe('primera-vez');
    expect(leerUltimoDia(raiz)).toBe('2026-09-01');
  });
});

describe('el reloj', () => {
  it('mira UNA VEZ de entrada, sin esperar los diez minutos', async () => {
    // Si la PC estuvo apagada tres dias, el respaldo se hace al encenderla.
    vi.useFakeTimers();
    const miradas = vi.fn().mockResolvedValue(undefined);

    arrancarElRelojDiario(miradas);

    expect(miradas).toHaveBeenCalledTimes(1);
  });

  it('y despues cada diez minutos', async () => {
    vi.useFakeTimers();
    const miradas = vi.fn().mockResolvedValue(undefined);

    arrancarElRelojDiario(miradas);
    await vi.advanceTimersByTimeAsync(CADA_CUANTO_SE_MIRA_MS * 3);

    expect(miradas).toHaveBeenCalledTimes(4);
  });

  it('un ciclo no empieza si el anterior no termino', async () => {
    // `VACUUM INTO` sobre una base grande puede pasarse de diez minutos, y dos
    // respaldos a la vez sobre el mismo archivo es lo que no queremos.
    vi.useFakeTimers();
    // Se guardan TODOS los resolvedores y se sueltan al final: una promesa que
    // queda colgada deja la bandera `corriendo` puesta y el siguiente test
    // arranca con el reloj mudo. Lo aprendi haciendolo mal.
    const sueltos: (() => void)[] = [];
    const lento = vi.fn(() => new Promise<void>((listo) => sueltos.push(listo)));

    arrancarElRelojDiario(lento);
    await vi.advanceTimersByTimeAsync(CADA_CUANTO_SE_MIRA_MS * 3);

    expect(lento).toHaveBeenCalledTimes(1);

    sueltos.forEach((listo) => listo());
    await vi.advanceTimersByTimeAsync(CADA_CUANTO_SE_MIRA_MS);
    expect(lento).toHaveBeenCalledTimes(2);

    sueltos.forEach((listo) => listo());
    await vi.advanceTimersByTimeAsync(0);
  });

  it('encenderlo dos veces no deja dos relojes', async () => {
    vi.useFakeTimers();
    const miradas = vi.fn().mockResolvedValue(undefined);

    arrancarElRelojDiario(miradas);
    arrancarElRelojDiario(miradas);
    await vi.advanceTimersByTimeAsync(CADA_CUANTO_SE_MIRA_MS);

    expect(miradas).toHaveBeenCalledTimes(2);
  });

  it('apagarlo lo apaga', async () => {
    vi.useFakeTimers();
    const miradas = vi.fn().mockResolvedValue(undefined);

    arrancarElRelojDiario(miradas);
    pararElRelojDiario();
    await vi.advanceTimersByTimeAsync(CADA_CUANTO_SE_MIRA_MS * 5);

    expect(miradas).toHaveBeenCalledTimes(1);
  });
});
