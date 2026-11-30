/**
 * EL CONTRATO DEL CATALOGO.
 *
 * Categorias y productos: lo que se vende. A diferencia de las ordenes y de la
 * caja, esto SI se escribe por CRUD normal —hay policies de insert y de update
 * (migracion `arreglos_de_la_revision`)—, asi que no hay un RPC que valide del
 * otro lado. Lo unico que hay entre un formulario mal llenado y la base son
 * estos schemas y los CHECK de la migracion `el_catalogo_y_sus_fotos`.
 *
 * Los dos dicen lo mismo a proposito, y el orden importa: el CHECK es el que
 * VALE —no se puede saltar— y el schema es el que da un mensaje en la pantalla
 * mientras la persona todavia esta mirando el formulario. Si algun dia dejan de
 * coincidir, gana el CHECK y la pantalla se entera por un 23514.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * DOS FORMAS PARA LO MISMO, Y POR QUE.
 *
 * `productoSchema` es la forma del DOMINIO: nombres en español, booleanos de
 * verdad, `null` donde falta algo. Es lo que manejan las pantallas.
 *
 * `filaDeProductoSchema` es la forma de la REPLICA: columnas en snake_case y
 * booleanos que son 0 y 1, porque el schema local de PowerSync solo tiene
 * `text`, `integer` y `real` (packages/db/src/appSchema.ts). Traducir en un
 * solo lugar es lo que evita que la mitad de la app pregunte `=== 1` y la otra
 * mitad `=== true` — que en JavaScript no dan lo mismo y no avisan.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { z } from 'zod';
import { colonesPositivosSchema, idSchema } from './vocabulary.js';

/**
 * LA RUTA DE UNA FOTO DENTRO DEL BUCKET.
 *
 * No es una URL: es la llave del objeto en Storage, y el proceso principal la
 * usa para dos cosas —armar la peticion al servidor y armar el NOMBRE DE UN
 * ARCHIVO EN EL DISCO de la PC—. Esa segunda es la razon por la que la forma se
 * valida y no se acepta cualquier texto: una ruta con `..` guardada en la
 * columna escribiria la cache fuera de su carpeta.
 *
 * El uuid no es el del producto sino uno nuevo por cada foto. Reusar el del
 * producto haria que cambiar la foto reescribiera la misma llave, y entonces
 * las otras PC —que ya tienen ESA llave descargada— se quedarian con la foto
 * vieja para siempre, sin nada que les diga que cambio. Una llave nueva es una
 * columna que cambia, y una columna que cambia si viaja por el motor de sync.
 */
export const RUTA_DE_FOTO = /^products\/(?:[0-9a-f-]{36}\.webp|\d{1,6}\.png)$/;

/**
 * Convierte referencias antiguas del catálogo al formato de llave local.
 * Las URLs firmadas se reducen a la llave del objeto; su token no se conserva.
 */
export function normalizarReferenciaDeFoto(valor: string | null): string | null {
  if (valor === null) return null;
  if (/^\d{1,6}\.png$/.test(valor)) return `products/${valor}`;
  if (RUTA_DE_FOTO.test(valor)) return valor;

  try {
    const url = new URL(valor);
    if (
      url.protocol !== 'https:' ||
      !/^[a-z0-9-]+\.supabase\.co$/i.test(url.hostname) ||
      url.port !== '' ||
      url.username !== '' ||
      url.password !== '' ||
      url.hash !== ''
    ) {
      return null;
    }

    const coincidencia = /^\/storage\/v1\/object\/sign\/products\/(\d{1,6}\.png)$/.exec(
      url.pathname
    );
    return coincidencia === null ? null : `products/${coincidencia[1]}`;
  } catch {
    return null;
  }
}

export const rutaDeFotoSchema = z
  .string()
  .regex(RUTA_DE_FOTO, 'la ruta de la foto no tiene un formato compatible');

/**
 * El nombre, ya recortado. `trim` antes de medir: un nombre de tres espacios
 * pasa cualquier `min(1)` y llega a la base como el CHECK `btrim(name) <> ''`
 * la rechaza — con la diferencia de que aca se puede decir por que.
 */
export const nombreSchema = z
  .string()
  .trim()
  .min(1, 'el nombre no puede quedar vacio')
  .max(80, 'el nombre no puede pasar de 80 caracteres');

export const categoriaSchema = z.object({
  id: idSchema,
  nombre: nombreSchema,
  /** En que orden se muestran las pestañas del catalogo. */
  orden: z.int().nonnegative(),
  /** Una categoria apagada no se ve al tomar orden, pero no se borra. */
  activa: z.boolean(),
  /** Borrada por alguien. Ver el comentario de `eliminado` en el producto. */
  eliminada: z.boolean()
});

