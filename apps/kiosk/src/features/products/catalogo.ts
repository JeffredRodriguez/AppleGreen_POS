/**
 * LAS CUENTAS DE LA PANTALLA DE PRODUCTOS.
 *
 * Todo lo que decide algo —que se ve, en que orden, que precio significa lo
 * que alguien tecleo— vive aca y no adentro del componente. Es la misma razon
 * por la que `agrupar.ts` es puro: un error de estos no se ve como un error,
 * se ve como un producto que falta.
 */
import { buscarProductos, estaEnElMenu, seMuestraLaCategoria } from '@agk/core';
import type { Categoria, Producto } from '@agk/core';

/**
 * EL PRECIO, DESDE LO QUE ALGUIEN TECLEA.
 *
 * Se queda con los digitos y nada mas. En Costa Rica el punto es separador de
 * miles —"1.500" son mil quinientos colones, no uno con medio—, asi que
 * interpretarlo como decimal daria 1 en vez de 1500. Y como todo el dinero del
 * proyecto es entero (README 5.15), no hay ningun caso en el que hagan falta
 * decimales.
 *
 * `null` cuando no queda ningun digito: es distinto de cero, que es un precio
 * legitimo —una cortesia— y tiene que poder escribirse.
 */
export function precioDesdeTexto(texto: string): number | null {
  const digitos = texto.replace(/\D/g, '');
  if (digitos === '') return null;
  const numero = Number(digitos);
  return Number.isSafeInteger(numero) ? numero : null;
}

/**
 * EL DELTA DE UNA VARIANTE, que SI puede ser negativo.
 *
 * "Sin queso −200" es una variante legitima: baja el precio de la unidad. Por
 * eso no alcanza con `precioDesdeTexto`, que tira todo lo que no sea digito y
 * convertiria −200 en 200 — una variante que resta plata guardada como una que
 * la suma, sin ningun error a la vista.
 *
 * Acepta los dos guiones: el del teclado (`-`) y el que la pantalla imprime
 * (`−`, el signo menos de verdad). Quien copia y pega de la lista escribe el
 * segundo sin saberlo.
 */
export function deltaDesdeTexto(texto: string): number | null {
  const negativo = /^\s*[-−]/.test(texto);
  const digitos = texto.replace(/\D/g, '');
  if (digitos === '') return null;
  const numero = Number(digitos);
  if (!Number.isSafeInteger(numero)) return null;
  return negativo ? -numero : numero;
}

/*
 * LA BUSQUEDA SE MUDO A `@agk/core`.
 *
 * La usan dos rebanadas —Productos para encontrar que editar, y el mostrador
 * para vender sin ir a buscar la pestaña— y una rebanada no importa de otra
 * (regla 'feature-no-importa-feature' de depcruise). Se reexporta con el mismo
 * nombre para que quien ya la usaba no se entere.
 */
export { buscarProductos as buscar };

/* ==========================================================================
   COMO SE MIRA LA LISTA.

   Antes eran dos controles: el buscador y un interruptor de "ver lo
   eliminado". El interruptor se fue a su propia pantalla —la papelera— y en su
   lugar quedaron los dos filtros que una lista de treinta o cuarenta productos
   pide de verdad: en que orden, y cual subconjunto.
   ========================================================================== */

/**
 * EL ORDEN LO ELIGE QUIEN MIRA, y ya no se escribe al crear la categoria.
 *
 * `categories.sort_order` sigue existiendo y sigue mandando en el mostrador
 * —es el orden en que salen las pestañas— pero se llena solo: una categoria
 * nueva va al final. Lo que se gana es el paso que se ahorra cada vez que se
 * crea una; lo que se pierde es poder MOVER una categoria dentro del menu, y
 * esta escrito en el README 5.21.
 */
export type OrdenDelCatalogo = 'menu' | 'az' | 'za' | 'barato' | 'caro';

export const ORDENES_DEL_CATALOGO: readonly { valor: OrdenDelCatalogo; texto: string }[] = [
  { valor: 'menu', texto: 'Como en el menú' },
  { valor: 'az', texto: 'Nombre, de la A a la Z' },
  { valor: 'za', texto: 'Nombre, de la Z a la A' },
  { valor: 'barato', texto: 'Precio, del más barato' },
  { valor: 'caro', texto: 'Precio, del más caro' }
];

