import { describe, expect, it } from 'vitest';
import { numeroVisible, uuidV7 } from './ids.js';
import { idSchema } from './schemas/vocabulary.js';

const ceros = (): Uint8Array => new Uint8Array(10);
const unos = (): Uint8Array => new Uint8Array(10).fill(0xff);

describe('uuidV7', () => {
  it('tiene la forma que idSchema acepta', () => {
    expect(idSchema.safeParse(uuidV7()).success).toBe(true);
  });

  /**
   * La version y la variante son las dos cosas que un uuid mal armado se lleva
   * puestas, y las dos se ven en un digito fijo. Con todo el azar en 1 y con
   * todo en 0 tienen que salir iguales: si dependieran del azar, no serian la
   * version ni la variante.
   */
  it('marca la version 7 y la variante 10, pase lo que pase con el azar', () => {
    for (const fuente of [ceros, unos]) {
      const id = uuidV7(0x018f_0000_0000, fuente);
      expect(id[14]).toBe('7');
      expect('89ab').toContain(id[19]);
    }
  });

  /**
   * LO QUE HACE QUE VALGA LA PENA: el orden. Dos ids de milisegundos distintos
   * se ordenan como texto igual que en el tiempo, y eso solo es cierto si los
   * 48 bits de arriba estan bien puestos.
   */
  it('sale ordenado por tiempo al compararlo como texto', () => {
    const antes = uuidV7(1_700_000_000_000, ceros);
    const despues = uuidV7(1_700_000_000_001, ceros);
    expect(antes < despues).toBe(true);
  });

  it('mantiene el orden cruzando el borde de los 24 bits de abajo', () => {
    // 0xffffff milisegundos: el punto donde la mitad baja se desborda en la
    // alta. Una cuenta con `<<` en vez de division falla exactamente aca.
    const antes = uuidV7(0xffffff, ceros);
    const despues = uuidV7(0x1000000, ceros);
    expect(antes < despues).toBe(true);
  });

  it('escribe el milisegundo tal cual en los primeros doce digitos', () => {
    const id = uuidV7(0x0123456789ab, ceros);
    expect(id.slice(0, 13)).toBe('01234567-89ab');
  });

  it('dos seguidos del mismo milisegundo son distintos', () => {
    const a = uuidV7();
    const b = uuidV7();
    expect(a).not.toBe(b);
  });

  it('no acepta una fuente de azar corta', () => {
    expect(() => uuidV7(0, () => new Uint8Array(4))).toThrow(/menos de 10 bytes/);
  });

  it('no acepta un instante anterior al epoch', () => {
    expect(() => uuidV7(-1)).toThrow(/antes del epoch/);
  });

  it('mil seguidos no repiten ninguno', () => {
    const vistos = new Set(Array.from({ length: 1000 }, () => uuidV7()));
    expect(vistos.size).toBe(1000);
  });
});

describe('el numero visible de una orden', () => {
  /**
   * El numero se GRITA. Todo lo que no se pronuncia estorba: el prefijo es
   * igual en todas las ordenes de esta maquina y los ceros no suenan.
   */
  it('es el consecutivo pelado, para poder decirlo en voz alta', () => {
    expect(numeroVisible('K1', 42)).toBe('42');
    expect(numeroVisible('K1', 7)).toBe('7');
    expect(numeroVisible('K1', 1)).toBe('1');
  });

  it('no le pone ceros adelante', () => {
    expect(numeroVisible('K1', 7)).not.toContain('0');
  });

  /**
   * `seq` se reinicia cada dia de negocio, asi que esto no deberia pasar. Y si
   * pasa, el numero crece: truncarlo produciria dos ordenes con el mismo
   * numero el mismo dia, que es el unico fallo de verdad que este texto puede
   * causar.
   */
  it('pasado el 999 sigue creciendo en vez de truncar', () => {
    expect(numeroVisible('K2', 1000)).toBe('1000');
  });

  /**
   * HOY EL PREFIJO NO SE USA, y el parametro sigue ahi a proposito: es el
   * unico sitio donde habria que volver a meterlo el dia que haya dos cajas.
   */
  it('todavia no distingue entre maquinas', () => {
    expect(numeroVisible('K2', 42)).toBe(numeroVisible('K1', 42));
  });
});
