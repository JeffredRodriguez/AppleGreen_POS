import { mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Se simula `electron` y NADA MAS: es la frontera (TESTING 12). El sistema de
 * archivos se usa de verdad, contra un directorio temporal, porque simularlo
 * probaria el simulacro y no el codigo.
 *
 * `safeStorage` se reemplaza por un cifrado de mentira —invertir los bytes—
 * que alcanza para lo que hay que probar: que lo guardado NO queda en claro y
 * que vuelve igual al leerlo.
 */
const carpeta = mkdtempSync(join(tmpdir(), 'agk-sesion-'));
let sePuedeCifrar = true;

vi.mock('electron', () => ({
  app: { getPath: () => carpeta },
  safeStorage: {
    isEncryptionAvailable: () => sePuedeCifrar,
    encryptString: (texto: string) =>
      Buffer.from([...Buffer.from(texto, 'utf8')].map((b) => b ^ 0xff)),
    decryptString: (buffer: Buffer) =>
      Buffer.from([...buffer].map((b) => b ^ 0xff)).toString('utf8')
  }
}));

const { borrarSesion, guardarSesion, leerSesion, sePuedeGuardar } = await import(
  './sessionStore.js'
);

const SESION = {
  empleadoId: '01930000-1111-7000-8000-000000000001',
  nombre: 'Jafet Duarte',
  rol: 'owner' as const,
  accessToken: 'access',
  refreshToken: 'refresh-de-larga-vida',
  expiresAt: 1788240000,
  guardadaEn: '2026-09-01T00:00:00.000Z'
};

const archivo = join(carpeta, 'sesion.bin');

beforeEach(() => {
  sePuedeCifrar = true;
  borrarSesion();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('guardar y volver a leer', () => {
  it('la sesion vuelve igual', () => {
    guardarSesion(SESION);

    expect(leerSesion()).toEqual(SESION);
  });

  it('lo escrito NO queda en claro', () => {
    guardarSesion(SESION);

    // Es la razon entera de usar safeStorage: un refresh token de larga vida en
    // un archivo legible es peor que no guardar nada.
    const crudo = require('node:fs').readFileSync(archivo, 'utf8') as string;
    expect(crudo).not.toContain('refresh-de-larga-vida');
    expect(crudo).not.toContain('Jafet');
  });

  it('sin sesion guardada devuelve null', () => {
    expect(leerSesion()).toBeNull();
  });

  it('salir borra el archivo', () => {
    guardarSesion(SESION);
    expect(existsSync(archivo)).toBe(true);

    borrarSesion();

    expect(existsSync(archivo)).toBe(false);
    expect(leerSesion()).toBeNull();
  });

  it('borrar dos veces no explota', () => {
    borrarSesion();
    expect(() => borrarSesion()).not.toThrow();
  });
});

describe('cuando el sistema no puede cifrar', () => {
  it('NO guarda nada', () => {
    sePuedeCifrar = false;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(guardarSesion(SESION)).toBe(false);
    expect(existsSync(archivo)).toBe(false);
  });

  it('lo dice, en vez de fallar en silencio', () => {
    sePuedeCifrar = false;
    const aviso = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    guardarSesion(SESION);

    expect(aviso).toHaveBeenCalled();
    expect(sePuedeGuardar()).toBe(false);
  });
});

describe('un archivo que no se puede leer no tumba la app', () => {
  it('devuelve null ante contenido corrupto', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    writeFileSync(archivo, Buffer.from([1, 2, 3]));

    // El usuario de Windows cambio, o el archivo se corrompio. No hay de que
    // recuperarse: se vuelve a teclear el PIN.
    expect(leerSesion()).toBeNull();
  });

  it('devuelve null ante una sesion vieja sin refresh token', () => {
    // Una version anterior del archivo sobreviviendo a una actualizacion es el
    // caso que un `as` no detecta.
    const viejo = Buffer.from([...Buffer.from(JSON.stringify({ nombre: 'X' }), 'utf8')].map((b) => b ^ 0xff));
    writeFileSync(archivo, viejo);

    expect(leerSesion()).toBeNull();
  });
});

afterEach(() => {
  rmSync(archivo, { force: true });
});
