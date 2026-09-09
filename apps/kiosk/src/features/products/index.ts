// UNICA puerta publica de la rebanada (README 3, regla 3).
// Lo de adentro —los editores, el recorte, las cuentas del catalogo— no existe
// para afuera: si algo de eso hiciera falta en otra pantalla, sube a
// @agk/core o a shared/, no se importa por su ruta.
//
// `ListaDeCatalogo` se exporta para el banco, que la dibuja con datos de
// muestra en los dos shells y las dos variantes de cristal sin levantar
// Electron. Es la misma costura que Ajustes tiene con `Comparacion`.
export { ListaDeCatalogo, Productos } from './Productos.js';
export type { ListaDeCatalogoProps } from './Productos.js';
export { EditorDeCategoria } from './EditorDeCategoria.js';
export { EditorDeProducto } from './EditorDeProducto.js';
export { EditorDeVariantes } from './EditorDeVariantes.js';
export { EditorDePromocion } from './EditorDePromocion.js';
export { ListaDePromociones } from './ListaDePromociones.js';
export type { ListaDePromocionesProps } from './ListaDePromociones.js';
export { Papelera } from './Papelera.js';
export type { PapeleraProps } from './Papelera.js';
export type { EditorDeVariantesProps } from './EditorDeVariantes.js';
