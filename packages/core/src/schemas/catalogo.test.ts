import { describe, expect, it } from 'vitest';
import {
  RUTA_DE_FOTO,
  categoriaSchema,
  columnasDeProducto,
  estaEnElMenu,
  filaDeCategoriaSchema,
  filaDeGrupoSchema,
  filaDeProductoSchema,
  filaDeVarianteSchema,
  grupoDeVariantesSchema,
  gruposDelProducto,
  loQueFaltaElegir,
  normalizarReferenciaDeFoto,
  productoSchema,
  seMuestraLaCategoria,
  yaHayUnGrupoLlamado
} from './catalogo.js';
import type { GrupoDeVariantes, Variante } from './catalogo.js';

const ID = '01930000-5555-7000-8000-000000000001';
const OTRO = '01930000-5555-7000-8000-000000000002';

const producto = {
  id: ID,
  categoriaId: OTRO,
  nombre: 'Café',
  precio: 1500,
  foto: null,
  disponible: true,
  activo: true,
  eliminado: false
};

describe('el precio', () => {
  it('acepta cero: un producto de cortesia existe', () => {
    expect(productoSchema.safeParse({ ...producto, precio: 0 }).success).toBe(true);
  });

  it('rechaza un precio negativo, igual que el CHECK de la base', () => {
    expect(productoSchema.safeParse({ ...producto, precio: -1500 }).success).toBe(false);
  });

  /**
   * El mismo motivo por el que `colonesSchema` es `z.int()`: truncar seria
   * perder un colon en silencio (README 5.15).
   */
  it('rechaza un precio con decimales en vez de truncarlo', () => {
    expect(productoSchema.safeParse({ ...producto, precio: 1500.5 }).success).toBe(false);
  });
});

describe('el nombre', () => {
  it('recorta los espacios de los bordes', () => {
    const leido = productoSchema.parse({ ...producto, nombre: '  Café  ' });
    expect(leido.nombre).toBe('Café');
  });

  /**
   * Un `min(1)` a secas lo dejaria pasar y el CHECK `btrim(name) <> ''` lo
   * rechazaria del otro lado, cuando ya no hay nadie mirando el formulario.
   */
  it('rechaza un nombre de puros espacios', () => {
    expect(productoSchema.safeParse({ ...producto, nombre: '   ' }).success).toBe(false);
  });

  it('rechaza el vacio en una categoria tambien', () => {
    expect(
      categoriaSchema.safeParse({ id: ID, nombre: '', orden: 0, activa: true, eliminada: false })
        .success
    ).toBe(false);
  });
});

describe('la ruta de la foto', () => {
  it('acepta products/<uuid>.webp', () => {
    expect(RUTA_DE_FOTO.test(`products/${ID}.webp`)).toBe(true);
  });

  /**
   * ESTO ES SEGURIDAD, no forma. La ruta se convierte en un nombre de archivo
   * en el disco de la PC; con `..` la cache se escribiria en otra carpeta.
   */
  it('rechaza una ruta con .. adentro', () => {
    expect(RUTA_DE_FOTO.test('products/../../etc/passwd.webp')).toBe(false);
    expect(productoSchema.safeParse({ ...producto, foto: '../fuera.webp' }).success).toBe(false);
  });

  it('rechaza una carpeta que no es products/', () => {
    expect(RUTA_DE_FOTO.test(`otro/${ID}.webp`)).toBe(false);
  });

  it('rechaza extensiones png que no son una referencia legacy numerica', () => {
    expect(RUTA_DE_FOTO.test(`products/${ID}.png`)).toBe(false);
  });

  it('acepta llaves png numericas del bucket de productos', () => {
    expect(RUTA_DE_FOTO.test('products/3.png')).toBe(true);
    expect(RUTA_DE_FOTO.test('products/3.jpg')).toBe(false);
  });

  it('normaliza nombres png y URLs firmadas sin conservar el token', () => {
    expect(normalizarReferenciaDeFoto('3.png')).toBe('products/3.png');
    expect(
      normalizarReferenciaDeFoto(
        'https://hmxpdvvppopwhdgvlprg.supabase.co/storage/v1/object/sign/products/3.png?token=secreto'
      )
    ).toBe('products/3.png');
  });

  it('no acepta URLs de otros hosts como referencias de imagen', () => {
    expect(normalizarReferenciaDeFoto('https://example.com/products/3.png')).toBeNull();
  });

  it('acepta null: un producto sin foto se vende igual', () => {
    expect(productoSchema.safeParse({ ...producto, foto: null }).success).toBe(true);
  });
});

