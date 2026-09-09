import { describe, expect, it } from 'vitest';
import type { Categoria, Producto } from '@agk/core';
import {
  ORDENES_DEL_CATALOGO,
  QUE_MOSTRAR,
  armarElCatalogo,
  buscar,
  cuantoHayEliminado,
  cuantosEnElMenu,
  deltaDesdeTexto,
  hayCatalogo,
  huerfanos,
  loEliminado,
  precioDesdeTexto,
  siguienteOrden,
  soloLoQue
} from './catalogo.js';
import type { ComoSeMira, OrdenDelCatalogo, QueMostrar } from './catalogo.js';

/** Como se mira por defecto: sin buscar nada, como en el menu, todo. */
const COMO_ABRE: ComoSeMira = { texto: '', orden: 'menu', mostrar: 'todo' };
const mirando = (cambios: Partial<ComoSeMira>): ComoSeMira => ({ ...COMO_ABRE, ...cambios });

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

  /**
   * LO ELIMINADO YA NO ENTRA POR NINGUN LADO. Antes se prendia con un
   * interruptor y aparecia tachado en medio de la lista; ahora vive en la
   * papelera, y esta funcion es siempre la del negocio andando.
   */
  it('no muestra lo eliminado, de los dos lados', () => {
    const grupos = armarElCatalogo([bebidas, postres], [cafe, viejo], COMO_ABRE);
    expect(grupos).toHaveLength(1);
    expect(grupos[0]?.productos).toEqual([cafe]);
  });

  /**
   * Sin filtro, esconder una categoria vacia deja a quien acaba de crearla
   * mirando una pantalla donde no paso nada.
   */
  it('una categoria vacia igual aparece cuando no hay filtro', () => {
    const grupos = armarElCatalogo([bebidas], [], COMO_ABRE);
    expect(grupos).toHaveLength(1);
    expect(grupos[0]?.productos).toEqual([]);
  });

  /**
   * Y CON FILTRO NO: once encabezados que dicen "ninguno" son once renglones de
   * ruido entre los tres resultados que se estaban buscando.
   */
  it('con una busqueda puesta, las categorias sin resultados no salen', () => {
    const grupos = armarElCatalogo([bebidas, categoria(9)], [cafe], mirando({ texto: 'Producto 3' }));
    expect(grupos).toHaveLength(1);
    expect(grupos[0]?.categoria.id).toBe(bebidas.id);
  });

  /**
   * LA CUENTA DEL ENCABEZADO NO SE FILTRA. Con "lo que se acabó" puesto, un
   * "0 en el menú de 0" seria una categoria que parece vacia y no lo esta.
   */
  it('la cuenta del encabezado es de la categoria entera, no de lo filtrado', () => {
    const agotado = producto(5, bebidas.id, { disponible: false });
    const grupos = armarElCatalogo([bebidas], [cafe, agotado], mirando({ mostrar: 'agotado' }));
    expect(grupos[0]?.productos).toEqual([agotado]);
    expect(grupos[0]?.cuantos).toBe(2);
    expect(grupos[0]?.enElMenu).toBe(1);
  });
});

describe('el orden que elige quien mira', () => {
  const bebidas = categoria(1, { nombre: 'Bebidas' });
  const asados = categoria(2, { nombre: 'Asados' });
  const barato = producto(3, bebidas.id, { nombre: 'Agua', precio: 500 });
  const caro = producto(4, bebidas.id, { nombre: 'Zumo', precio: 3000 });

  const nombres = (orden: OrdenDelCatalogo): string[] =>
    armarElCatalogo([bebidas, asados], [barato, caro], mirando({ orden })).flatMap((g) =>
      g.productos.map((p) => p.nombre)
    );

  it('de la A a la Z ordena tambien las categorias', () => {
    const grupos = armarElCatalogo([bebidas, asados], [], mirando({ orden: 'az' }));
    expect(grupos.map((g) => g.categoria.nombre)).toEqual(['Asados', 'Bebidas']);
  });

  it('de la Z a la A las da vuelta', () => {
    const grupos = armarElCatalogo([bebidas, asados], [], mirando({ orden: 'za' }));
    expect(grupos.map((g) => g.categoria.nombre)).toEqual(['Bebidas', 'Asados']);
  });

  /**
   * POR PRECIO LAS CATEGORIAS NO SE MUEVEN: una categoria no tiene precio, y
   * ordenarlas por el del producto mas caro de adentro es inventar un dato.
   */
  it('por precio las categorias se quedan como en el menu', () => {
    const grupos = armarElCatalogo([bebidas, asados], [], mirando({ orden: 'caro' }));
    expect(grupos.map((g) => g.categoria.nombre)).toEqual(['Bebidas', 'Asados']);
  });

  it('del mas barato y del mas caro son al reves uno del otro', () => {
    expect(nombres('barato')).toEqual(['Agua', 'Zumo']);
    expect(nombres('caro')).toEqual(['Zumo', 'Agua']);
  });

  /**
   * EL CASO DE LA Ñ Y DE LAS TILDES. Con el orden de los codigos, 'Ñoquis' cae
   * despues de 'Pollo' —la Ñ vive detras de la Z en Unicode— y 'Ávila' termina
   * al final de la lista. Es justo el error que un orden alfabetico existe
   * para no cometer.
   */
  it('la Ñ va entre la N y la O, y las tildes no mandan a nadie al final', () => {
    const cat = categoria(1);
    const lista = [
      producto(1, cat.id, { nombre: 'Pollo' }),
      producto(2, cat.id, { nombre: 'Ñoquis' }),
      producto(3, cat.id, { nombre: 'Ávila' }),
      producto(4, cat.id, { nombre: 'Bebida' })
    ];
    const grupos = armarElCatalogo([cat], lista, mirando({ orden: 'az' }));
    expect(grupos[0]?.productos.map((p) => p.nombre)).toEqual([
      'Ávila',
      'Bebida',
      'Ñoquis',
      'Pollo'
    ]);
  });

  /**
   * EL DESEMPATE NO ES COSMETICA: sin el, dos productos del mismo precio se
   * cruzan de lugar cada vez que la replica emite y la lista parpadea sola.
   */
  it('dos del mismo precio quedan siempre en el mismo orden', () => {
    const cat = categoria(1);
    const a = producto(1, cat.id, { nombre: 'Aaa', precio: 1000 });
    const z = producto(2, cat.id, { nombre: 'Zzz', precio: 1000 });
    const alDerecho = armarElCatalogo([cat], [a, z], mirando({ orden: 'caro' }));
    const alReves = armarElCatalogo([cat], [z, a], mirando({ orden: 'caro' }));
    expect(alDerecho[0]?.productos.map((p) => p.nombre)).toEqual(['Aaa', 'Zzz']);
    expect(alReves[0]?.productos.map((p) => p.nombre)).toEqual(['Aaa', 'Zzz']);
  });

  it('ordenar no toca la lista que recibio', () => {
    const cat = categoria(1);
    const lista = [
      producto(1, cat.id, { nombre: 'Zzz' }),
      producto(2, cat.id, { nombre: 'Aaa' })
    ];
    armarElCatalogo([cat], lista, mirando({ orden: 'az' }));
    expect(lista.map((p) => p.nombre)).toEqual(['Zzz', 'Aaa']);
  });

  it('los ordenes de la pantalla son los cinco que sabe ordenar', () => {
    const valores: OrdenDelCatalogo[] = ['menu', 'az', 'za', 'barato', 'caro'];
    expect(ORDENES_DEL_CATALOGO.map((o) => o.valor)).toEqual(valores);
  });
});

