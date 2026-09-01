import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFileSync as leerArchivo } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * EL RELOJ CORRIDO, QUE ES UN BUG QUE NO FALLA.
 *
 * README 5.5: una PC con la hora corrida escribe `business_day` mal, y como es
 * una columna materializada queda mal PARA SIEMPRE. Nada lanza, nada se ve
 * rojo; el mes simplemente no da.
 *
 * Se simula `electron` y nada mas —es la frontera (TESTING 12)—, y el sistema
 * de archivos se usa de verdad contra un directorio temporal: simularlo
 * probaria el simulacro.
 */

const carpeta = mkdtempSync(join(tmpdir(), 'agk-reloj-'));

vi.mock('electron', () => ({ app: { getPath: () => carpeta } }));

const {
  RTT_MAXIMO_MS,
  TOLERANCIA_MS,
  calcularOffset,
  estaCorrido,
  estadoDelReloj,
  guardarMedicion,
  medicionActual,
  medirElReloj,
  offsetConocido,
  olvidarMedicion
} = await import('./clockOffset.js');

const ARCHIVO = join(carpeta, 'reloj.json');
const MINUTO = 60_000;

/** Una respuesta como la que devuelve GoTrue, con la cabecera que importa. */
const respuestaDe = (fechaServidor: string, cuerpo = '{"name":"GoTrue"}', status = 200) =>
  new Response(cuerpo, { status, headers: { date: fechaServidor } });

