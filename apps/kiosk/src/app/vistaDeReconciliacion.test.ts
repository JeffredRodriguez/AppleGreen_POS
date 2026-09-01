import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Comparacion } from './Ajustes.js';
import type { Informe } from './puente.js';

/**
 * LA PANTALLA DE LA RECONCILIACION.
 *
 * La comparacion en si ya esta probada en el proceso principal. Lo que se
 * prueba aca es lo unico que agrega la pantalla y que puede estar al reves: que
 * marque las filas que estan mal.
 *
 * Y "mal" quiere decir dos cosas segun la fila. Las tres de arriba se comparan
 * contra el servidor; las tres de abajo son de esta PC nada mas y lo que esta
 * mal es que NO sean cero. Un buzon con algo adentro dibujado como una fila
 * tranquila es justo el error que hace que nadie mire la pantalla.
 *
 * Se renderiza a texto con `react-dom/server`, sin jsdom.
 */

const limpio: Informe = {
  dia: '2026-09-01',
  veredicto: 'cuadra',
  ordenes: { local: 12, servidor: 12 },
  totales: { local: 118800, servidor: 118800 },
  pagos: { local: 14, servidor: 14 },
  faltanEnElServidor: [],
  faltanEnLocal: [],
  totalesDistintos: [],
  enLaCola: 0,
  enElBuzon: 0,
  sinTurno: [],
  cierreEsperando: null
};

const dibujar = (informe: Informe): string => renderToStaticMarkup(Comparacion({ informe }));

/** Cuantas filas quedaron marcadas como mal. */
const marcadas = (html: string): number => (html.match(/data-bien="no"/g) ?? []).length;

describe('cuando cuadra', () => {
  it('no marca ninguna fila', () => {
    expect(marcadas(dibujar(limpio))).toBe(0);
  });

  it('dice que cuadra, sin rodeos', () => {
    expect(dibujar(limpio)).toContain('Cuadra');
  });

  it('no dibuja listas vacias', () => {
    // Tres encabezados de lista con nada abajo son ruido: la pantalla se lee
    // peor y parece que algo falta cuando no falta nada.
    expect(dibujar(limpio)).not.toContain('no llegaron al servidor');
    expect(dibujar(limpio)).not.toContain('Sin turno de caja</h3>');
  });
});

describe('cuando no cuadra', () => {
  it('marca la fila que difiere y solo esa', () => {
    const html = dibujar({
      ...limpio,
      veredicto: 'no-cuadra',
      ordenes: { local: 13, servidor: 12 },
      faltanEnElServidor: ['abc']
    });

    expect(marcadas(html)).toBe(1);
    expect(html).toContain('abc');
  });

  it('LAS TRES DE ABAJO SE MARCAN CUANDO NO SON CERO', () => {
    // No se comparan contra nada, asi que la regla es otra. Con la regla de
    // arriba —"coincide con el servidor"— estas tres nunca se marcaban, y un
    // rechazo en el buzon se veia igual de tranquilo que un cero.
    const html = dibujar({ ...limpio, veredicto: 'no-cuadra', enElBuzon: 1 });

    expect(marcadas(html)).toBe(1);
  });

  it('las seis a la vez', () => {
    const html = dibujar({
      ...limpio,
      veredicto: 'no-cuadra',
      ordenes: { local: 14, servidor: 13 },
      totales: { local: 187400, servidor: 177500 },
      pagos: { local: 16, servidor: 15 },
      enLaCola: 2,
      enElBuzon: 1,
      sinTurno: ['xyz']
    });

    expect(marcadas(html)).toBe(6);
  });
});

describe('los montos', () => {
  it('se escriben como colones, no como enteros pelados', () => {
    // 187400 en una pantalla de caja no lo lee nadie.
    expect(dibujar({ ...limpio, totales: { local: 187400, servidor: 187400 } })).toContain(
      '₡187 400'
    );
  });

  it('y los conteos NO llevan simbolo de plata', () => {
    // Catorce pagos no son catorce colones.
    const html = dibujar(limpio);
    expect(html).toContain('>14<');
  });
});

describe('el cierre frenado', () => {
  it('se dice cuando hay uno, con cuantas ventas espera', () => {
    // Sin esto, una cola frenada se ve como "2 sin subir" y nadie sabe por que.
    const html = dibujar({
      ...limpio,
      veredicto: 'no-cuadra',
      enLaCola: 2,
      cierreEsperando: { turnoId: 't', faltan: ['a', 'b'], desde: '2026-09-01T23:12:00.000Z' }
    });

    expect(html).toContain('cierre de caja');
    expect(html).toContain('2 venta(s)');
  });

  it('y no se inventa uno cuando no lo hay', () => {
    expect(dibujar(limpio)).not.toContain('cierre de caja');
  });
});
