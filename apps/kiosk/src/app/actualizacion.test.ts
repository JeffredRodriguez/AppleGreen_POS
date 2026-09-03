import { describe, expect, it } from 'vitest';
import { PORQUE_FALLO, comoVaLaBajada, cuandoSeBusco, enMegas } from './actualizacion.js';
import type { Actualizaciones } from './puente.js';

const BAJANDO: Actualizaciones = {
  estado: 'downloading',
  versionActual: '0.6.0',
  version: '0.6.1',
  notas: null,
  publicadaEn: null,
  bytes: null,
  porcentaje: 14,
  bajados: 13 * 1024 * 1024,
  total: 92 * 1024 * 1024,
  bytesPorSegundo: 1024 * 1024,
  motivo: null,
  buscadoEn: null
};

describe('enMegas', () => {
  it('un decimal, siempre', () => {
    expect(enMegas(92 * 1024 * 1024)).toBe('92.0 MB');
    expect(enMegas(8_650_752)).toBe('8.3 MB');
  });

  /**
   * Vacio y no '0.0 MB': el tamaño lo manda GitHub en el `latest.yml` y puede
   * no venir. Un cero se lee como "pesa nada" y hace dudar de la descarga
   * entera; un hueco no dice nada, que es exactamente lo que se sabe.
   */
  it('sin tamaño no inventa un cero', () => {
    expect(enMegas(null)).toBe('');
    expect(enMegas(0)).toBe('');
  });
});

describe('comoVaLaBajada', () => {
  it('bajado, total y velocidad', () => {
    expect(comoVaLaBajada(BAJANDO)).toBe('13.0 de 92.0 MB · 1.0 MB/s');
  });

  /**
   * El PRIMER avance llega con `bytesPerSecond` en cero, y un "0.0 MB/s"
   * debajo de una barra que ya se movio se lee como una descarga trabada.
   */
  it('sin velocidad todavia, no la escribe', () => {
    expect(comoVaLaBajada({ ...BAJANDO, bytesPorSegundo: 0 })).toBe('13.0 de 92.0 MB');
  });

  it('sin total, dice lo que lleva', () => {
    expect(comoVaLaBajada({ ...BAJANDO, total: 0, bytesPorSegundo: 0 })).toBe('13.0 MB');
  });
});

describe('cuandoSeBusco', () => {
  const AHORA = 1_788_240_000_000;
  const min = (n: number): number => AHORA - n * 60_000;

  it('nunca', () => {
    expect(cuandoSeBusco(null, AHORA)).toBe('Todavía no se buscó.');
  });

  it('recien, minutos, horas y dias', () => {
    expect(cuandoSeBusco(min(0.5), AHORA)).toBe('Se buscó recién.');
    expect(cuandoSeBusco(min(14), AHORA)).toBe('Se buscó hace 14 min.');
    expect(cuandoSeBusco(min(60 * 3), AHORA)).toBe('Se buscó hace 3 h.');
    expect(cuandoSeBusco(min(60 * 24), AHORA)).toBe('Se buscó ayer.');
    expect(cuandoSeBusco(min(60 * 24 * 5), AHORA)).toBe('Se buscó hace 5 días.');
  });

  /**
   * LA PC DEL NEGOCIO TIENE EL RELOJ CORRIDO (README 5.5), y `buscadoEn` lo
   * pone el main con `Date.now()`. Si el reloj se atrasa entre una busqueda y
   * la siguiente, la resta da negativo — y "hace -3 min" es peor que no decir
   * nada. Cae en "recien", que es lo unico cierto que se puede afirmar.
   */
  it('con el reloj corrido hacia atras, no dice un negativo', () => {
    expect(cuandoSeBusco(AHORA + 600_000, AHORA)).toBe('Se buscó recién.');
  });
});

/**
 * LOS CINCO MOTIVOS TIENEN TEXTO, y son los cinco del README 5.9.
 *
 * El tipo ya obliga a que la tabla este completa —es un `Record`, no un objeto
 * suelto—, asi que esto no prueba el compilador: prueba que los textos digan
 * QUE HACER. Un motivo cuyo texto no se distingue de otro convierte cinco
 * caminos en uno, que es justo lo que la clasificacion del main evita.
 */
describe('los textos de los fallos', () => {
  it('estan los cinco y ninguno esta vacio', () => {
    expect(Object.keys(PORQUE_FALLO).sort()).toEqual([
      'network',
      'no_releases',
      'not_configured',
      'unauthorized',
      'unknown'
    ]);
    for (const texto of Object.values(PORQUE_FALLO)) expect(texto.length).toBeGreaterThan(20);
  });

  it('no hay dos iguales', () => {
    const textos = Object.values(PORQUE_FALLO);
    expect(new Set(textos).size).toBe(textos.length);
  });

  /**
   * Los dos que necesitan a una persona lo dicen; los dos que se arreglan
   * solos, tambien. Sin esto, "avisá a soporte" podria irse a `network` en
   * una edicion distraida y el local llamaria por cada corte de internet.
   */
  it('solo los que necesitan a alguien mandan avisar', () => {
    expect(PORQUE_FALLO.unauthorized).toContain('soporte');
    expect(PORQUE_FALLO.not_configured).toContain('soporte');
    expect(PORQUE_FALLO.network).not.toContain('soporte');
    expect(PORQUE_FALLO.no_releases).not.toContain('soporte');
    expect(PORQUE_FALLO.unknown).not.toContain('soporte');
  });
});
