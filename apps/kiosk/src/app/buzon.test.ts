import { describe, expect, it } from 'vitest';
import { comoFue, queEs } from './Buzon.js';

/**
 * LOS DOS TEXTOS DEL BUZÓN, sacados afuera para poder romperlos con un
 * `expect`.
 *
 * No es una prueba de la pantalla —no hay infraestructura de pruebas de
 * componentes en este repo, a propósito— sino de las dos decisiones que la
 * pantalla toma y que se pueden equivocar en silencio:
 *
 *   `queEs`   traduce una clave técnica a algo que diga si esto es urgente.
 *             Equivocarse hace que una VENTA rechazada se lea como un producto
 *             mal escrito, que es la diferencia entre llamar a alguien hoy y
 *             mirarlo la semana que viene.
 *
 *   `comoFue` cuenta lo que pasó en un reintento. Decir «se subieron 3» cuando
 *             fueron cero es peor que no decir nada: se cierra Ajustes creyendo
 *             que quedó resuelto.
 */

describe('qué es lo que quedó rechazado', () => {
  it('traduce la tabla a algo que se entienda', () => {
    expect(queEs('rechazo:orders:PUT')).toBe('Una venta');
    expect(queEs('rechazo:products:PATCH')).toBe('Un producto');
    expect(queEs('rechazo:cash_shifts:PUT')).toBe('Un turno de caja');
  });

  /** La operación no cambia qué es: una venta rechazada es una venta. */
  it('no depende de si era PUT o PATCH', () => {
    expect(queEs('rechazo:orders:PATCH')).toBe(queEs('rechazo:orders:PUT'));
  });

  /**
   * UNA CLAVE QUE NO SE ENTIENDE SE MUESTRA TAL CUAL. Inventarle un nombre
   * bonito a algo que no se reconoció escondería justamente lo que hay que ver.
   */
  it('lo que no reconoce lo muestra crudo', () => {
    expect(queEs('rechazo:tabla_nueva:PUT')).toBe('tabla_nueva');
    expect(queEs('cualquier_cosa')).toBe('cualquier_cosa');
  });
});

describe('cómo fue el reintento', () => {
  const nada = { yaEstaban: 0, reenviados: 0, siguenTrabados: [] };

  it('dice cuántas subieron', () => {
    expect(comoFue({ ...nada, reenviados: 3 })).toContain('Se subieron 3.');
    expect(comoFue({ ...nada, reenviados: 1 })).toContain('Se subió 1.');
  });

  /** Las que ya estaban no se «subieron»: se cerraron. Decirlo distinto importa. */
  it('separa las que subió de las que ya estaban', () => {
    const texto = comoFue({ yaEstaban: 2, reenviados: 1, siguenTrabados: [] });
    expect(texto).toContain('Se subió 1.');
    expect(texto).toContain('Otras 2 ya estaban en el servidor');
  });

  it('dice lo que quedó trabado', () => {
    expect(comoFue({ ...nada, siguenTrabados: [{ id: 'a', motivo: '400' }] })).toContain(
      'Queda 1 sin poder subir.'
    );
    expect(
      comoFue({
        ...nada,
        siguenTrabados: [
          { id: 'a', motivo: '400' },
          { id: 'b', motivo: '403' }
        ]
      })
    ).toContain('Quedan 2 sin poder subir.');
  });

  /**
   * NO SE INVENTA UN ÉXITO. Un reintento sobre un buzón vacío no puede decir
   * «se subieron 0», que se lee como si algo hubiera pasado.
   */
  it('sin nada que hacer lo dice, y no dice que subió nada', () => {
    expect(comoFue(nada)).toBe('No había nada para reintentar.');
    expect(comoFue(nada)).not.toContain('subi');
  });

  /** Un reintento a medias tiene que decir las dos mitades, no la buena. */
  it('cuenta lo bueno y lo malo en la misma frase', () => {
    const texto = comoFue({
      yaEstaban: 0,
      reenviados: 2,
      siguenTrabados: [{ id: 'a', motivo: '400' }]
    });
    expect(texto).toContain('Se subieron 2.');
    expect(texto).toContain('Queda 1 sin poder subir.');
  });
});
