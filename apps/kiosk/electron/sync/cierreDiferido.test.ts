import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TOPE_DE_FILAS,
  anotarEspera,
  borrarEspera,
  cierreEnEspera,
  loQueFalta,
  ordenesEnElServidor,
  sePuedeCerrar,
  totalDelRango
} from './cierreDiferido.js';

/**
 * EL CIERRE DE CAJA ESPERA A SUS VENTAS.
 *
 * Punto 6 de la lista corta de TESTING, y la trampa que ya piso el demo
 * (README 5.6). Lo que hay que probar no es que el cierre suba: es que NO suba
 * cuando no debe, y que suba solo cuando se destraba.
 *
 * `close_shift` calcula expected_amount con las ordenes que existen en el
 * servidor. Si falta una, el arqueo cierra con un numero mas bajo, la
 * diferencia sale negativa, y queda escrito para siempre.
 */

const DESTINO = { supabaseUrl: 'https://ejemplo.supabase.co', anonKey: 'anon' };
const TURNO = '01930000-4444-7000-8000-000000000001';
const A = '01930000-6666-7000-8000-00000000000a';
const B = '01930000-6666-7000-8000-00000000000b';
const C = '01930000-6666-7000-8000-00000000000c';

const conIds = (ids: string[], total = ids.length): Response =>
  new Response(JSON.stringify(ids.map((id) => ({ id }))), {
    headers: { 'content-range': `0-${Math.max(0, ids.length - 1)}/${total}` }
  });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('que falta', () => {
  it('con todo arriba, no falta nada', () => {
    expect(loQueFalta([A, B], [A, B])).toEqual([]);
  });

  it('nombra las que faltan, no las cuenta', () => {
    // La reconciliacion diaria tiene que poder decir CUALES, por id, y ofrecer
    // reenviarlas (README 5.19). Un numero no sirve para eso.
    expect(loQueFalta([A, B, C], [B])).toEqual([A, C]);
  });

  it('QUE EL SERVIDOR TENGA DE MAS NO ES UN PROBLEMA', () => {
    // Y no es un caso hipotetico: `open_shift` adopta las huerfanas del dia del
    // lado del servidor (README 5.6). Comparar cantidades daba 2 == 2 con una
    // venta local sin subir, y cerraba la caja igual.
    expect(loQueFalta([B], [A, B])).toEqual([]);
  });

  it('el caso exacto que rompia el conteo', () => {
    // servidor = {A adoptada, B} y local = {B, C sin subir}. Dos y dos.
    expect(loQueFalta([B, C], [A, B])).toEqual([C]);
  });

  it('si no se pudo preguntar, no se sabe', () => {
    expect(loQueFalta([A], null)).toBeNull();
  });
});

describe('la decision', () => {
  it('sin nada faltando, se cierra', () => {
    expect(sePuedeCerrar([])).toBe(true);
  });

  it('con una sola venta faltando, NO se cierra', () => {
    expect(sePuedeCerrar([A])).toBe(false);
  });

  it('si no se pudo comprobar, tampoco: falla cerrada', () => {
    // Cerrar sin poder comprobar seria firmar un arqueo a ciegas. Y esperar no
    // cuesta nada: sin red el cierre tampoco iba a poder subir.
    expect(sePuedeCerrar(null)).toBe(false);
  });
});

describe('el numero que manda PostgREST', () => {
  it('lee el total de un content-range normal', () => {
    expect(totalDelRango('0-0/123')).toBe(123);
  });

  it('sin filas el total es cero, y cero es un numero', () => {
    expect(totalDelRango('*/0')).toBe(0);
  });

  it('si no se pidio el conteo devuelve null, NO cero', () => {
    // `0-24/*` significa "no lo se". Tratarlo como cero diria que el servidor
    // no tiene ninguna orden del turno.
    expect(totalDelRango('0-24/*')).toBeNull();
  });

  it('sin cabecera, null', () => {
    expect(totalDelRango(null)).toBeNull();
  });

  it('una cabecera rara no se convierte en NaN suelto', () => {
    expect(totalDelRango('cualquier cosa')).toBeNull();
    expect(totalDelRango('0-0/muchas')).toBeNull();
  });
});

describe('preguntarle al servidor', () => {
  it('pide los ids del turno con el conteo exacto', async () => {
    const llamado = vi.fn().mockResolvedValue(conIds([A, B]));
    vi.stubGlobal('fetch', llamado);

    expect(await ordenesEnElServidor(DESTINO, 'token', TURNO)).toEqual([A, B]);

    const [url, opciones] = llamado.mock.calls[0] as [string, RequestInit];
    expect(url).toContain(`shift_id=eq.${TURNO}`);
    expect(url).toContain('select=id');
    // Sin `count=exact` no hay forma de saber si la respuesta vino truncada.
    expect((opciones.headers as Record<string, string>)['Prefer']).toBe('count=exact');
  });

  it('una respuesta TRUNCADA se trata como "no se pudo", no como "faltan"', async () => {
    // Es el fallo que despues nadie encuentra: un limite de paginacion se leeria
    // como miles de ventas faltantes y frenaria la cola para siempre.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(conIds([A, B], 4000)));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await ordenesEnElServidor(DESTINO, 'token', TURNO)).toBeNull();
  });

  it('el tope existe para detectar el truncado, no para limitar un turno real', () => {
    // ~100 ordenes por dia; el tope esta tres ordenes de magnitud arriba.
    expect(TOPE_DE_FILAS).toBeGreaterThan(1000);
  });

  it('un rechazo del servidor devuelve null, no una lista vacia', async () => {
    // Una lista vacia significaria "el servidor no tiene ninguna", y con local
    // vacio eso dejaria cerrar. null significa "no se sabe" y frena.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('no', { status: 403 })));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await ordenesEnElServidor(DESTINO, 'token', TURNO)).toBeNull();
  });

  it('sin red, null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await ordenesEnElServidor(DESTINO, 'token', TURNO)).toBeNull();
  });
});

describe('por que esta frenada la cola', () => {
  beforeEach(() => {
    borrarEspera();
  });

  it('sin cierre esperando, no hay nada que decir', () => {
    expect(cierreEnEspera()).toBeNull();
  });

  it('anota el turno y CUALES ventas faltan', () => {
    anotarEspera(TURNO, [A, C]);

    expect(cierreEnEspera()).toMatchObject({ turnoId: TURNO, faltan: [A, C] });
  });

  it('la marca de tiempo es la del PRIMER intento', () => {
    // Lo que interesa saber es hace cuanto que esto no avanza. Si cada
    // reintento la reescribiera, una cola frenada desde ayer se veria como si
    // se hubiera frenado hace cinco segundos.
    anotarEspera(TURNO, [A, C]);
    const primera = cierreEnEspera()?.desde;

    anotarEspera(TURNO, [C]);

    expect(cierreEnEspera()?.desde).toBe(primera);
    expect(cierreEnEspera()?.faltan).toEqual([C]);
  });

  it('otro turno arranca su propio reloj', () => {
    anotarEspera(TURNO, [A]);
    anotarEspera('01930000-4444-7000-8000-000000000002', [B, C]);

    expect(cierreEnEspera()).toMatchObject({
      turnoId: '01930000-4444-7000-8000-000000000002',
      faltan: [B, C]
    });
  });

  it('cuando el cierre pasa, deja de esperar', () => {
    anotarEspera(TURNO, [A]);
    borrarEspera();

    expect(cierreEnEspera()).toBeNull();
  });
});
