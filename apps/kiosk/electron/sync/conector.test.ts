import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConectorDeSync, desempacarLaFila, esPermanente, peticionDeCrudo } from './conector.js';
import type { OperacionCruda } from './agrupar.js';

/**
 * QUE SE REINTENTA Y QUE NO.
 *
 * Es la decision que separa "una cola que nunca vacia" de "una venta perdida en
 * silencio" (README 5.11). Las dos son malas, y la unica forma de no caer en
 * ninguna es distinguir bien.
 */
describe('esPermanente', () => {
  it('un 4xx no se reintenta: el dato esta mal o el permiso no existe', () => {
    for (const status of [400, 403, 404, 409, 422]) {
      expect(esPermanente(status)).toBe(true);
    }
  });

  it('el 42501 de RLS es permanente: reintentarlo no va a abrir la puerta', () => {
    expect(esPermanente(403)).toBe(true);
  });

  it('un 401 SI se reintenta: el token vencio, el dato esta bien', () => {
    // La primera version lo trataba como permanente, y eso mandaba una VENTA
    // COBRADA al buzon por haberse vencido un token — sacandola de la cola,
    // para que solo existiera como un elemento a reintentar a mano. Es
    // exactamente lo que el buzon no tiene que contener.
    expect(esPermanente(401)).toBe(false);
  });

  it('401 y 403 se distinguen, aunque los dos suenen a permiso', () => {
    // 401 es "no se quien sos" -> refresca y segui. 403 es "se quien sos y no
    // podes" -> RLS, y eso no lo arregla un reintento.
    expect(esPermanente(401)).toBe(false);
    expect(esPermanente(403)).toBe(true);
  });

  it('un 5xx SI se reintenta: es "todavia no"', () => {
    for (const status of [500, 502, 503, 504]) {
      expect(esPermanente(status)).toBe(false);
    }
  });

  it('el 429 es 4xx pero significa "despues", asi que se reintenta', () => {
    // La excepcion que confirma la regla. Mandarlo al buzon seria descartar una
    // venta buena por haber preguntado muy seguido.
    expect(esPermanente(429)).toBe(false);
  });

  it('un 2xx nunca es un rechazo', () => {
    for (const status of [200, 201, 204]) {
      expect(esPermanente(status)).toBe(false);
    }
  });
});

/**
 * LA FORMA DE LA PETICION DEL CATALOGO.
 *
 * Equivocarse aca no produce un error: produce una fila NUEVA en vez de una
 * editada, y nadie lo mira hasta que hay dos productos iguales con precios
 * distintos.
 */
describe('peticionDeCrudo', () => {
  const config = { supabaseUrl: 'https://x.dev', anonKey: 'anon', powersyncUrl: 'wss://x' };
  const ID = '01930000-5555-7000-8000-000000000001';

  it('un PUT va a la tabla y crea', () => {
    const op: OperacionCruda = { op: 'PUT', table: 'products', id: ID, opData: { name: 'Café' } };
    const { url, init } = peticionDeCrudo(config, op, 'tok');
    expect(url).toBe('https://x.dev/rest/v1/products');
    expect(init.method).toBe('POST');
  });

  it('un PATCH apunta a LA FILA, no a la tabla', () => {
    const op: OperacionCruda = { op: 'PATCH', table: 'products', id: ID, opData: { price: 1 } };
    const { url, init } = peticionDeCrudo(config, op, 'tok');
    expect(url).toBe(`https://x.dev/rest/v1/products?id=eq.${ID}`);
    expect(init.method).toBe('PATCH');
  });

  /** Sin esto, reenviar un PUT que ya habia entrado vuelve con 409 y la
      transaccion se traba para siempre. El id lo pone el cliente, asi que el
      reenvio y el original son la misma fila (README 5.17). */
  it('pide fusionar duplicados', () => {
    const op: OperacionCruda = { op: 'PUT', table: 'categories', id: ID };
    expect(peticionDeCrudo(config, op, 'tok').init.headers['Prefer']).toBe(
      'resolution=merge-duplicates'
    );
  });

  it('el id viaja en el cuerpo aunque ya este en la URL', () => {
    const op: OperacionCruda = { op: 'PATCH', table: 'products', id: ID, opData: { price: 1500 } };
    expect(JSON.parse(peticionDeCrudo(config, op, 'tok').init.body)).toEqual({
      price: 1500,
      id: ID
    });
  });

  it('el token va como Bearer y la anon key como apikey', () => {
    const op: OperacionCruda = { op: 'PUT', table: 'products', id: ID };
    const { headers } = peticionDeCrudo(config, op, 'tok').init;
    expect(headers['Authorization']).toBe('Bearer tok');
    expect(headers['apikey']).toBe('anon');
  });
});

