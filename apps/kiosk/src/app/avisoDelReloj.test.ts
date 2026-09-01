import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Reloj } from './Reloj.js';
import type { EstadoDelReloj } from './puente.js';

/**
 * QUE EL AVISO APAREZCA CUANDO TIENE QUE APARECER, Y SOLO ENTONCES.
 *
 * `describirDesfase` ya esta probado aparte; lo que falta es la compuerta, que
 * es una sola condicion y por eso mismo el lugar donde vive un `!` invertido
 * durante meses. Los dos fallos son caros y opuestos: un aviso que no sale deja
 * la PC corrida todo el turno, y uno que sale siempre se aprende a ignorar.
 *
 * Se renderiza a texto con `react-dom/server`, sin jsdom: no hace falta un DOM
 * para preguntar si el componente dibujo algo y que dice.
 */

const enHora: EstadoDelReloj = {
  offsetMs: -381, // el desfase real de una PC en hora, medido contra dev
  medidoEn: '2026-09-01T17:34:00.000Z',
  corrido: false
};

const dibujar = (estado: EstadoDelReloj | undefined): string =>
  renderToStaticMarkup(Reloj({ estado }));

describe('cuando NO se dibuja', () => {
  it('sin medicion no dice nada', () => {
    // Una PC que nunca se conecto no tiene con que comparar. "No se sabe" no es
    // lo mismo que "esta mal", y afirmar lo segundo seria mentir.
    expect(dibujar(undefined)).toBe('');
  });

  it('con el reloj en hora tampoco', () => {
    expect(dibujar(enHora)).toBe('');
  });
});

describe('cuando si', () => {
  const corrido: EstadoDelReloj = {
    offsetMs: 20 * 60_000,
    medidoEn: '2026-09-01T17:34:00.000Z',
    corrido: true
  };

  it('dice cuanto, para que lado y que hacer', () => {
    const html = dibujar(corrido);

    expect(html).toContain('20 minutos adelantada');
    // Que hacer. Un aviso que describe el problema y no la salida deja a quien
    // atiende la caja mirando una alarma que no puede apagar.
    expect(html).toContain('Windows');
    // Y por que importa: sin esto se lee como un detalle cosmetico.
    expect(html).toContain('día equivocado');
  });

  it('el numero va en un solo nodo, no partido en varios', () => {
    // `.estado` es flex con gap: si el texto se parte en varios hijos, cada uno
    // se vuelve un item con 9px de separacion y la frase queda descuartizada.
    const html = dibujar(corrido);
    expect(html).toContain('<b>20 minutos adelantada</b>');
    expect(html.match(/<span/g) ?? []).toHaveLength(2); // el de Estado y el del texto
  });

  it('usa la barra de aviso del kit y no cromo propio', () => {
    // El kit ya sabe pintar un estado. Inventar una franja aparte la sacaria
    // del tema en cuanto cambie la paleta.
    expect(dibujar(corrido)).toContain('data-forma="barra"');
    expect(dibujar(corrido)).toContain('data-tono="aviso"');
  });
});
