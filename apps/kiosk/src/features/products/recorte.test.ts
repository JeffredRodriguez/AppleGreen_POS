import { describe, expect, it } from 'vitest';
import {
  CALIDAD_INICIAL,
  CALIDAD_MINIMA,
  LADO,
  OBJETIVO_BYTES,
  areaDeOrigen,
  arrastreEnElOrigen,
  encuadreInicial,
  escalaMinima,
  siguienteCalidad
} from './recorte.js';

describe('la escala minima', () => {
  it('se calcula con el lado corto, no con el largo', () => {
    // Una foto apaisada de 1600x900: el lado corto es 900.
    expect(escalaMinima(1600, 900)).toBeCloseTo(LADO / 900);
  });

  it('no divide por cero con una imagen sin tamaño', () => {
    expect(escalaMinima(0, 0)).toBe(1);
  });
});

describe('el area que se recorta', () => {
  /**
   * EL BUG QUE ESTA FUNCION EXISTE PARA EVITAR: una franja del fondo metida
   * adentro de la tarjeta porque el encuadre se salio de la foto.
   */
  it('nunca se sale de la foto por la derecha', () => {
    const area = areaDeOrigen(1600, 900, 1, 99999, 0);
    expect(area.x + area.lado).toBeLessThanOrEqual(1600);
  });

  it('nunca se sale por arriba con un desplazamiento negativo', () => {
    const area = areaDeOrigen(1600, 900, 1, -500, -500);
    expect(area.x).toBe(0);
    expect(area.y).toBe(0);
  });

  it('con zoom 1 toma el lado corto entero', () => {
    expect(areaDeOrigen(1600, 900, 1, 0, 0).lado).toBe(900);
  });

  it('con zoom 2 toma la mitad', () => {
    expect(areaDeOrigen(1600, 900, 2, 0, 0).lado).toBe(450);
  });

  /** Un zoom menor que 1 dejaria borde vacio: no se acepta, se sube a 1. */
  it('un zoom de 0.5 se trata como 1', () => {
    expect(areaDeOrigen(1600, 900, 0.5, 0, 0).lado).toBe(
      areaDeOrigen(1600, 900, 1, 0, 0).lado
    );
  });

  /**
   * Una foto mas chica que el cuadro de salida se sube igual: se estira al
   * mostrarla, que es mejor que rechazar la unica foto que hay del plato.
   */
  it('una foto mas chica que 512 no pide mas pixeles de los que tiene', () => {
    const area = areaDeOrigen(300, 200, 1, 0, 0);
    expect(area.lado).toBe(200);
  });
});

describe('el encuadre inicial', () => {
  it('arranca centrado en una foto apaisada', () => {
    const area = encuadreInicial(1600, 900);
    expect(area.lado).toBe(900);
    expect(area.x).toBe((1600 - 900) / 2);
    expect(area.y).toBe(0);
  });

  it('arranca centrado en una foto vertical', () => {
    const area = encuadreInicial(900, 1600);
    expect(area.y).toBe((1600 - 900) / 2);
    expect(area.x).toBe(0);
  });

  it('una foto ya cuadrada no se mueve', () => {
    expect(encuadreInicial(800, 800)).toEqual({ x: 0, y: 0, lado: 800 });
  });
});

describe('el arrastre', () => {
  /**
   * Arrastrar hacia la derecha muestra lo que estaba a la IZQUIERDA: el origen
   * se mueve al reves que el dedo. Con el signo cambiado la foto se va para el
   * lado contrario y se siente rota.
   */
  it('mueve el origen en sentido contrario al dedo', () => {
    expect(arrastreEnElOrigen(10, 900, 300)).toBe(-30);
  });

  it('convierte pixeles de pantalla a pixeles del original', () => {
    // La foto se ve a 300px y su lado visible son 900: cada pixel de pantalla
    // son tres del original.
    expect(arrastreEnElOrigen(-1, 900, 300)).toBe(3);
  });

  it('no explota si todavia no se midio la pantalla', () => {
    expect(arrastreEnElOrigen(10, 900, 0)).toBe(0);
  });
});

describe('bajar la calidad hasta que entre', () => {
  it('no baja nada si ya entro en el objetivo', () => {
    expect(siguienteCalidad(CALIDAD_INICIAL, OBJETIVO_BYTES)).toBeNull();
    expect(siguienteCalidad(CALIDAD_INICIAL, 1_000)).toBeNull();
  });

  it('baja un escalon si se paso', () => {
    const proxima = siguienteCalidad(CALIDAD_INICIAL, OBJETIVO_BYTES + 1);
    expect(proxima).not.toBeNull();
    expect(proxima).toBeLessThan(CALIDAD_INICIAL);
  });

  /**
   * EL PISO. Sin el, una foto con mucho detalle terminaria en calidad 0.05 y el
   * plato no se reconoceria — que es peor que una foto pesada.
   */
  it('nunca baja del piso', () => {
    let calidad: number | null = CALIDAD_INICIAL;
    const visitadas: number[] = [];
    while (calidad !== null) {
      visitadas.push(calidad);
      calidad = siguienteCalidad(calidad, 10 * 1024 * 1024);
    }
    expect(Math.min(...visitadas)).toBeGreaterThanOrEqual(CALIDAD_MINIMA);
  });

  /**
   * El bucle tiene que TERMINAR. Con la resta en coma flotante a secas, el
   * ultimo escalon cae en 0.4999999 y sigue bajando; el redondeo lo evita.
   */
  it('el bucle termina y no gira de mas', () => {
    let calidad: number | null = CALIDAD_INICIAL;
    let vueltas = 0;
    while (calidad !== null && vueltas < 100) {
      calidad = siguienteCalidad(calidad, 10 * 1024 * 1024);
      vueltas += 1;
    }
    expect(vueltas).toBeLessThan(10);
  });

  it('las calidades que prueba son numeros redondos', () => {
    let calidad: number | null = CALIDAD_INICIAL;
    while (calidad !== null) {
      expect(Math.round(calidad * 100) / 100).toBe(calidad);
      calidad = siguienteCalidad(calidad, 10 * 1024 * 1024);
    }
  });
});