/* ==========================================================================
   CUANDO LA RED TIRA EN VEZ DE CONTESTAR.

   `esPermanente` clasifica STATUS, y para eso tiene que haber respuesta. Un
   `fetch` que TIRA no tiene status: se cae antes. Es lo que se ve en el log de
   un dia cualquiera —

       Sync error TypeError: terminated ... SocketError: other side closed
       Sync error [TypeError: fetch failed] ... UNABLE_TO_VERIFY_LEAF_SIGNATURE

   La garantia de `uploadData` entera es una frase: si algo falla a la mitad NO
   se llama a `complete()`, la transaccion se queda en la cola y se reintenta
   entera. Pero eso depende de que la excepcion PROPAGUE, y no lo probaba
   nadie: alcanzaba con que alguien envolviera el `fetch` en un try/catch
   bienintencionado —"para que no se caiga el sync"— para que la venta se
   completara sin haber subido y saliera de la cola para siempre. Sin ruido y
   sin error: la orden simplemente no esta en el servidor.

   OJO CON LA SESION. `uploadData` sale temprano si no hay una, y en un test no
   hay ninguna guardada en disco. La primera version de estos tests pasaba por
   eso —verde sin ejercitar una sola linea de red— y solo se noto al romper el
   codigo a proposito y ver que seguian pasando. Por eso `sesionUtilizable` va
   simulada: sin eso, esto no prueba nada.
   ========================================================================== */

vi.mock('../auth/refrescar.js', () => ({
  sesionUtilizable: () =>
    Promise.resolve({
      accessToken: 'token-de-mentira',
      refreshToken: 'refresh-de-mentira',
      expiresAt: 9_000_000_000,
      empleadoId: '01930000-4444-7000-8000-000000000004',
      nombre: 'María Fernanda Rojas',
      rol: 'owner'
    })
}));

describe('uploadData cuando la red se cae', () => {
  const CONFIG = {
    supabaseUrl: 'https://ejemplo.supabase.co',
    anonKey: 'anon-de-mentira',
    powersyncUrl: 'https://ejemplo.powersync.journeyapps.com'
  };

  const ORDEN = '01930000-4444-7000-8000-000000000001';
  const LINEA = '01930000-4444-7000-8000-000000000002';
  const PAGO = '01930000-4444-7000-8000-000000000003';
  const EMPLEADO = '01930000-4444-7000-8000-000000000004';
  const PRODUCTO = '01930000-4444-7000-8000-000000000005';

  /** Las tres filas de una venta cobrada, como salen de la cola. */
  const laVenta = () => [
    {
      op: 'PUT',
      table: 'orders',
      id: ORDEN,
      opData: {
        device_id: 'K1',
        seq: 7,
        order_source: 'admin',
        order_type: 'dine_in',
        status: 'pending',
        subtotal: 9900,
        discount_total: 0,
        tax_total: 0,
        total: 9900,
        business_day: '2026-09-05',
        employee_id: EMPLEADO,
        created_at: '2026-09-05T15:02:28.000Z',
        ticket_document: '{}'
      }
    },
    {
      op: 'PUT',
      table: 'order_items',
      id: LINEA,
      opData: {
        order_id: ORDEN,
        product_id: PRODUCTO,
        qty: 2,
        unit_price: 4950,
        line_total: 9900,
        variant_selection: '[]'
      }
    },
    {
      op: 'PUT',
      table: 'order_payments',
      id: PAGO,
      opData: { order_id: ORDEN, method: 'cash', amount: 9900 }
    }
  ];

  /** Una base con UNA transaccion esperando, que anota si la completaron. */
  function baseConUnaVenta() {
    const completada = { veces: 0 };
    const db = {
      getNextCrudTransaction: () =>
        Promise.resolve({
          crud: laVenta(),
          complete: () => {
            completada.veces += 1;
            return Promise.resolve();
          }
        })
    };
    return { db: db as never, completada };
  }

  /** El error exacto que tira undici cuando se cae la conexion. */
  const comoSeCaeDeVerdad = (): never => {
    const caida = new TypeError('terminated');
    (caida as { cause?: unknown }).cause = Object.assign(new Error('other side closed'), {
      code: 'UND_ERR_SOCKET'
    });
    throw caida;
  };

  let fetchDeVerdad: typeof globalThis.fetch;

  beforeEach(() => {
    fetchDeVerdad = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = fetchDeVerdad;
  });

  it('llega a la red: el test de abajo no pasa por no haber intentado', async () => {
    // EL TEST DEL TEST. Los dos que siguen afirman que algo NO paso, y una
    // afirmacion negativa se cumple sola cuando el codigo salio antes de
    // empezar. Este fija que la venta SI llego hasta el RPC.
    const { db } = baseConUnaVenta();
    const pedidos: string[] = [];
    globalThis.fetch = ((url: string) => {
      pedidos.push(String(url));
      return comoSeCaeDeVerdad();
    }) as unknown as typeof globalThis.fetch;

    const conector = new ConectorDeSync(CONFIG, () => Promise.resolve());
    await conector.uploadData(db).catch(() => undefined);

    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]).toContain('/rest/v1/rpc/create_order');
  });

  it('NO completa la transaccion: la venta se queda en la cola', async () => {
    const { db, completada } = baseConUnaVenta();
    globalThis.fetch = (() => comoSeCaeDeVerdad()) as unknown as typeof globalThis.fetch;

    const conector = new ConectorDeSync(CONFIG, () => Promise.resolve());
    // Que tire o que vuelva no es lo que se prueba —el SDK reintenta igual—.
    // Lo que NO puede pasar es que la transaccion quede completada.
    await conector.uploadData(db).catch(() => undefined);

    expect(completada.veces).toBe(0);
  });

  it('NO escribe el buzon: un cable flojo no es una venta rechazada', async () => {
    // El buzon existe para lo que NUNCA va a entrar (README 5.11). Anotar ahi
    // una caida de red la duplicaria una vez por reintento, con un id nuevo
    // cada vez, y llenaria de ruido el unico sitio donde hay que mirar cuando
    // algo se perdio de verdad.
    const { db } = baseConUnaVenta();
    const buzon = vi.fn(() => Promise.resolve());
    globalThis.fetch = (() => comoSeCaeDeVerdad()) as unknown as typeof globalThis.fetch;

    const conector = new ConectorDeSync(CONFIG, buzon);
    await conector.uploadData(db).catch(() => undefined);

    expect(buzon).not.toHaveBeenCalled();
  });

  it('un 5xx tampoco completa, y ese SI trae respuesta', async () => {
    // El otro lado de la moneda: el servidor contesta pero con "todavia no".
    // Pasa por `esPermanente` en vez de por la excepcion, y tiene que terminar
    // en el mismo sitio — la venta esperando en la cola.
    const { db, completada } = baseConUnaVenta();
    const buzon = vi.fn(() => Promise.resolve());
    globalThis.fetch = (() =>
      Promise.resolve(new Response('se cayo', { status: 503 }))) as typeof globalThis.fetch;

    const conector = new ConectorDeSync(CONFIG, buzon);
    await conector.uploadData(db).catch(() => undefined);

    expect(completada.veces).toBe(0);
    expect(buzon).not.toHaveBeenCalled();
  });
});

