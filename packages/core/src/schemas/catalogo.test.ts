import { describe, expect, it } from 'vitest';
import {
  RUTA_DE_FOTO,
  categoriaSchema,
  columnasDeProducto,
  estaEnElMenu,
  filaDeCategoriaSchema,
  filaDeProductoSchema,
  productoSchema,
  seMuestraLaCategoria
} from './catalogo.js';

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

  it('rechaza cualquier extension que no sea webp', () => {
    expect(RUTA_DE_FOTO.test(`products/${ID}.png`)).toBe(false);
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