export const productoSchema = z.object({
  id: idSchema,
  categoriaId: idSchema,
  nombre: nombreSchema,
  /** Entero de colones, como todo el dinero del proyecto (README 5.15). */
  precio: colonesPositivosSchema,
  /** La llave en el bucket, o `null` si el producto no tiene foto todavia. */
  foto: rutaDeFotoSchema.nullable(),
  /**
   * DISPONIBLE Y ACTIVO NO SON LO MISMO, y confundirlos borra el menu.
   *
   * `disponible` es de hoy: se acabo el pollo. Se apaga y se prende varias
   * veces por semana, desde la pantalla de productos, y al dia siguiente
   * vuelve.
   *
   * `activo` es del negocio: ese plato ya no se vende. Es el borrado suave —no
   * hay policy de DELETE en ninguna tabla— y lo que lo saca del catalogo para
   * siempre sin romper las ordenes viejas que lo referencian.
   */
  disponible: z.boolean(),
  activo: z.boolean(),
  /**
   * BORRADO, PERO PRESENTE.
   *
   * `deleted_at` viaja hasta la replica a proposito (powersync/sync-streams):
   * un DELETE de verdad no le llega nunca a una PC que estaba desconectada, asi
   * que la fila baja MARCADA y el cliente la esconde. Que llegue es lo que hace
   * que el borrado se propague.
   *
   * Por eso las consultas traen todo y el filtro vive aca arriba, en
   * `estaEnElMenu`. Esconderlo dentro de un `where` de SQL haria que la
   * pantalla de administracion —que SI tiene que poder ver lo borrado para
   * restaurarlo— necesitara su propia consulta casi igual.
   */
  eliminado: z.boolean()
});

export type Categoria = z.infer<typeof categoriaSchema>;
export type Producto = z.infer<typeof productoSchema>;

/* ==========================================================================
   DE LA REPLICA AL DOMINIO.

   Todo lo que sale de SQLite cruza una frontera (README 11), y esta ademas
   cambia de tipos: 0 y 1 en vez de booleanos, y `null` en columnas que el
   dominio no deja nulas.
   ========================================================================== */

/**
 * Un booleano de la replica.
 *
 * Acepta el numero y tambien el texto: PowerSync devuelve enteros, pero una
 * consulta con un `case` o una suma puede volver con `'1'`, y un `=== 1` sobre
 * eso da false sin avisar. Se traduce una vez, aca.
 */
const booleanoLocal = z
  .union([z.number(), z.string(), z.boolean()])
  .transform((v) => v === true || v === 1 || v === '1');

export const filaDeCategoriaSchema = z
  .object({
    id: idSchema,
    name: z.string(),
    sort_order: z.number().int(),
    is_active: booleanoLocal,
    deleted_at: z.string().nullable()
  })
  .transform(
    (f): Categoria => ({
      id: f.id,
      nombre: f.name,
      orden: f.sort_order,
      activa: f.is_active,
      eliminada: f.deleted_at !== null
    })
  );

export const filaDeProductoSchema = z
  .object({
    id: idSchema,
    category_id: idSchema,
    name: z.string(),
    price: z.number().int(),
    image_url: z.string().nullable(),
    is_available: booleanoLocal,
    is_active: booleanoLocal,
    deleted_at: z.string().nullable()
  })
  .transform(
    (f): Producto => ({
      id: f.id,
      categoriaId: f.category_id,
      nombre: f.name,
      precio: f.price,
      // Una ruta con forma rara se trata como "sin foto" en vez de tumbar la
      // lista entera: un producto sin imagen se vende igual. La que la escribio
      // mal ya fue rechazada al guardarse; esto es el cinturon del cinturon.
      foto: normalizarReferenciaDeFoto(f.image_url),
      disponible: f.is_available,
      activo: f.is_active,
      eliminado: f.deleted_at !== null
    })
  );

/* ==========================================================================
   Y DE VUELTA: DEL DOMINIO A LAS COLUMNAS.

   Las escrituras van a la replica y de ahi al servidor por PostgREST. Los
   booleanos suben como 0 y 1 — comprobado contra la API de dev: Postgres
   acepta el entero para una columna `boolean`, asi que no hace falta
   traducirlos en el camino de subida.
   ========================================================================== */

export interface ColumnasDeCategoria {
  name: string;
  sort_order: number;
  is_active: number;
}

