import { describe, expect, it } from 'vitest';
import type { Categoria, Producto } from '@agk/core';
import {
  agrupar,
  buscar,
  cuantosEnElMenu,
  deltaDesdeTexto,
  hayCatalogo,
  huerfanos,
  precioDesdeTexto,
  siguienteOrden
} from './catalogo.js';

const id = (n: number): string => `01930000-5555-7000-8000-00000000000${String(n)}`;

const categoria = (n: number, cambios: Partial<Categoria> = {}): Categoria => ({
  id: id(n),
  nombre: `Categoria ${String(n)}`,
  orden: n,
  activa: true,
  eliminada: false,
  ...cambios
});

const producto = (n: number, categoriaId: string, cambios: Partial<Producto> = {}): Producto => ({
  id: id(n),
  categoriaId,
  nombre: `Producto ${String(n)}`,
  precio: 1000,
  foto: null,
  disponible: true,
  activo: true,
  eliminado: false,
  ...cambios
});

describe('el precio que alguien teclea', () => {
  /**
   * EL CASO DE COSTA RICA. El punto es separador de MILES: leerlo como decimal
   * convierte mil quinientos colones en uno.
   */
  it('lee "1.500" como mil quinientos', () => {
    expect(precioDesdeTexto('1.500')).toBe(1500);
  });

  it('lee "1500" igual', () => {
    expect(precioDesdeTexto('1500')).toBe(1500);
  });

  it('aguanta el simbolo y los espacios', () => {
    expect(precioDesdeTexto('₡ 2 300')).toBe(2300);
  });

  /** Cero es un precio legitimo —una cortesia— y no es lo mismo que vacio. */
  it('distingue cero de vacio', () => {
    expect(precioDesdeTexto('0')).toBe(0);
    expect(precioDesdeTexto('')).toBeNull();
    expect(precioDesdeTexto('   ')).toBeNull();
  });

  it('un texto sin digitos no es un precio', () => {
    expect(precioDesdeTexto('gratis')).toBeNull();
  });

  /** El signo se pierde al quedarse con los digitos, y esta bien: el CHECK de
      la base y el schema ya rechazan lo negativo, y aca no hay forma de
      escribirlo por accidente. */
  it('no deja escribir un precio negativo', () => {
    expect(precioDesdeTexto('-1500')).toBe(1500);
  });
});

describe('buscar', () => {
  const cafe = producto(1, id(9), { nombre: 'Café con leche' });
  const jugo = producto(2, id(9), { nombre: 'Jugo de piña' });

  it('encuentra "Café" escribiendo "cafe"', () => {
    expect(buscar([cafe, jugo], 'cafe')).toEqual([cafe]);
  });

  it('encuentra "piña" escribiendo "pina"', () => {
    expect(buscar([cafe, jugo], 'pina')).toEqual([jugo]);
  });

  it('sin texto devuelve todo', () => {
    expect(buscar([cafe, jugo], '  ')).toHaveLength(2);
  });
});

describe('el catalogo agrupado', () => {
  const bebidas = categoria(1);
  const postres = categoria(2, { eliminada: true, activa: false });
  const cafe = producto(3, bebidas.id);
  const viejo = producto(4, bebidas.id, { eliminado: true, activo: false });

  it('esconde lo borrado por defecto', () => {
    const grupos = agrupar([bebidas, postres], [cafe, viejo], false);
    expect(grupos).toHaveLength(1);
    expect(grupos[0]?.productos).toEqual([cafe]);
  });

  /** Sin esto no habria forma de restaurar nada sin una pantalla aparte. */
  it('lo muestra cuando se pide ver lo borrado', () => {
    const grupos = agrupar([bebidas, postres], [cafe, viejo], true);
    expect(grupos).toHaveLength(2);
    expect(grupos[0]?.productos).toHaveLength(2);
  });

  it('una categoria vacia igual aparece', () => {
    const grupos = agrupar([bebidas], [], false);
    expect(grupos[0]?.productos).toEqual([]);
  });
});

describe('los huerfanos', () => {
  /**
   * EXISTE, y es la peor forma de perder algo: el producto se sincroniza, esta
   * en la base, y no lo muestra ninguna pantalla.
   */
  it('encuentra el producto cuya categoria ya no esta', () => {
    const suelto = producto(5, 'categoria-que-no-vino');
    expect(huerfanos([categoria(1)], [suelto])).toEqual([suelto]);
  });

  it('un producto borrado no cuenta como huerfano', () => {
    const suelto = producto(5, 'ninguna', { eliminado: true });
    expect(huerfanos([categoria(1)], [suelto])).toEqual([]);
  });
});

describe('las cuentas del encabezado', () => {
  const bebidas = categoria(1);

  it('cuenta solo lo que se vende hoy', () => {
    const lista = [
      producto(1, bebidas.id),
      producto(2, bebidas.id, { disponible: false }),
      producto(3, bebidas.id, { eliminado: true })
    ];
    expect(cuantosEnElMenu(lista)).toBe(1);
  });

  it('la categoria nueva va al final', () => {
    expect(siguienteOrden([categoria(1), categoria(5), categoria(3)])).toBe(6);
  });

  it('la primera categoria de todas queda en 1', () => {
    expect(siguienteOrden([])).toBe(1);
  });
});

describe('si hay catalogo para vender', () => {
  const bebidas = categoria(1);

  it('con una categoria y un producto en el menu, si', () => {
    expect(hayCatalogo([bebidas], [producto(2, bebidas.id)])).toBe(true);
  });

  it('con productos pero sin ninguna categoria mostrable, no', () => {
    expect(hayCatalogo([categoria(1, { activa: false })], [producto(2, id(1))])).toBe(false);
  });

  it('con categorias pero todo agotado, no', () => {
    expect(hayCatalogo([bebidas], [producto(2, bebidas.id, { disponible: false })])).toBe(false);
  });
});

describe('el delta de una variante', () => {
  /**
   * `precioDesdeTexto` tira todo lo que no sea digito, asi que convertiria
   * −200 en 200: una variante que RESTA plata guardada como una que la suma,
   * sin ningun error a la vista. Por eso el delta tiene su propia lectura.
   */
  it('conserva el signo, que precioDesdeTexto perderia', () => {
    expect(deltaDesdeTexto('-200')).toBe(-200);
    expect(precioDesdeTexto('-200')).toBe(200);
  });

  /** El de la pantalla es el menos de verdad, no el guion del teclado. */
  it('acepta el signo menos que imprime la lista', () => {
    expect(deltaDesdeTexto('−200')).toBe(-200);
  });

  it('sin signo suma', () => {
    expect(deltaDesdeTexto('500')).toBe(500);
  });

  it('el punto de los miles no lo parte', () => {
    expect(deltaDesdeTexto('1.500')).toBe(1500);
  });

  it('sin digitos no hay numero', () => {
    expect(deltaDesdeTexto('')).toBe(null);
    expect(deltaDesdeTexto('-')).toBe(null);
  });
});