beforeEach(() => {
  olvidarMedicion();
  rmSync(ARCHIVO, { force: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  // `restoreAllMocks` NO deshace `stubGlobal` ni `stubEnv`. Sin estas dos
  // lineas, el `fetch` simulado de un test seguia puesto en el siguiente: el
  // test contra dev de mas abajo se creia que el servidor devolvia null.
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('la cuenta', () => {
  it('un reloj en hora da cero', () => {
    // Viaje de 100 ms, servidor exactamente en el medio.
    expect(calcularOffset(1_000_000, 1_000_050, 1_000_100)).toBe(0);
  });

  it('veinte minutos adelantado sale POSITIVO', () => {
    // El caso del README, con todas las letras. Positivo = el local adelanta.
    const local = 1_000_000_000;
    expect(calcularOffset(local, local - 20 * MINUTO, local)).toBe(20 * MINUTO);
  });

  it('y atrasado sale negativo, que no es lo mismo', () => {
    const local = 1_000_000_000;
    expect(calcularOffset(local, local + 20 * MINUTO, local)).toBe(-20 * MINUTO);
  });

  it('la latencia se reparte por la mitad, no se ignora', () => {
    // Un viaje de 400 ms con los relojes iguales. Si se tomara `t0` como el
    // instante del servidor, esto daria -200; si se tomara `t1`, +200. El punto
    // medio es lo unico que da cero, que es la respuesta correcta.
    const t0 = 5_000_000;
    expect(calcularOffset(t0, t0 + 200, t0 + 400)).toBe(0);
  });

  it('una cabecera ilegible NO se convierte en cero', () => {
    // Cero significa "el reloj esta bien". No poder saber es otra cosa, y
    // confundirlas apagaria el aviso justo cuando no hay como medir.
    expect(calcularOffset(1000, Number.NaN, 1100)).toBeNull();
  });

  it('un viaje mas lento que el tope se descarta', () => {
    const t0 = 1_000_000;
    expect(calcularOffset(t0, t0, t0 + RTT_MAXIMO_MS + 1)).toBeNull();
    // Y justo en el tope todavia vale: el limite es inclusivo hacia adentro.
    expect(calcularOffset(t0, t0, t0 + RTT_MAXIMO_MS)).toBe(RTT_MAXIMO_MS / 2);
  });

  it('un viaje de duracion negativa se descarta', () => {
    // Solo pasa si el reloj local salta DURANTE la medicion. Es justo lo que
    // esto detecta, pero el numero no serviria para nada.
    expect(calcularOffset(1_000_100, 1_000_000, 1_000_000)).toBeNull();
  });
});

describe('cuando hay que avisar', () => {
  it('el borde exacto de dos minutos ya avisa', () => {
    expect(estaCorrido(TOLERANCIA_MS)).toBe(true);
    expect(estaCorrido(TOLERANCIA_MS - 1)).toBe(false);
  });

  it('atrasar avisa igual que adelantar', () => {
    // El corte del dia de negocio se cruza en las dos direcciones.
    expect(estaCorrido(-TOLERANCIA_MS)).toBe(true);
    expect(estaCorrido(-(TOLERANCIA_MS - 1))).toBe(false);
  });

  it('un reloj en hora no avisa', () => {
    expect(estaCorrido(0)).toBe(false);
  });
});

describe('lo que sobrevive al reinicio', () => {
  it('lo guardado vuelve igual', () => {
    guardarMedicion({ offsetMs: -4321, medidoEn: '2026-09-01T17:00:00.000Z' });
    olvidarMedicion(); // como si la app se hubiera reiniciado

    expect(medicionActual()).toEqual({
      offsetMs: -4321,
      medidoEn: '2026-09-01T17:00:00.000Z'
    });
  });

  it('una PC que nunca se conecto devuelve null, no cero', () => {
    // README 5.5: el offset sellado en la orden es "nulo si nunca se ha
    // conectado". Ese null dice que no se puede saber si esa orden tiene la
    // hora bien; un cero afirmaria que si.
    expect(medicionActual()).toBeNull();
    expect(offsetConocido()).toBeNull();
  });

  it('un archivo corrupto se trata como si no hubiera', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    writeFileSync(ARCHIVO, 'esto no es json', 'utf8');
    expect(medicionActual()).toBeNull();
  });

  it('un archivo con la forma cambiada tampoco pasa', () => {
    // Una version vieja del archivo SI puede aparecer en una PC actualizada.
    writeFileSync(ARCHIVO, JSON.stringify({ offset: 100 }), 'utf8');
    expect(medicionActual()).toBeNull();

    olvidarMedicion();
    writeFileSync(ARCHIVO, JSON.stringify({ offsetMs: null, medidoEn: 'x' }), 'utf8');
    expect(medicionActual()).toBeNull();
  });
});

describe('la medicion contra el servidor', () => {
  it('lee la cabecera Date y guarda el desfase', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-01T17:10:00.000Z')); // diez minutos adelantado
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(respuestaDe('Tue, 01 Sep 2026 17:00:00 GMT'))
    );

    const medicion = await medirElReloj('https://ejemplo.supabase.co', 'anon');

    expect(medicion?.offsetMs).toBe(10 * MINUTO);
    // Fechada en hora del SERVIDOR: fecharla con el reloj local seria fechar
    // el diagnostico con el enfermo.
    expect(medicion?.medidoEn).toBe('2026-09-01T17:00:00.000Z');
    // Y en el disco, para que sobreviva a un reinicio sin red.
    expect(JSON.parse(readFileSync(ARCHIVO, 'utf8')).offsetMs).toBe(10 * MINUTO);
  });

  it('un portal cautivo que contesta 200 NO cuenta como servidor', async () => {
    // El wifi del hotel devuelve 200 con su propia cabecera Date. Creerle
    // seria medir contra el reloj del hotel, que puede estar peor que el
    // nuestro. Lo unico que prueba que hablamos con Supabase es el cuerpo.
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(respuestaDe('Tue, 01 Sep 2026 12:00:00 GMT', '<html>Iniciá sesión</html>'))
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await medirElReloj('https://ejemplo.supabase.co', 'anon')).toBeNull();
    expect(medicionActual()).toBeNull();
  });

  it('un 401 no se usa para medir, aunque traiga la cabecera', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(respuestaDe('Tue, 01 Sep 2026 12:00:00 GMT', 'no', 401))
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await medirElReloj('https://ejemplo.supabase.co', 'anon')).toBeNull();
  });

  it('una respuesta sin cabecera Date no inventa un numero', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"name":"GoTrue"}')));

    expect(await medirElReloj('https://ejemplo.supabase.co', 'anon')).toBeNull();
  });

  it('sin red no se mide, y la medicion vieja NO se pierde', async () => {
    // Es el caso de todos los dias: se midio al abrir, se cayo internet, y las
    // ordenes del resto del turno se siguen sellando con el offset conocido.
    guardarMedicion({ offsetMs: 7_000, medidoEn: '2026-09-01T12:00:00.000Z' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await medirElReloj('https://ejemplo.supabase.co', 'anon')).toBeNull();
    expect(offsetConocido()).toBe(7_000);
  });
});