/**
 * BUSCAR POR NOMBRE, SIN QUE LAS TILDES ESTORBEN.
 *
 * Quien busca "cafe" tiene que encontrar "Café". `normalize('NFD')` separa la
 * letra de su tilde y el reemplazo la tira; sin eso, la búsqueda falla justo
 * con las palabras que se escriben con tilde, que en un menú son muchas.
 *
 * Vive acá y no en una rebanada porque la usan DOS: Productos para encontrar
 * qué editar, y el mostrador para vender sin ir a buscar la pestaña — que con
 * veinte categorías es más rápido que mirarlas.
 */
const sinTildes = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export function buscarProductos(productos: readonly Producto[], texto: string): Producto[] {
  const aguja = sinTildes(texto.trim());
  if (aguja === '') return [...productos];
  return productos.filter((p) => sinTildes(p.nombre).includes(aguja));
}

/**
 * LO QUE SE VE AL TOMAR UNA ORDEN.
 *
 * Las tres condiciones en un solo lugar, con nombre. Repartidas por las
 * pantallas, la que se olvide de una vende un producto borrado — y como el
 * catalogo entra por el ojo, nadie lo nota hasta que alguien lo pide.
 *
 * Son tres estados distintos y no grados del mismo:
 *   `disponible`  se acabo hoy y vuelve mañana;
 *   `activo`      el dueño lo retiro del menu;
 *   `eliminado`   se borro, y se puede restaurar desde Productos.
 */
export const estaEnElMenu = (p: Producto): boolean =>
  p.disponible && p.activo && !p.eliminado;

/** Lo mismo para una categoria: una borrada no muestra ni sus productos. */
export const seMuestraLaCategoria = (c: Categoria): boolean => c.activa && !c.eliminada;

export interface ColumnasDeProducto {
  category_id: string;
  name: string;
  price: number;
  image_url: string | null;
  is_available: number;
  is_active: number;
}

export const columnasDeCategoria = (c: Categoria): ColumnasDeCategoria => ({
  name: c.nombre,
  sort_order: c.orden,
  is_active: c.activa ? 1 : 0
});

export const columnasDeProducto = (p: Producto): ColumnasDeProducto => ({
  category_id: p.categoriaId,
  name: p.nombre,
  price: p.precio,
  image_url: p.foto,
  is_available: p.disponible ? 1 : 0,
  is_active: p.activo ? 1 : 0
});

/* ==========================================================================
   LAS VARIANTES: TAMAÑOS Y AGREGADOS.

   Un grupo es una PREGUNTA que se le hace a quien compra ("¿de que tamaño?",
   "¿que le agrego?") y sus variantes son las respuestas. `min` y `max` dicen
   cuantas respuestas admite:

     min 1, max 1   obligatorio y una sola:  el tamaño
     min 0, max N   opcional y varias:       los agregados
     min 0, max 1   opcional y una sola:     el tipo de leche

   El delta PUEDE SER NEGATIVO —"sin queso −200" es legitimo— y por eso no
   tiene el freno que si tiene `price`. Lo que protege el total es el piso en
   cero de `unitPriceWithVariants`, con su espejo `greatest(0, ...)` en el RPC.
   ========================================================================== */

export const grupoDeVariantesSchema = z
  .object({
    id: idSchema,
    productoId: idSchema,
    nombre: nombreSchema,
    /** 0 = se puede saltar. 1 o mas = hay que elegir. */
    min: z.int('cuántas hay que elegir va en números').nonnegative('no puede ser negativo'),
    /** Cuantas se pueden elegir a la vez. Nunca menos de una. */
    max: z
      .int('cuántas se pueden elegir va en números')
      .positive('se tiene que poder elegir al menos una'),
    eliminado: z.boolean()
  })
  .refine((g) => g.min <= g.max, {
    message: 'no se puede pedir más de lo que se deja elegir',
    path: ['min']
  });

/**
 * SI UN GRUPO YA EXISTE CON ESE NOMBRE.
 *
 * Dos grupos "Tamaño" en el mismo producto no son una configuración rara: son
 * un error. Al tomar orden aparecen como dos preguntas idénticas y las dos
 * obligatorias, así que el producto no se puede agregar sin contestar el mismo
 * tamaño dos veces.
 *
 * Pasó de verdad tocando dos veces "Agregar tamaños". Se compara sin tildes y
 * sin mayúsculas porque "Tamaño" y "tamaño" son el mismo grupo para quien mira
 * la pantalla.
 */
export function yaHayUnGrupoLlamado(
  grupos: readonly GrupoDeVariantes[],
  productoId: string,
  nombre: string
): boolean {
  const igual = nombre.trim().toLocaleLowerCase('es');
  return grupos.some(
    (g) =>
      g.productoId === productoId &&
      !g.eliminado &&
      g.nombre.trim().toLocaleLowerCase('es') === igual
  );
}