describe('que subconjunto se mira', () => {
  const cat = categoria(1);
  const enElMenu = producto(1, cat.id);
  const agotado = producto(2, cat.id, { disponible: false });

  it('todo es todo', () => {
    expect(soloLoQue([enElMenu, agotado], 'todo')).toHaveLength(2);
  });

  it('"lo que se vende hoy" deja afuera lo agotado', () => {
    expect(soloLoQue([enElMenu, agotado], 'menu')).toEqual([enElMenu]);
  });

  /** La lista que revisa el empleado al abrir. */
  it('"lo que se acabo" es exactamente lo contrario', () => {
    expect(soloLoQue([enElMenu, agotado], 'agotado')).toEqual([agotado]);
  });

  it('filtrar no toca la lista que recibio', () => {
    const lista = [enElMenu, agotado];
    soloLoQue(lista, 'menu');
    expect(lista).toHaveLength(2);
  });

  it('los tres filtros de la pantalla son los tres que sabe filtrar', () => {
    const valores: QueMostrar[] = ['todo', 'menu', 'agotado'];
    expect(QUE_MOSTRAR.map((q) => q.valor)).toEqual(valores);
  });
});

describe('la papelera', () => {
  const bebidas = categoria(1, { nombre: 'Bebidas' });
  const temporada = categoria(2, { nombre: 'Temporada', eliminada: true, activa: false });
  const vivo = producto(3, bebidas.id, { nombre: 'Café' });
  const borrado = producto(4, bebidas.id, { nombre: 'Chifrijo', eliminado: true });
  const conCategoriaBorrada = producto(5, temporada.id, { nombre: 'Tamal', eliminado: true });

  it('trae lo eliminado de los dos lados y nada mas', () => {
    const papelera = loEliminado([bebidas, temporada], [vivo, borrado, conCategoriaBorrada]);
    expect(papelera.categorias).toEqual([temporada]);
    expect(papelera.productos.map((p) => p.producto.nombre)).toEqual(['Chifrijo', 'Tamal']);
  });

  it('dice de que categoria salio cada producto', () => {
    const papelera = loEliminado([bebidas, temporada], [borrado]);
    expect(papelera.productos[0]?.categoria).toBe('Bebidas');
  });

  /**
   * EL CASO QUE PARECE UN BOTON ROTO: restaurar este producto no lo devuelve al
   * menu, porque su categoria tampoco esta. Sin decirlo, la pantalla se queda
   * igual despues del clic y nadie sabe por que.
   */
  it('marca al que no vuelve solo: su categoria tambien esta eliminada', () => {
    const papelera = loEliminado([bebidas, temporada], [borrado, conCategoriaBorrada]);
    expect(papelera.productos.find((p) => p.producto.nombre === 'Chifrijo')?.huerfano).toBe(false);
    expect(papelera.productos.find((p) => p.producto.nombre === 'Tamal')?.huerfano).toBe(true);
  });

  it('un producto cuya categoria ya no existe tampoco vuelve solo', () => {
    const papelera = loEliminado([bebidas], [producto(6, 'la-que-no-vino', { eliminado: true })]);
    expect(papelera.productos[0]?.huerfano).toBe(true);
    expect(papelera.productos[0]?.categoria).toBe('una categoría que ya no está');
  });

  /** El numero que lleva el basurero al lado: las dos cosas juntas. */
  it('la cuenta suma categorias y productos', () => {
    expect(cuantoHayEliminado([bebidas, temporada], [vivo, borrado, conCategoriaBorrada])).toBe(3);
  });

  it('sin nada eliminado la cuenta es cero', () => {
    expect(cuantoHayEliminado([bebidas], [vivo])).toBe(0);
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