/** Cual subconjunto. "Lo que se acabó" es la lista que mira el empleado. */
export type QueMostrar = 'todo' | 'menu' | 'agotado';

export const QUE_MOSTRAR: readonly { valor: QueMostrar; texto: string }[] = [
  { valor: 'todo', texto: 'Todo' },
  { valor: 'menu', texto: 'Lo que se vende hoy' },
  { valor: 'agotado', texto: 'Lo que se acabó' }
];

/** Los tres controles de arriba de la lista, juntos. */
export interface ComoSeMira {
  texto: string;
  orden: OrdenDelCatalogo;
  mostrar: QueMostrar;
}

/**
 * COMPARAR NOMBRES COMO SE LEEN EN CASTELLANO.
 *
 * Con el orden de los codigos, `'Ñoquis' < 'Pollo'` es falso —la Ñ vive
 * despues de la Z en Unicode— y "Ávila" cae al final de la lista. Es
 * exactamente el error que un orden alfabetico existe para no cometer.
 */
const porNombre = (a: { nombre: string }, b: { nombre: string }): number =>
  a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });

/**
 * EL DESEMPATE POR NOMBRE NO ES COSMETICA.
 *
 * Dos productos del mismo precio sin criterio de desempate se cruzan de lugar
 * cada vez que la replica emite —`Array.prototype.sort` es estable, pero la
 * lista de entrada no lo es— y la pantalla parpadea sola mientras alguien la
 * esta mirando.
 */
function ordenarProductos(productos: readonly Producto[], orden: OrdenDelCatalogo): Producto[] {
  const copia = [...productos];
  switch (orden) {
    // El menu no tiene un orden propio para los productos: la consulta los
    // baja por nombre y eso es lo que significa "como en el menu".
    case 'menu':
    case 'az':
      return copia.sort(porNombre);
    case 'za':
      return copia.sort((a, b) => porNombre(b, a));
    case 'barato':
      return copia.sort((a, b) => a.precio - b.precio || porNombre(a, b));
    case 'caro':
      return copia.sort((a, b) => b.precio - a.precio || porNombre(a, b));
  }
}

/**
 * Las categorias, en el orden pedido.
 *
 * Por precio no se reordenan: una categoria no tiene precio, y ordenarlas por
 * el del producto mas caro que tienen adentro seria inventar un dato que nadie
 * escribio. Ahi se quedan como en el menu y lo que se ordena es lo de adentro.
 */
function ordenarCategorias(
  categorias: readonly Categoria[],
  orden: OrdenDelCatalogo
): Categoria[] {
  if (orden === 'az') return [...categorias].sort(porNombre);
  if (orden === 'za') return [...categorias].sort((a, b) => porNombre(b, a));
  return [...categorias];
}

/** El subconjunto pedido. Lo eliminado ya quedo afuera antes de llegar aca. */
export function soloLoQue(productos: readonly Producto[], mostrar: QueMostrar): Producto[] {
  if (mostrar === 'menu') return productos.filter(estaEnElMenu);
  if (mostrar === 'agotado') return productos.filter((p) => !p.disponible);
  return [...productos];
}

export interface GrupoDeCatalogo {
  categoria: Categoria;
  /** Los que se ven ahora: ya buscados, filtrados y ordenados. */
  productos: Producto[];
  /** Cuantos hay en la categoria, SIN filtro: el encabezado no miente. */
  cuantos: number;
  /** Y cuantos de esos se estan vendiendo hoy. */
  enElMenu: number;
}

/**
 * EL CATALOGO COMO SE VE: buscado, filtrado, ordenado y agrupado.
 *
 * Lo eliminado no entra por ningun lado —vive en la papelera, que es su propia
 * pantalla— asi que esta lista es siempre la del negocio andando.
 *
 * UNA CATEGORIA VACIA SE VE SOLO CUANDO NO HAY FILTRO. Sin filtro, esconderla
 * dejaria a alguien que acaba de crearla mirando una pantalla donde no paso
 * nada; con un filtro puesto, once encabezados que dicen "ninguno" son once
 * renglones de ruido entre los tres resultados que se buscaban.
 */