describe('lo que cruza el IPC', () => {
  it('mide una sola vez por arranque', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-01T17:00:00.000Z'));
    const llamado = vi
      .fn()
      .mockResolvedValue(respuestaDe('Tue, 01 Sep 2026 17:00:00 GMT'));
    vi.stubGlobal('fetch', llamado);
    vi.stubEnv('SUPABASE_URL', 'https://ejemplo.supabase.co');
    vi.stubEnv('SUPABASE_ANON_KEY', 'anon');

    await estadoDelReloj();
    await estadoDelReloj();
    await estadoDelReloj();

    // Una pila de CMOS muerta deja la hora mal DESDE el arranque y no se mueve
    // despues; medir en cada pintado seria trafico por nada.
    expect(llamado).toHaveBeenCalledTimes(1);
  });

  it('pero si esta corrido vuelve a medir, para que el aviso pueda irse', async () => {
    // El aviso pide corregir la hora en Windows. Si despues de corregirla
    // siguiera puesto hasta reiniciar la app, la proxima vez nadie le hace
    // caso. Un reloj que esta bien no se rompe solo; uno que esta mal se
    // espera que cambie, y por eso la asimetria.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-01T17:20:00.000Z')); // veinte minutos
    const llamado = vi
      .fn()
      .mockResolvedValue(respuestaDe('Tue, 01 Sep 2026 17:00:00 GMT'));
    vi.stubGlobal('fetch', llamado);
    vi.stubEnv('SUPABASE_URL', 'https://ejemplo.supabase.co');
    vi.stubEnv('SUPABASE_ANON_KEY', 'anon');

    expect((await estadoDelReloj())?.corrido).toBe(true);

    // Alguien corrige la hora de Windows: ahora el reloj local coincide.
    vi.setSystemTime(new Date('2026-09-01T17:05:00.000Z'));
    llamado.mockResolvedValue(respuestaDe('Tue, 01 Sep 2026 17:05:00 GMT'));

    expect(await estadoDelReloj()).toEqual({
      offsetMs: 0,
      medidoEn: '2026-09-01T17:05:00.000Z',
      corrido: false
    });
    expect(llamado).toHaveBeenCalledTimes(2);

    // Y una vez en hora, deja de preguntar.
    await estadoDelReloj();
    expect(llamado).toHaveBeenCalledTimes(2);
  });

  it('dice si esta corrido, no solo cuanto', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-01T17:20:00.000Z')); // veinte minutos
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(respuestaDe('Tue, 01 Sep 2026 17:00:00 GMT'))
    );
    vi.stubEnv('SUPABASE_URL', 'https://ejemplo.supabase.co');
    vi.stubEnv('SUPABASE_ANON_KEY', 'anon');

    expect(await estadoDelReloj()).toEqual({
      offsetMs: 20 * MINUTO,
      medidoEn: '2026-09-01T17:00:00.000Z',
      corrido: true
    });
  });

  it('sin configuracion no explota: devuelve null', async () => {
    // `pnpm dev` sin .env, o una PC recien instalada. La app tiene que abrir.
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_ANON_KEY', '');
    const llamado = vi.fn();
    vi.stubGlobal('fetch', llamado);

    expect(await estadoDelReloj()).toBeNull();
    expect(llamado).not.toHaveBeenCalled();
  });
});

/**
 * Y LO MISMO CONTRA DEV, que es lo unico que prueba que la cabecera existe.
 *
 *   E2E=1 pnpm test apps/kiosk/electron/clockOffset
 *
 * Todo lo de arriba corre contra un `fetch` simulado, o sea contra una
 * respuesta que escribi yo. Que Supabase mande `Date`, que el cuerpo del health
 * diga GoTrue y que el viaje entre en los diez segundos son tres cosas del
 * servidor de verdad, y ninguna se puede afirmar desde un mock.
 */
const env = Object.fromEntries(
  [...leerArchivo('.env', 'utf8').matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [
    k,
    (v ?? '').trim()
  ])
) as Record<string, string>;

describe.skipIf(process.env['E2E'] !== '1')('contra el servidor de verdad', () => {
  it('mide un desfase real y esta PC no esta corrida', async () => {
    const medicion = await medirElReloj(
      env['SUPABASE_URL'] as string,
      env['SUPABASE_ANON_KEY'] as string
    );

    // Null significaria que falto la cabecera, que el cuerpo no dijo GoTrue o
    // que el viaje paso los diez segundos. Las tres son fallos reales.
    expect(medicion).not.toBeNull();
    console.log('desfase de esta PC contra dev ->', medicion?.offsetMs, 'ms');

    // Esta maquina esta en hora, asi que el aviso NO tiene que aparecer. Si
    // algun dia falla aca, o el reloj se corrio de verdad o la cuenta se rompio
    // — y las dos valen la pena mirarlas.
    expect(estaCorrido(medicion?.offsetMs ?? 0)).toBe(false);
  }, 30000);
});
