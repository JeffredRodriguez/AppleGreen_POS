/**
 * LAS CUENTAS DE LA PANTALLA DE PRODUCTOS.
 *
 * Todo lo que decide algo —que se ve, en que orden, que precio significa lo
 * que alguien tecleo— vive aca y no adentro del componente. Es la misma razon
 * por la que `agrupar.ts` es puro: un error de estos no se ve como un error,
 * se ve como un producto que falta.
 */
import { estaEnElMenu, seMuestraLaCategoria } from '@agk/core';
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

/**
 * Buscar por nombre, sin que las tildes estorben.
 *
 * Quien busca "cafe" tiene que encontrar "Café". `normalize('NFD')` separa la
 * letra de su tilde y el reemplazo la tira; sin eso, la busqueda falla justo
 * con las palabras que se escriben con tilde, que en un menu son muchas.
 */
const sinTildes = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function buscar(productos: readonly Producto[], texto: string): Producto[] {
  const aguja = sinTildes(texto.trim());
  if (aguja === '') return [...productos];
  return productos.filter((p) => sinTildes(p.nombre).includes(aguja));
}

export interface GrupoDeCatalogo {
  categoria: Categoria;
  productos: Producto[];
}

/**
 * El catalogo agrupado, en el orden en que se muestra.
 *
 * `verEliminados` decide si se ve lo borrado —de los dos lados: categorias y
 * productos—. Es lo que hace que restaurar sea posible sin una pantalla
 * aparte: se prende el interruptor, aparecen apagados, se restaura el que era.
 *
 * Una categoria SIN productos igual aparece. Esconderla dejaria a alguien que
 * acaba de crearla mirando una pantalla donde no paso nada.
 */
export function agrupar(
  categorias: readonly Categoria[],
  productos: readonly Producto[],
  verEliminados: boolean
): GrupoDeCatalogo[] {
  const visibles = categorias.filter((c) => verEliminados || !c.eliminada);

  return visibles.map((categoria) => ({
    categoria,
    productos: productos.filter(
      (p) => p.categoriaId === categoria.id && (verEliminados || !p.eliminado)
    )
  }));
}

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
