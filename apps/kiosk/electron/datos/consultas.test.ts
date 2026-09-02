import { describe, expect, it } from 'vitest';
import { CONSULTAS, esConsultaConocida, leerFilas } from './consultas.js';

const ID = '01930000-5555-7000-8000-000000000001';
const OTRO = '01930000-5555-7000-8000-000000000002';

const fila = {
  id: ID,
  category_id: OTRO,
  name: 'Café',
  price: 1500,
  image_url: null,
  is_available: 1,
  is_active: 1,
  deleted_at: null
};

describe('la lista cerrada', () => {
  /**
   * ES LA LINEA DE SEGURIDAD DE ESTE ARCHIVO. En la replica viven los
   * `pin_hash` de los empleados; si el renderer pudiera mandar SQL, podria
   * leerlos. Con nombres, lee lo que esta escrito y nada mas.
   */
  it('no reconoce un nombre que no esta en la lista', () => {
    expect(esConsultaConocida('empleados')).toBe(false);
    expect(esConsultaConocida('SELECT * FROM employees')).toBe(false);
  });

  it('no se deja engañar por lo que hereda todo objeto', () => {
    expect(esConsultaConocida('toString')).toBe(false);
    expect(esConsultaConocida('constructor')).toBe(false);
  });

  it('reconoce las cuatro que existen', () => {
    expect(esConsultaConocida('categorias')).toBe(true);
    expect(esConsultaConocida('productos')).toBe(true);
    expect(esConsultaConocida('gruposDeVariantes')).toBe(true);
    expect(esConsultaConocida('variantes')).toBe(true);
  });

  /**
   * `select *` traeria cualquier columna que alguien agregue despues, incluida
   * una que no deberia cruzar el IPC.
   */
  it('ninguna consulta usa select *', () => {
    for (const consulta of Object.values(CONSULTAS)) {
      expect(consulta.sql).not.toMatch(/SELECT \*/i);
    }
  });

  /**
   * Lo borrado BAJA a proposito, para que el borrado se propague, y la
   * pantalla de administracion tiene que poder verlo para restaurarlo. El
   * filtro del menu vive en `estaEnElMenu`, no en el SQL.
   */
  it('ninguna consulta esconde lo borrado', () => {
    for (const consulta of Object.values(CONSULTAS)) {
      expect(consulta.sql).not.toMatch(/deleted_at IS NULL/i);
    }
  });

  it('ninguna consulta toca la tabla de empleados', () => {
    for (const consulta of Object.values(CONSULTAS)) {
      expect(consulta.sql).not.toMatch(/employees|pin_hash/i);
    }
  });
});

describe('leer las filas', () => {
  it('devuelve el dominio, no las columnas', () => {
    const [producto] = leerFilas(CONSULTAS.productos, [fila]) as { nombre: string }[];
    expect(producto?.nombre).toBe('Café');
  });

  /**
   * UNA FILA ROTA NO TUMBA LA LISTA. Sin catalogo no se vende, y el negocio no
   * puede parar porque una fila vino con una columna rara.
   */
  it('descarta la fila rota y deja pasar las buenas', () => {
    const motivos: string[] = [];

    const leidas = leerFilas(
      CONSULTAS.productos,
      [fila, { ...fila, id: 'esto no es un uuid' }, { ...fila, id: OTRO }],
      (m) => motivos.push(m)
    );

    expect(leidas).toHaveLength(2);
    expect(motivos).toHaveLength(1);
    expect(motivos[0]).toMatch(/id/);
  });

  it('una lista vacia no es un error', () => {
    expect(leerFilas(CONSULTAS.categorias, [])).toEqual([]);
  });
});

describe('las variantes', () => {
  const grupo = {
    id: ID,
    product_id: OTRO,
    name: 'Tamaño',
    min: 1,
    max: 1,
    deleted_at: null
  };

  it('un grupo llega como dominio, con su borrado traducido', () => {
    const [leido] = leerFilas(CONSULTAS.gruposDeVariantes, [
      { ...grupo, deleted_at: '2026-09-02T10:00:00.000Z' }
    ]) as { nombre: string; eliminado: boolean }[];

    expect(leido?.nombre).toBe('Tamaño');
    expect(leido?.eliminado).toBe(true);
  });

  /** "Sin queso −200" baja el precio de esa unidad: el delta viaja negativo. */
  it('una variante conserva su delta negativo', () => {
    const [leida] = leerFilas(CONSULTAS.variantes, [
      { id: ID, group_id: OTRO, name: 'Sin queso', price_delta: -200, deleted_at: null }
    ]) as { delta: number }[];

    expect(leida?.delta).toBe(-200);
  });

  /**
   * `min` y `max` son nombres de funcion de agregacion: sin comillas, un motor
   * puede tomarlos como tales adentro de la lista de columnas.
   */
  it('min y max van entrecomillados', () => {
    expect(CONSULTAS.gruposDeVariantes.sql).toContain('"min"');
    expect(CONSULTAS.gruposDeVariantes.sql).toContain('"max"');
  });
});