describe('de la replica al dominio', () => {
  it('traduce 0 y 1 a booleanos', () => {
    const leido = filaDeProductoSchema.parse({
      id: ID,
      category_id: OTRO,
      name: 'Café',
      price: 1500,
      image_url: null,
      is_available: 1,
      is_active: 0,
      deleted_at: null
    });
    expect(leido.disponible).toBe(true);
    expect(leido.activo).toBe(false);
    expect(leido.eliminado).toBe(false);
  });

  /**
   * El caso que da la traduccion por hecha: `'1' === 1` es false en
   * JavaScript, y un producto disponible se veria agotado sin ningun error.
   */
  it("traduce el texto '1' igual que el numero 1", () => {
    const leido = filaDeCategoriaSchema.parse({
      id: ID,
      name: 'Bebidas',
      sort_order: 1,
      is_active: '1',
      deleted_at: null
    });
    expect(leido.activa).toBe(true);
  });

  it('trata una ruta de foto con forma rara como si no hubiera foto', () => {
    const leido = filaDeProductoSchema.parse({
      id: ID,
      category_id: OTRO,
      name: 'Café',
      price: 1500,
      image_url: '../fuera.webp',
      is_available: 1,
      is_active: 1,
      deleted_at: null
    });
    expect(leido.foto).toBeNull();
  });

  it('normaliza la URL firmada del Storage a una llave sin token', () => {
    const leido = filaDeProductoSchema.parse({
      id: ID,
      category_id: OTRO,
      name: 'Café',
      price: 1500,
      image_url:
        'https://hmxpdvvppopwhdgvlprg.supabase.co/storage/v1/object/sign/products/3.png?token=secreto',
      is_available: 1,
      is_active: 1,
      deleted_at: null
    });
    expect(leido.foto).toBe('products/3.png');
  });
});

describe('del dominio a las columnas', () => {
  it('los booleanos suben como 0 y 1', () => {
    const columnas = columnasDeProducto({ ...producto, disponible: false, activo: true });
    expect(columnas.is_available).toBe(0);
    expect(columnas.is_active).toBe(1);
  });

  /** El id NO va en las columnas: lo pone quien escribe, como clave. */
  it('no incluye el id', () => {
    expect(Object.keys(columnasDeProducto(producto))).not.toContain('id');
  });
});

describe('que se ve al tomar orden', () => {
  it('un producto disponible, activo y sin borrar se ve', () => {
    expect(estaEnElMenu(producto)).toBe(true);
  });

  /**
   * Las tres condiciones tienen que estar. Que la funcion exista es
   * precisamente para que una pantalla no se acuerde solo de dos.
   */
  it.each([
    ['agotado hoy', { disponible: false }],
    ['retirado del menu', { activo: false }],
    ['borrado', { eliminado: true }]
  ])('un producto %s no se ve', (_que, cambio) => {
    expect(estaEnElMenu({ ...producto, ...cambio })).toBe(false);
  });

  it('una categoria borrada no se muestra aunque siga activa', () => {
    const categoria = { id: ID, nombre: 'Bebidas', orden: 1, activa: true, eliminada: true };
    expect(seMuestraLaCategoria(categoria)).toBe(false);
  });

  /**
   * `deleted_at` baja hasta la replica a proposito: es lo que hace que el
   * borrado se propague a una PC que estuvo desconectada.
   */
  it('el borrado llega desde la replica en deleted_at', () => {
    const leido = filaDeProductoSchema.parse({
      id: ID,
      category_id: OTRO,
      name: 'Café',
      price: 1500,
      image_url: null,
      is_available: 1,
      is_active: 1,
      deleted_at: '2026-09-01T00:00:00.000Z'
    });
    expect(leido.eliminado).toBe(true);
    expect(estaEnElMenu(leido)).toBe(false);
  });
});