/**
 * LO QUE BAJA SERIALIZADO TIENE QUE SUBIR DESEMPACADO (TESTING capa 3).
 *
 * La replica solo sabe de text, integer y real, asi que un `integer[]` y un
 * `jsonb` viven ahi como texto. Postgres rechaza el arreglo con un 400 y
 * ACEPTA el jsonb como cadena — y esa segunda es la peligrosa: entra sin error
 * y lo guardado no es el objeto.
 *
 * Medido en dev: `promotions` vacia en el servidor y un «2x1 En Mangosta» en
 * el buzon con «malformed array literal: "[2]"».
 */
describe('desempacarLaFila', () => {
  it('el arreglo de dias vuelve a ser un arreglo', () => {
    const fila = desempacarLaFila('promotions', { name: 'x', days_of_week: '[2]' });
    expect(fila?.['days_of_week']).toEqual([2]);
  });

  it('la regla vuelve a ser un objeto, no una cadena', () => {
    const fila = desempacarLaFila('promotions', {
      rule: '{"kind":"buy_x_get_y","buyQty":2,"freeQty":1}'
    });
    expect(fila?.['rule']).toEqual({ kind: 'buy_x_get_y', buyQty: 2, freeQty: 1 });
    expect(typeof fila?.['rule']).toBe('object');
  });

  it('lo que no es de esas columnas no se toca', () => {
    const fila = desempacarLaFila('promotions', { name: '[no soy un arreglo]', priority: 10 });
    expect(fila?.['name']).toBe('[no soy un arreglo]');
    expect(fila?.['priority']).toBe(10);
  });

  it('las demas tablas pasan enteras', () => {
    const fila = { rule: '{"a":1}', days_of_week: '[2]' };
    expect(desempacarLaFila('products', fila)).toEqual(fila);
  });

  /* Vacio es null y no `[]`: "sin dias" es que la promo vale todos los dias, y
     un arreglo vacio en Postgres dice lo contrario. */
  it('el texto vacio se manda como null', () => {
    expect(desempacarLaFila('promotions', { days_of_week: '' })?.['days_of_week']).toBeNull();
  });

  /**
   * NO SE INVENTA NADA. Un texto roto se manda como estaba: el motivo de
   * verdad del servidor en el buzon sirve mas que un `[]` puesto aca, que
   * perderia el dato sin que nadie se entere.
   */
  it('lo que no se puede leer se manda tal cual', () => {
    expect(desempacarLaFila('promotions', { days_of_week: 'lunes' })?.['days_of_week']).toBe('lunes');
    expect(desempacarLaFila('promotions', { days_of_week: '{"no":"soy un arreglo"}' })?.['days_of_week'])
      .toBe('{"no":"soy un arreglo"}');
  });

  it('lo que ya viene desempacado se deja en paz', () => {
    const fila = desempacarLaFila('promotions', { days_of_week: [3], rule: { kind: 'x' } });
    expect(fila?.['days_of_week']).toEqual([3]);
    expect(fila?.['rule']).toEqual({ kind: 'x' });
  });

  it('sin fila no hay nada que desempacar', () => {
    expect(desempacarLaFila('promotions', null)).toBeNull();
  });
});