export function armarElCatalogo(
  categorias: readonly Categoria[],
  productos: readonly Producto[],
  como: ComoSeMira
): GrupoDeCatalogo[] {
  const vivos = productos.filter((p) => !p.eliminado);
  const aLaVista = soloLoQue(buscarProductos(vivos, como.texto), como.mostrar);
  const filtrando = como.texto.trim() !== '' || como.mostrar !== 'todo';

  return ordenarCategorias(
    categorias.filter((c) => !c.eliminada),
    como.orden
  )
    .map((categoria) => {
      const dentro = vivos.filter((p) => p.categoriaId === categoria.id);
      return {
        categoria,
        productos: ordenarProductos(
          aLaVista.filter((p) => p.categoriaId === categoria.id),
          como.orden
        ),
        cuantos: dentro.length,
        enElMenu: cuantosEnElMenu(dentro)
      };
    })
    .filter((grupo) => !filtrando || grupo.productos.length > 0);
}

/* ==========================================================================
   LA PAPELERA.

   Lo eliminado dejo de ser un interruptor en medio del catalogo y paso a ser
   una pantalla. El motivo es que son dos trabajos distintos: en el catalogo se
   busca algo para venderlo o corregirlo, y en la papelera se busca algo para
   traerlo de vuelta. Mezclados, la lista del dia a dia carga con filas
   tachadas que nadie va a tocar.

   Y sigue siendo BORRADO SUAVE (README 5.12): nada de esto se fue de la base.
   ========================================================================== */

export interface EnLaPapelera {
  categorias: Categoria[];
  productos: {
    producto: Producto;
    /** Donde estaba, porque restaurarlo lo devuelve ahi. */
    categoria: string;
    /**
     * Su categoria tambien esta eliminada —o ya no existe—. Restaurar el
     * producto solo NO lo devuelve al menu, y sin decirlo parece que la
     * restauracion no funciono.
     */
    huerfano: boolean;
  }[];
}

export function loEliminado(
  categorias: readonly Categoria[],
  productos: readonly Producto[]
): EnLaPapelera {
  const porId = new Map(categorias.map((c) => [c.id, c]));

  return {
    categorias: categorias.filter((c) => c.eliminada).sort(porNombre),
    productos: productos
      .filter((p) => p.eliminado)
      .sort(porNombre)
      .map((producto) => {
        const suya = porId.get(producto.categoriaId);
        return {
          producto,
          categoria: suya?.nombre ?? 'una categoría que ya no está',
          huerfano: suya === undefined || suya.eliminada
        };
      })
  };
}

/** Cuantas cosas hay adentro. Es el numero que lleva el basurero al lado. */
export const cuantoHayEliminado = (
  categorias: readonly Categoria[],
  productos: readonly Producto[]
): number =>
  categorias.filter((c) => c.eliminada).length + productos.filter((p) => p.eliminado).length;

/**
 * Los productos que quedaron sin categoria visible.
 *
 * Pasa de verdad: una categoria borrada mientras otra PC creaba un producto
 * adentro. Sin esto el producto existe, se sincroniza y NO SE VE en ninguna
 * pantalla — que es la peor forma de perder algo, porque no hay error.
 */
export function huerfanos(
  categorias: readonly Categoria[],
  productos: readonly Producto[]
): Producto[] {
  const conocidas = new Set(categorias.map((c) => c.id));
  return productos.filter((p) => !conocidas.has(p.categoriaId) && !p.eliminado);
}

/** Cuantos se venden hoy de esa categoria. Es el numero que el dueño mira. */
export const cuantosEnElMenu = (productos: readonly Producto[]): number =>
  productos.filter(estaEnElMenu).length;

/** El sitio de una categoria nueva: al final. */
export function siguienteOrden(categorias: readonly Categoria[]): number {
  return categorias.reduce((mayor, c) => Math.max(mayor, c.orden), 0) + 1;
}

/**
 * Si el catalogo esta listo para vender.
 *
 * Es la salida de F3 dicha en una funcion: "el catalogo real del negocio
 * cargado y visible offline". Sin al menos una categoria mostrable y un
 * producto en el menu, la pantalla de tomar orden de F4 abre vacia.
 */
export function hayCatalogo(
  categorias: readonly Categoria[],
  productos: readonly Producto[]
): boolean {
  return categorias.some(seMuestraLaCategoria) && productos.some(estaEnElMenu);
}
