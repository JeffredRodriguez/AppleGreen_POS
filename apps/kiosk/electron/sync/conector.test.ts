import { describe, expect, it } from 'vitest';
import { esPermanente, peticionDeCrudo } from './conector.js';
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