/* ==========================================================================
   LAS VARIANTES.
   ========================================================================== */

const GRUPO_TAM = '01930000-6666-7000-8000-000000000001';
const GRUPO_EXTRA = '01930000-6666-7000-8000-000000000002';

const grupo = (id: string, cambios: Partial<GrupoDeVariantes> = {}): GrupoDeVariantes => ({
  id,
  productoId: ID,
  nombre: 'Tamaño',
  min: 1,
  max: 1,
  eliminado: false,
  ...cambios
});

const variante = (id: string, grupoId: string, cambios: Partial<Variante> = {}): Variante => ({
  id,
  grupoId,
  nombre: 'Grande',
  delta: 500,
  eliminado: false,
  ...cambios
});

describe('el contrato de un grupo', () => {
  it('un grupo que pide mas de lo que deja elegir se rechaza', () => {
    const leido = grupoDeVariantesSchema.safeParse(grupo(GRUPO_TAM, { min: 2, max: 1 }));
    expect(leido.success).toBe(false);
  });

  it('opcional y de varias es valido: los agregados', () => {
    expect(grupoDeVariantesSchema.safeParse(grupo(GRUPO_EXTRA, { min: 0, max: 5 })).success).toBe(
      true
    );
  });

  /** "sin queso −200" es una variante legitima y su delta es negativo de verdad. */
  it('el delta puede ser negativo', () => {
    const leida = filaDeVarianteSchema.parse({
      id: GRUPO_TAM,
      group_id: GRUPO_EXTRA,
      name: 'Sin queso',
      price_delta: -200,
      deleted_at: null
    });
    expect(leida.delta).toBe(-200);
  });

  it('el borrado suave llega marcado desde la replica', () => {
    const leido = filaDeGrupoSchema.parse({
      id: GRUPO_TAM,
      product_id: ID,
      name: 'Tamaño',
      min: 1,
      max: 1,
      deleted_at: '2026-09-02T10:00:00.000Z'
    });
    expect(leido.eliminado).toBe(true);
  });
});

describe('las preguntas de un producto', () => {
  const grupos = [
    grupo(GRUPO_EXTRA, { nombre: 'Agregados', min: 0, max: 3 }),
    grupo(GRUPO_TAM, { nombre: 'Tamaño', min: 1, max: 1 })
  ];
  const variantes = [
    variante('01930000-7777-7000-8000-000000000001', GRUPO_TAM, { nombre: 'Grande', delta: 500 }),
    variante('01930000-7777-7000-8000-000000000002', GRUPO_TAM, { nombre: 'Pequeño', delta: -300 }),
    variante('01930000-7777-7000-8000-000000000003', GRUPO_EXTRA, { nombre: 'Queso', delta: 400 })
  ];

  /**
   * El tamaño se elige antes que los agregados: el agregado se piensa sobre un
   * plato que ya se decidio. Sale del `min` y no de una columna de orden.
   */
  it('lo obligatorio se pregunta primero', () => {
    const armados = gruposDelProducto(grupos, variantes, ID);
    expect(armados.map((g) => g.grupo.nombre)).toEqual(['Tamaño', 'Agregados']);
  });

  it('las variantes salen de la mas barata a la mas cara', () => {
    const [tamano] = gruposDelProducto(grupos, variantes, ID);
    expect(tamano?.variantes.map((v) => v.nombre)).toEqual(['Pequeño', 'Grande']);
  });

  /** Un grupo obligatorio sin respuestas dejaria el producto imposible de agregar. */
  it('un grupo sin variantes vivas no se pregunta', () => {
    const armados = gruposDelProducto(
      grupos,
      variantes.map((v) => (v.grupoId === GRUPO_EXTRA ? { ...v, eliminado: true } : v)),
      ID
    );
    expect(armados.map((g) => g.grupo.nombre)).toEqual(['Tamaño']);
  });

  it('un grupo borrado no se pregunta', () => {
    const armados = gruposDelProducto(
      grupos.map((g) => (g.id === GRUPO_TAM ? { ...g, eliminado: true } : g)),
      variantes,
      ID
    );
    expect(armados.map((g) => g.grupo.nombre)).toEqual(['Agregados']);
  });

  it('los grupos de otro producto no se cuelan', () => {
    expect(gruposDelProducto(grupos, variantes, OTRO)).toEqual([]);
  });
});

