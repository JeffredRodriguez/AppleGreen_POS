import { describe, expect, it } from 'vitest';
import { CONSULTAS, esConsultaConocida, leerFilas, leerParametros } from './consultas.js';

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
    expect(esConsultaConocida('pinDeCadaEmpleado')).toBe(false);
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

  /**
   * EL GUARDIA SE VOLVIO MAS PRECISO, NO DESAPARECIO.
   *
   * Hasta F4 decia "ninguna consulta toca la tabla de empleados", porque no
   * habia ninguna. F5 necesita una: el README 5.8 dice que **el control no es
   * el permiso, es el rastro** —`opened_by`, `closed_by`, `cancelled_by`— y un
   * rastro que ninguna pantalla puede leer no es un rastro, es una columna.
   *
   * Lo que se protege es lo que de verdad importa: `pin_hash` vive en esa misma
   * tabla y baja a la PC a proposito, para que haya login sin red. Eso no cruza
   * el IPC nunca.
   */
  it('ninguna consulta lee el hash del PIN', () => {
    for (const consulta of Object.values(CONSULTAS)) {
      expect(consulta.sql).not.toMatch(/pin_hash/i);
    }
  });

  /**
   * Y la unica que toca `employees` nombra sus columnas: `select *` traeria el
   * hash sin que nadie lo escriba. La regla general ya lo prohibe; esto lo fija
   * sobre la tabla donde equivocarse cuesta caro.
   */
  it('la consulta de empleados nombra sus columnas', () => {
    const conEmpleados = Object.entries(CONSULTAS).filter(([, c]) =>
      /employees/i.test(c.sql)
    );
    expect(conEmpleados.map(([nombre]) => nombre)).toEqual(['empleados']);
    expect(CONSULTAS.empleados.sql).toBe(
      'SELECT id, name, role, is_active, deleted_at FROM employees ORDER BY name'
    );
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

describe('la caja', () => {
  /**
   * LAS DOS CONSULTAS DE TURNO PIDEN LAS MISMAS COLUMNAS.
   *
   * `filaDeTurnoSchema` las exige todas. Una que falte en una de las dos deja
   * esa pantalla sin turno —con un error de validacion en la consola y nada
   * dibujado—, que es la peor forma de fallar: la caja parece cerrada.
   */
  it('el turno abierto y los cerrados traen las mismas columnas', () => {
    const columnas = (sql: string): string =>
      (/SELECT (.*?) FROM cash_shifts/.exec(sql)?.[1] ?? '').trim();

    expect(columnas(CONSULTAS.turnoAbierto.sql)).toBe(columnas(CONSULTAS.turnosCerrados.sql));
    expect(columnas(CONSULTAS.turnoAbierto.sql)).toContain('difference');
  });

  /**
   * EL `OR` QUE PARECE DE MAS (README 5.6). `open_shift` adopta las huerfanas
   * del dia del lado del SERVIDOR, y esa asignacion puede no haber bajado
   * todavia —o no bajar nunca, si la PC esta sin internet—. Sin el, una venta
   * cobrada antes de abrir la caja no aparece en lo que la pantalla dice que
   * deberia haber, y quien cuenta el cajon anota una diferencia falsa.
   */
  it('el efectivo del turno cuenta tambien las huerfanas del dia', () => {
    expect(CONSULTAS.efectivoDelTurno.sql).toContain(
      'o.shift_id IS NULL AND o.business_day = ?'
    );
  });

  /** Las anuladas cuentan: lo que saca su plata es el payout (README 5.12). */
  it('el efectivo del turno no filtra por estado', () => {
    expect(CONSULTAS.efectivoDelTurno.sql).not.toMatch(/status/i);
  });

  it('el efectivo del turno pide un id y un dia de negocio, en ese orden', () => {
    const buenos = leerParametros(CONSULTAS.efectivoDelTurno, [
      '01930000-6666-7000-8000-000000000001',
      '2026-09-01'
    ]);
    expect(buenos).toEqual(['01930000-6666-7000-8000-000000000001', '2026-09-01']);

    // Al reves no: un dia de negocio no es un uuid.
    expect(leerParametros(CONSULTAS.efectivoDelTurno, ['2026-09-01', 'x'])).toBeNull();
  });

  it('un turno se lee como dominio, con su desglose ya interpretado', () => {
    const [turno] = leerFilas(CONSULTAS.turnoAbierto, [
      {
        id: '01930000-6666-7000-8000-000000000001',
        opened_at: '2026-09-01T12:00:00.000Z',
        opened_by: '01930000-7777-7000-8000-000000000001',
        opening_amount: 50000,
        opening_breakdown: '[{"valor":10000,"cantidad":5}]',
        closed_at: null,
        closed_by: null,
        counted_amount: null,
        expected_amount: null,
        closing_breakdown: null,
        cash_sales: null,
        movements_total: null,
        difference: null
      }
    ]) as { apertura: number; desgloseDeApertura: unknown[]; desgloseDeCierre: unknown[] }[];

    expect(turno?.apertura).toBe(50000);
    expect(turno?.desgloseDeApertura).toEqual([{ valor: 10000, cantidad: 5 }]);
    expect(turno?.desgloseDeCierre).toEqual([]);
  });

  /**
   * Un desglose ilegible no puede dejar la caja sin cerrar: los montos —que es
   * lo que hace falta para el arqueo— estan en sus propias columnas. Misma
   * indulgencia que un ticket roto en la lista de ordenes.
   */
  it('un desglose roto no tumba el turno', () => {
    const [turno] = leerFilas(CONSULTAS.turnoAbierto, [
      {
        id: '01930000-6666-7000-8000-000000000001',
        opened_at: '2026-09-01T12:00:00.000Z',
        opened_by: '01930000-7777-7000-8000-000000000001',
        opening_amount: 50000,
        opening_breakdown: '{esto no es json',
        closed_at: null,
        closed_by: null,
        counted_amount: null,
        expected_amount: null,
        closing_breakdown: null,
        cash_sales: null,
        movements_total: null,
        difference: null
      }
    ]) as { apertura: number; desgloseDeApertura: unknown[] }[];

    expect(turno?.apertura).toBe(50000);
    expect(turno?.desgloseDeApertura).toEqual([]);
  });
});

describe('los reportes', () => {
  const DEL_REPORTE = [
    'ventasPorDia',
    'pagosPorMetodo',
    'productosVendidos',
    'ventasPorEmpleado',
    'descuentosPorMotivo'
  ] as const;

  /**
   * TODO SE RECORTA POR `business_day`, NUNCA POR `created_at`.
   *
   * Una venta de las 00:30 del miércoles pertenece al martes (README 5.5). Una
   * consulta que recorte por el instante la pone en el miércoles, y entonces el
   * reporte no cuadra con el arqueo del turno que la cobró — que es exactamente
   * el "la caja no cuadra con el reporte" del 5.6.
   */
  it('ninguna recorta por created_at', () => {
    for (const nombre of DEL_REPORTE) {
      expect(CONSULTAS[nombre].sql).toContain('business_day BETWEEN ? AND ?');
      expect(CONSULTAS[nombre].sql).not.toMatch(/created_at/i);
    }
  });

  it('las cinco piden dos dias de negocio', () => {
    for (const nombre of DEL_REPORTE) {
      expect(leerParametros(CONSULTAS[nombre], ['2026-08-27', '2026-09-02'])).toEqual([
        '2026-08-27',
        '2026-09-02'
      ]);
      // Un uuid no es un dia de negocio.
      expect(
        leerParametros(CONSULTAS[nombre], ['01930000-6666-7000-8000-000000000001', '2026-09-02'])
      ).toBeNull();
    }
  });

  /*
   * LAS DOS REGLAS DE LAS ANULADAS, Y LAS DOS SON CORRECTAS.
   *
   * Lo que se VENDIO no las cuenta: una orden anulada no es una venta. Lo que
   * se COBRO si, porque la plata entro al cajon — y lo que la saca es el
   * movimiento `payout` de la anulacion (README 5.12).
   */
  it('lo vendido excluye las anuladas y las cuenta aparte', () => {
    expect(CONSULTAS.ventasPorDia.sql).toContain('AS anuladas');
    expect(CONSULTAS.ventasPorDia.sql).toContain(
      "sum(CASE WHEN status = 'cancelled' THEN 0 ELSE total END)"
    );
  });

  it('lo cobrado NO filtra las anuladas, y dice cuanto de eso lo es', () => {
    expect(CONSULTAS.pagosPorMetodo.sql).not.toMatch(/status != 'cancelled'/);
    expect(CONSULTAS.pagosPorMetodo.sql).toContain('AS anulado');
  });

  it('el top de productos y los descuentos si excluyen las anuladas', () => {
    expect(CONSULTAS.productosVendidos.sql).toContain("status != 'cancelled'");
    expect(CONSULTAS.descuentosPorMotivo.sql).toContain("status != 'cancelled'");
  });

  /**
   * UN PRODUCTO BORRADO SIGUE HABIENDOSE VENDIDO. Con un `JOIN` a secas su
   * renglon desaparece del top y la suma de la tabla ya no llega al total de
   * arriba, que es de las cosas que cualquiera nota.
   */
  it('el top de productos no pierde los que ya no estan en el catalogo', () => {
    expect(CONSULTAS.productosVendidos.sql).toContain('LEFT JOIN products');
  });

  it('una fila de venta por dia llega como dominio', () => {
    const [dia] = leerFilas(CONSULTAS.ventasPorDia, [
      { dia: '2026-09-02', ordenes: 9, anuladas: 1, total: 51800, descuentos: 1500 }
    ]) as { dia: string; ordenes: number; total: number }[];

    expect(dia?.dia).toBe('2026-09-02');
    expect(dia?.total).toBe(51800);
  });

  it('un metodo de pago que no existe se descarta, no rompe la lista', () => {
    const buenas = leerFilas(CONSULTAS.pagosPorMetodo, [
      { metodo: 'cash', total: 402600, anulado: 3800, cuantos: 84 },
      { metodo: 'cheque', total: 1000, anulado: 0, cuantos: 1 }
    ]);
    expect(buenas).toHaveLength(1);
  });
});
