import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * TOMAR ORDEN NO SE DESMONTA AL NAVEGAR.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE ESTO ES UN TEST QUE LEE CODIGO Y NO UNO QUE RENDERIZA.
 *
 * Lo que hay que afirmar es que el arbol de esa pantalla SOBREVIVE a un cambio
 * de vista. Comprobarlo de verdad pide montar `App` con el puente de datos
 * simulado, y este proyecto no tiene —ni quiere— testing-library: la logica se
 * prueba sin React a proposito (`carrito.ts` es el ejemplo). Meter jsdom y un
 * renderizador para una sola afirmacion estructural cuesta mas que lo que
 * protege.
 *
 * Asi que se afirma la ESTRUCTURA, que es donde vive el fallo: mientras
 * `<TomarOrden>` este fuera del chero de ternarios y escondido con `hidden`, el
 * estado no se puede perder. Es la misma forma de `empaquetado.test.ts`, que
 * mira lo que invocan los scripts en vez de una lista escrita a mano.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * QUE SE PIERDE SI ESTO SE ROMPE. El carrito, las variantes elegidas, la nota
 * de una linea y el reparto del cobro viven en el estado de `Mostrador` hasta
 * que alguien cobra. Desmontar es perderlos, en silencio y con el cliente
 * enfrente — la clase de fallo que no levanta ningun error y que solo se nota
 * cuando ya paso.
 */

const fuente = readFileSync(fileURLToPath(new URL('./App.tsx', import.meta.url)), 'utf8');

describe('la vista que guarda trabajo sin cobrar se mantiene viva', () => {
  it('TomarOrden NO es una rama del chero de vistas', () => {
    /*
     * La forma que tenia y que hay que impedir que vuelva:
     *
     *     ) : vista === 'take-order' ? (
     *       <TomarOrden ... />
     *
     * Cualquier rama con esa condicion desmonta el mostrador al salir.
     */
    expect(
      /vista === 'take-order' \?\s*\(/.test(fuente),
      'TomarOrden volvio al chero de ternarios: al cambiar de vista se desmonta y el carrito se pierde'
    ).toBe(false);
  });

  it('se dibuja siempre, y se esconde con hidden', () => {
    expect(fuente).toContain("hidden={vista !== 'take-order'}");
    expect(fuente).toContain('<TomarOrden');
  });

  it('el chero no dibuja nada cuando la vista viva es la que manda', () => {
    /*
     * Sin este corto, `vista === 'take-order'` cae hasta el `else` del chero y
     * `VistaPendiente` —el relleno de las siete vistas— aparece DEBAJO del
     * mostrador. Se ve, pero se ve tarde: es exactamente lo que uno no mira
     * despues de mover una rama de sitio.
     */
    expect(fuente).toContain("vista === 'take-order' ? null :");
  });
});