describe('que le falta a una eleccion', () => {
  const armados = [
    { grupo: grupo(GRUPO_TAM, { nombre: 'Tamaño', min: 1, max: 1 }), variantes: [] },
    { grupo: grupo(GRUPO_EXTRA, { nombre: 'Agregados', min: 0, max: 2 }), variantes: [] }
  ];

  it('sin el obligatorio, lo dice con el nombre del grupo', () => {
    expect(loQueFaltaElegir(armados, [])).toBe('Falta elegir tamaño.');
  });

  it('con el obligatorio puesto, ya se puede agregar', () => {
    expect(loQueFaltaElegir(armados, [{ groupId: GRUPO_TAM }])).toBe(null);
  });

  it('pasarse del maximo se dice con el maximo', () => {
    expect(
      loQueFaltaElegir(armados, [
        { groupId: GRUPO_TAM },
        { groupId: GRUPO_EXTRA },
        { groupId: GRUPO_EXTRA },
        { groupId: GRUPO_EXTRA }
      ])
    ).toBe('En agregados se eligen hasta 2.');
  });

  it('en un grupo de uno solo lo dice en singular', () => {
    expect(loQueFaltaElegir(armados, [{ groupId: GRUPO_TAM }, { groupId: GRUPO_TAM }])).toBe(
      'En tamaño se elige una sola.'
    );
  });
});

describe('un grupo repetido', () => {
  /**
   * DOS GRUPOS "TAMAÑO" EN EL MISMO PRODUCTO NO SON UNA CONFIGURACIÓN RARA:
   * son dos preguntas idénticas y las dos obligatorias al tomar orden, así que
   * el producto no se puede agregar sin contestar el mismo tamaño dos veces.
   * Pasó de verdad tocando dos veces "Agregar tamaños".
   */
  it('lo reconoce aunque cambien las mayúsculas y los espacios', () => {
    const puestos = [grupo(GRUPO_TAM, { nombre: 'Tamaño' })];

    expect(yaHayUnGrupoLlamado(puestos, ID, 'Tamaño')).toBe(true);
    expect(yaHayUnGrupoLlamado(puestos, ID, '  tamaño ')).toBe(true);
    expect(yaHayUnGrupoLlamado(puestos, ID, 'Extras')).toBe(false);
  });

  /** Uno borrado dejó de existir: su nombre se puede volver a usar. */
  it('uno borrado no cuenta', () => {
    const puestos = [grupo(GRUPO_TAM, { nombre: 'Tamaño', eliminado: true })];
    expect(yaHayUnGrupoLlamado(puestos, ID, 'Tamaño')).toBe(false);
  });

  it('el de otro producto tampoco', () => {
    const puestos = [grupo(GRUPO_TAM, { nombre: 'Tamaño', productoId: OTRO })];
    expect(yaHayUnGrupoLlamado(puestos, ID, 'Tamaño')).toBe(false);
  });
});

describe('los mensajes que lee una persona', () => {
  /**
   * Los de fábrica de Zod llegaban a la pantalla tal cual —"Too small: expected
   * number to be >=0"— cuando alguien escribía una letra en el precio. Un
   * mensaje que no está en el idioma de quien lo lee no es un mensaje.
   */
  it('un precio inválido se explica en español', () => {
    const leido = productoSchema.safeParse({ ...producto, precio: -1 });
    expect(leido.success).toBe(false);
    if (leido.success) return;
    expect(leido.error.issues[0]?.message).toBe('el monto no puede ser negativo');
  });

  it('y un grupo mal armado también', () => {
    const leido = grupoDeVariantesSchema.safeParse(grupo(GRUPO_TAM, { max: 0 }));
    expect(leido.success).toBe(false);
    if (leido.success) return;
    expect(leido.error.issues[0]?.message).toBe('se tiene que poder elegir al menos una');
  });
});