export const varianteSchema = z.object({
  id: idSchema,
  grupoId: idSchema,
  nombre: nombreSchema,
  /** Lo que le suma —o le resta— al precio de la unidad. */
  delta: z.int('lo que suma va en números enteros de colones'),
  eliminado: z.boolean()
});

export type GrupoDeVariantes = z.infer<typeof grupoDeVariantesSchema>;
export type Variante = z.infer<typeof varianteSchema>;

export const filaDeGrupoSchema = z
  .object({
    id: idSchema,
    product_id: idSchema,
    name: z.string(),
    min: z.number().int(),
    max: z.number().int(),
    deleted_at: z.string().nullable()
  })
  .transform(
    (f): GrupoDeVariantes => ({
      id: f.id,
      productoId: f.product_id,
      nombre: f.name,
      min: f.min,
      max: f.max,
      eliminado: f.deleted_at !== null
    })
  );

export const filaDeVarianteSchema = z
  .object({
    id: idSchema,
    group_id: idSchema,
    name: z.string(),
    price_delta: z.number().int(),
    deleted_at: z.string().nullable()
  })
  .transform(
    (f): Variante => ({
      id: f.id,
      grupoId: f.group_id,
      nombre: f.name,
      delta: f.price_delta,
      eliminado: f.deleted_at !== null
    })
  );

export interface ColumnasDeGrupo {
  product_id: string;
  name: string;
  min: number;
  max: number;
}

export interface ColumnasDeVariante {
  group_id: string;
  name: string;
  price_delta: number;
}

export const columnasDeGrupo = (g: GrupoDeVariantes): ColumnasDeGrupo => ({
  product_id: g.productoId,
  name: g.nombre,
  min: g.min,
  max: g.max
});

export const columnasDeVariante = (v: Variante): ColumnasDeVariante => ({
  group_id: v.grupoId,
  name: v.nombre,
  price_delta: v.delta
});

export interface GrupoConVariantes {
  grupo: GrupoDeVariantes;
  variantes: Variante[];
}

/**
 * LAS PREGUNTAS DE UN PRODUCTO, EN EL ORDEN EN QUE SE HACEN.
 *
 * No hay columna de orden y no hace falta: el orden se DEDUCE de lo que
 * significa cada grupo.
 *
 * Primero los obligatorios (`min` mayor), porque el tamaño se elige antes que
 * los agregados —el agregado se piensa sobre un plato que ya se decidio—, y
 * dentro de cada uno las variantes por precio: "Pequeño, Mediano, Grande" sale
 * solo, sin que nadie tenga que numerarlas.
 *
 * Una columna de orden seria un campo mas en el formulario y una decision mas
 * que tomar cada vez, para llegar al mismo resultado.
 */
export function gruposDelProducto(
  grupos: readonly GrupoDeVariantes[],
  variantes: readonly Variante[],
  productoId: string
): GrupoConVariantes[] {
  return grupos
    .filter((g) => g.productoId === productoId && !g.eliminado)
    .sort((a, b) => b.min - a.min || a.nombre.localeCompare(b.nombre, 'es'))
    .map((grupo) => ({
      grupo,
      variantes: variantes
        .filter((v) => v.grupoId === grupo.id && !v.eliminado)
        .sort((a, b) => a.delta - b.delta || a.nombre.localeCompare(b.nombre, 'es'))
    }))
    // Un grupo sin variantes vivas no es una pregunta: es una pantalla vacia
    // que ademas no se podria contestar si fuera obligatorio.
    .filter((g) => g.variantes.length > 0);
}

/**
 * Que le falta a una eleccion para poder agregarse, o `null` si esta completa.
 *
 * Devuelve UNA frase y no una lista: quien esta en el mostrador arregla una
 * cosa por vez, y una lista de tres reclamos arriba de la pantalla no dice
 * cual toca ahora.
 */
export function loQueFaltaElegir(
  grupos: readonly GrupoConVariantes[],
  elegidas: readonly { groupId: string }[]
): string | null {
  for (const { grupo } of grupos) {
    const cuantas = elegidas.filter((e) => e.groupId === grupo.id).length;
    if (cuantas < grupo.min) return `Falta elegir ${grupo.nombre.toLocaleLowerCase('es')}.`;
    if (cuantas > grupo.max) {
      return grupo.max === 1
        ? `En ${grupo.nombre.toLocaleLowerCase('es')} se elige una sola.`
        : `En ${grupo.nombre.toLocaleLowerCase('es')} se eligen hasta ${String(grupo.max)}.`;
    }
  }
  return null;
}
