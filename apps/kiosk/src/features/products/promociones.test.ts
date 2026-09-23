import { describe, expect, it } from 'vitest';
import { arranqueDelDia, cierreDelDia, formatearColones } from '@agk/core';
import type { Categoria, Producto, Promocion } from '@agk/core';
import {
  COMBINACIONES,
  DIAS_DE_LA_SEMANA,
  TIPOS_DE_PROMO,
  comoSeLlaman,
  enumerar,
  explicarLaRegla,
  explicarLaVigencia,
  loQueFalta,
  loQueNoAplica,
  promocionNueva,
  reglaEnBlanco,
  sinLimites,
  tieneLimites
} from './promociones.js';

/**
 * LAS PROMOS, DICHAS EN CASTELLANO (TESTING capa 3).
 *
 * La frase no es adorno: es la mitad del argumento por el que el motor es una
 * union cerrada de cuatro tipos (README 5.16). "¿Por que esta orden tiene ¢500
 * menos?" tiene que poder contestarse leyendo.
 *
 * Y es donde un error se ve ANTES de guardarse: configurar una promo es la
 * unica cosa de la app donde alguien se puede equivocar sin enterarse nunca —un
 * 2x1 con el producto equivocado regala plata en silencio hasta que alguien
 * cuadre el mes—.
 */

const BATIDO = '01930000-9999-7000-8000-000000000001';
const CAFE = '01930000-9999-7000-8000-000000000002';
const BEBIDAS = '01930000-8888-7000-8000-000000000001';

const producto = (id: string, nombre: string): Producto => ({
  id,
  categoriaId: BEBIDAS,
  nombre,
  precio: 1600,
  foto: null,
  disponible: true,
  activo: true,
  eliminado: false
});

const PRODUCTOS = [producto(BATIDO, 'Batido verde'), producto(CAFE, 'Café')];
const CATEGORIAS: Categoria[] = [
  { id: BEBIDAS, nombre: 'Bebidas', orden: 1, activa: true, eliminada: false }
];

const COMO = comoSeLlaman(PRODUCTOS, CATEGORIAS);

const base: Promocion = {
  id: '01930000-7777-7000-8000-000000000001',
  nombre: '2x1 en batidos',
  activa: true,
  dias: [],
  apilable: true,
  regla: { kind: 'buy_x_get_y', productIds: [BATIDO], buyQty: 2, freeQty: 1 }
};

describe('enumerar', () => {
  it('uno solo va solo', () => {
    expect(enumerar(['Café'])).toBe('Café');
  });

  /* "Café, Casado y Fresco": la coma no reemplaza a la "y". */
  it('dos o mas se unen con "y" al final', () => {
    expect(enumerar(['Café', 'Casado'])).toBe('Café y Casado');
    expect(enumerar(['Café', 'Casado', 'Fresco'])).toBe('Café, Casado y Fresco');
  });

  it('ninguno no deja el renglon en blanco', () => {
    expect(enumerar([])).toBe('—');
  });
});

describe('la frase de la regla', () => {
  it('un 2x1 se lee como se dice en el mostrador', () => {
    expect(explicarLaRegla(base.regla, COMO)).toBe('Lleve 2, pague 1 en Batido verde');
  });

  it('un 3x2 dice 3 y 2, no 3 y 1', () => {
    expect(
      explicarLaRegla({ kind: 'buy_x_get_y', productIds: [CAFE], buyQty: 3, freeQty: 1 }, COMO)
    ).toBe('Lleve 3, pague 2 en Café');
  });

  it('un porcentaje sobre una categoria la nombra', () => {
    expect(
      explicarLaRegla(
        { kind: 'percent_off', scope: { on: 'categories', ids: [BEBIDAS] }, percent: 20 },
        COMO
      )
    ).toBe('20% en Bebidas');
  });

  it('un monto sobre la orden entera lo dice con esas palabras', () => {
    expect(
      explicarLaRegla({ kind: 'amount_off', scope: { on: 'order' }, amount: 500 }, COMO)
    ).toBe('₡500 menos en toda la orden');
  });

  it('un combo nombra lo que lleva y su precio', () => {
    expect(
      explicarLaRegla({ kind: 'combo_price', productIds: [BATIDO, CAFE], price: 3500 }, COMO)
      /* El separador de miles lo pone `formatearColones` y no es un espacio
         comun: escribirlo a mano acá compara dos caracteres distintos que se
         ven iguales. */
    ).toBe(`Batido verde y Café por ${formatearColones(3500)}`);
  });

  /**
   * UN PRODUCTO QUE YA NO ESTA NO DEJA LA FRASE ROTA.
   *
   * El catalogo se edita y las promos viejas quedan apuntando a ids que ya no
   * existen. Un hueco en la frase se lee como un error de la pantalla; decirlo
   * es lo que hace que el dueño sepa que tiene que arreglar la promo.
   */
  it('un producto borrado se dice, no se calla', () => {
    expect(
      explicarLaRegla(
        { kind: 'buy_x_get_y', productIds: ['no-existe'], buyQty: 2, freeQty: 1 },
        COMO
      )
    ).toContain('un producto que ya no está');
  });
});

describe('la frase de la vigencia', () => {
  it('sin restricciones dice "Siempre", no una lista vacia', () => {
    expect(explicarLaVigencia(base)).toBe('Siempre');
  });

  it('los dias se dicen en orden de semana, no en el que se tocaron', () => {
    expect(explicarLaVigencia({ ...base, dias: [4, 2] })).toBe('martes y jueves');
  });

  it('una franja completa se lee de corrido', () => {
    expect(
      explicarLaVigencia({ ...base, dias: [2], horaDesde: '14:00', horaHasta: '17:00' })
    ).toBe('martes, de 14:00 a 17:00');
  });

  it('media franja tambien se lee', () => {
    expect(explicarLaVigencia({ ...base, horaDesde: '14:00' })).toBe('desde las 14:00');
    expect(explicarLaVigencia({ ...base, horaHasta: '17:00' })).toBe('hasta las 17:00');
  });

  it('los siete dias marcados es lo mismo que ninguno', () => {
    expect(explicarLaVigencia({ ...base, dias: [0, 1, 2, 3, 4, 5, 6] })).toBe('Siempre');
  });
});

describe('lo que falta antes de guardar', () => {
  it('una promo completa no tiene nada que decir', () => {
    expect(loQueFalta(base)).toBeNull();
  });

  it('sin nombre no se guarda: es lo que lee quien cobra', () => {
    expect(loQueFalta({ ...base, nombre: '   ' })).not.toBeNull();
  });

  it('un 2x1 sin productos no se guarda', () => {
    expect(
      loQueFalta({
        ...base,
        regla: { kind: 'buy_x_get_y', productIds: [], buyQty: 2, freeQty: 1 }
      })
    ).not.toBeNull();
  });

  /* "Lleve 2, pague 0" no es una promocion: es regalar el producto. */
  it('regalar tantas como se llevan no se guarda', () => {
    expect(
      loQueFalta({
        ...base,
        regla: { kind: 'buy_x_get_y', productIds: [BATIDO], buyQty: 2, freeQty: 2 }
      })
    ).not.toBeNull();
  });

  it('un combo con un solo producto no es un combo', () => {
    expect(
      loQueFalta({ ...base, regla: { kind: 'combo_price', productIds: [BATIDO], price: 3500 } })
    ).not.toBeNull();
  });

  it('un porcentaje sobre categorias sin categorias no se guarda', () => {
    expect(
      loQueFalta({
        ...base,
        regla: { kind: 'percent_off', scope: { on: 'categories', ids: [] }, percent: 20 }
      })
    ).not.toBeNull();
  });

  /* Una franja de las 14:00 a las 14:00 es un instante, no una franja: no
     aplicaria nunca, y una promo que no se activa jamas es la falla que nadie
     reporta. */
  it('una franja que empieza y termina a la misma hora no se guarda', () => {
    expect(loQueFalta({ ...base, horaDesde: '14:00', horaHasta: '14:00' })).not.toBeNull();
  });

  it('media franja SI se guarda: "de las dos en adelante" es una promo de tarde', () => {
    expect(loQueFalta({ ...base, horaDesde: '14:00' })).toBeNull();
  });
});

describe('una promo nueva', () => {
  /**
   * NACE APAGADA. Entre "el dueño configuro una promo y no se aplico" y "el
   * dueño abrio el formulario y el negocio empezo a regalar producto", el
   * primero se nota al probarla y el segundo se descubre en el arqueo.
   */
  it('nace apagada', () => {
    expect(promocionNueva().activa).toBe(false);
  });

  it('nace con un id propio cada vez', () => {
    expect(promocionNueva().id).not.toBe(promocionNueva().id);
  });
});

describe('cambiar de tipo', () => {
  /* Los campos de un 2x1 y los de un combo no significan lo mismo: arrastrar un
     `productIds` de uno a otro produce una promo que parece configurada. */
  it('reemplaza la regla entera, sin arrastrar campos', () => {
    const combo = reglaEnBlanco('combo_price');
    expect(combo).toEqual({ kind: 'combo_price', productIds: [], price: 0 });
  });

  it('hay una regla en blanco para cada uno de los cuatro tipos', () => {
    for (const t of TIPOS_DE_PROMO) {
      expect(reglaEnBlanco(t.kind).kind).toBe(t.kind);
    }
  });

  it('los cuatro tipos de la pantalla son los cuatro de la union', () => {
    expect(TIPOS_DE_PROMO).toHaveLength(4);
    expect(new Set(TIPOS_DE_PROMO.map((t) => t.kind)).size).toBe(4);
  });
});

describe('los dias de la semana', () => {
  it('estan los siete, y el domingo es el cero de getDay()', () => {
    expect(DIAS_DE_LA_SEMANA).toHaveLength(7);
    expect(DIAS_DE_LA_SEMANA.find((d) => d.texto === 'Domingo')?.valor).toBe(0);
  });

  /* La semana tica empieza el lunes: un dueño que busca "martes" lo busca
     segundo, no tercero. */
  it('empiezan en lunes', () => {
    expect(DIAS_DE_LA_SEMANA[0]?.valor).toBe(1);
  });
});

/* ==========================================================================
   LAS FECHAS DE VIGENCIA.

   Las columnas existian desde F1, el evaluador las respetaba y la lista sabia
   imprimirlas — y ninguna pantalla las llenaba. Es el mismo caso de los tres
   cables sin interruptor del README 5.23.
   ========================================================================== */

describe('la vigencia por fechas', () => {
  const desde = arranqueDelDia('2026-09-10');
  const hasta = cierreDelDia('2026-09-30');

  it('las dos fechas se dicen juntas, no solo la de fin', () => {
    expect(explicarLaVigencia({ ...base, desde, hasta })).toBe('del 10/09/2026 al 30/09/2026');
  });

  it('una sola se lee sola', () => {
    expect(explicarLaVigencia({ ...base, desde })).toBe('desde el 10/09/2026');
    expect(explicarLaVigencia({ ...base, hasta })).toBe('hasta el 30/09/2026');
  });

  /**
   * EL DIA LOCAL Y NO LOS DIEZ PRIMEROS CARACTERES DEL ISO. El cierre del 30 de
   * setiembre en Bagaces cae el 1 de octubre en UTC: recortando el texto, la
   * pantalla diria "hasta el 2026-10-01" sobre una promo que se apaga el 30.
   */
  it('el cierre del 30 se lee 30, aunque el ISO diga 1 de octubre', () => {
    expect(hasta.slice(0, 10)).toBe('2026-10-01');
    expect(explicarLaVigencia({ ...base, hasta })).toBe('hasta el 30/09/2026');
  });

  it('las fechas se suman a los dias y a las horas, no los reemplazan', () => {
    expect(explicarLaVigencia({ ...base, dias: [2], horaDesde: '14:00', hasta })).toBe(
      'martes, desde las 14:00, hasta el 30/09/2026'
    );
  });

  /**
   * Al reves es una vigencia vacia, y se ve igual que la franja de una sola
   * hora: una promo encendida que no descuenta nunca y no dice por que.
   */
  it('la fecha de fin anterior a la de inicio no se guarda', () => {
    expect(loQueFalta({ ...base, desde: hasta, hasta: desde })).toMatch(/anterior/);
  });

  it('en orden si se guarda', () => {
    expect(loQueFalta({ ...base, desde, hasta })).toBeNull();
  });

  it('el mismo dia de principio a fin es una vigencia de un dia, y vale', () => {
    expect(
      loQueFalta({ ...base, desde: arranqueDelDia('2026-09-10'), hasta: cierreDelDia('2026-09-10') })
    ).toBeNull();
  });
});

/* ==========================================================================
   LO QUE LA PROMO NOMBRA Y YA NO ESTA.

   Una promo que apunta a un producto eliminado no falla: no aplica, callada. Y
   una promo se configura una vez y no se vuelve a mirar, asi que se descubre
   cuando un cliente reclama su 2x1 en el mostrador.
   ========================================================================== */

describe('lo que la promo nombra y ya no esta', () => {
  const borrado = { ...producto(BATIDO, 'Batido verde'), eliminado: true };

  it('con todo en su sitio no avisa nada', () => {
    expect(loQueNoAplica(base, PRODUCTOS, CATEGORIAS)).toBeNull();
  });

  it('avisa cuando el producto del 2x1 esta eliminado', () => {
    expect(loQueNoAplica(base, [borrado, producto(CAFE, 'Café')], CATEGORIAS)).toMatch(
      /un producto que ya no está/
    );
  });

  it('avisa cuando el producto ni siquiera esta en la lista', () => {
    expect(loQueNoAplica(base, [producto(CAFE, 'Café')], CATEGORIAS)).toMatch(
      /un producto que ya no está/
    );
  });

  it('cuenta cuantos son cuando son varios', () => {
    const combo: Promocion = {
      ...base,
      regla: { kind: 'combo_price', productIds: [BATIDO, CAFE], price: 3500 }
    };
    expect(loQueNoAplica(combo, [], CATEGORIAS)).toMatch(/2 productos/);
  });

  it('tambien mira las categorias de un porcentaje', () => {
    const porCategoria: Promocion = {
      ...base,
      regla: { kind: 'percent_off', scope: { on: 'categories', ids: [BEBIDAS] }, percent: 20 }
    };
    expect(loQueNoAplica(porCategoria, PRODUCTOS, [])).toMatch(/una categoría que ya no está/);
    expect(loQueNoAplica(porCategoria, PRODUCTOS, CATEGORIAS)).toBeNull();
  });

  /**
   * AGOTADO HOY NO CUENTA. Eso es normal y se arregla solo mañana; lo que se
   * avisa es lo que no vuelve por si mismo.
   */
  it('un producto agotado no es una promo rota', () => {
    const agotado = { ...producto(BATIDO, 'Batido verde'), disponible: false };
    expect(loQueNoAplica(base, [agotado], CATEGORIAS)).toBeNull();
  });

  it('una promo sobre toda la orden no puede apuntar a nada roto', () => {
    const sobreLaOrden: Promocion = {
      ...base,
      regla: { kind: 'percent_off', scope: { on: 'order' }, percent: 20 }
    };
    expect(loQueNoAplica(sobreLaOrden, [], [])).toBeNull();
  });
});

/* ==========================================================================
   SIEMPRE, O SOLO A VECES.

   Es lo que decide si el formulario abre con cinco campos de vigencia o con
   ninguno. Equivocarse tiene dos formas y las dos son malas: esconderle a
   alguien los martes que ya configuro, o dejar los martes puestos abajo de una
   pantalla que dice "siempre".
   ========================================================================== */

describe('tieneLimites', () => {
  it('una promo sin nada de cuando no tiene limites', () => {
    expect(tieneLimites(base)).toBe(false);
  });

  /* LOS CINCO CAMPOS, uno por uno: el bug que esto guarda es que se mire solo
     `dias` y una promo con fechas abra cerrada. */
  it('cualquiera de los cinco campos alcanza', () => {
    expect(tieneLimites({ ...base, dias: [2] })).toBe(true);
    expect(tieneLimites({ ...base, horaDesde: '14:00' })).toBe(true);
    expect(tieneLimites({ ...base, horaHasta: '17:00' })).toBe(true);
    expect(tieneLimites({ ...base, desde: '2026-09-01T06:00:00.000Z' })).toBe(true);
    expect(tieneLimites({ ...base, hasta: '2026-10-01T05:59:59.999Z' })).toBe(true);
  });
});

describe('sinLimites', () => {
  it('borra los cinco y no deja ninguno escondido', () => {
    const conTodo: Promocion = {
      ...base,
      dias: [2, 4],
      horaDesde: '14:00',
      horaHasta: '17:00',
      desde: '2026-09-01T06:00:00.000Z',
      hasta: '2026-10-01T05:59:59.999Z'
    };
    const limpia = sinLimites(conTodo);

    expect(tieneLimites(limpia)).toBe(false);
    expect(limpia.dias).toEqual([]);
    // Las claves se BORRAN, no quedan en `undefined`: una clave presente
    // sobrevive a `JSON.stringify` y termina en la fila que se guarda.
    expect('horaDesde' in limpia).toBe(false);
    expect('horaHasta' in limpia).toBe(false);
    expect('desde' in limpia).toBe(false);
    expect('hasta' in limpia).toBe(false);
  });

  it('no toca lo que la promo hace ni como se llama', () => {
    const limpia = sinLimites({ ...base, dias: [2] });
    expect(limpia.id).toBe(base.id);
    expect(limpia.nombre).toBe(base.nombre);
    expect(limpia.activa).toBe(base.activa);
    expect(limpia.apilable).toBe(base.apilable);
    expect(limpia.regla).toEqual(base.regla);
  });

  it('la promo que le entra no se modifica', () => {
    const original: Promocion = { ...base, dias: [2], horaDesde: '14:00' };
    sinLimites(original);
    expect(original.dias).toEqual([2]);
    expect(original.horaDesde).toBe('14:00');
  });

  /* Y lo que se lee despues tiene que decir lo mismo: esta funcion existe para
     que la frase de arriba del formulario no mienta. */
  it('despues de limpiarla, la promo se lee "Siempre"', () => {
    expect(explicarLaVigencia(sinLimites({ ...base, dias: [2], horaDesde: '14:00' }))).toBe(
      'Siempre'
    );
  });
});

/* ==========================================================================
   LAS COMBINACIONES CON NOMBRE.
   ========================================================================== */

describe('COMBINACIONES', () => {
  /* "3x2" tiene que ser lleve 3 pague 2, no lleve 3 regale 2. El nombre y los
     numeros se escriben en dos lugares distintos y nada los ata: esto los ata. */
  it('el nombre dice lo que los numeros hacen', () => {
    for (const c of COMBINACIONES) {
      const paga = c.buyQty - c.freeQty;
      expect(c.texto).toBe(`${String(c.buyQty)}x${String(paga)}`);
    }
  });

  /* Si alguna regalara de mas, `promocionSchema` la rechazaria al guardar y el
     boton quedaria apagado sin motivo visible. */
  it('ninguna regala mas de lo que cobra', () => {
    for (const c of COMBINACIONES) expect(c.freeQty).toBeLessThan(c.buyQty);
  });

  it('todas se pueden guardar', () => {
    for (const c of COMBINACIONES) {
      const p: Promocion = {
        ...base,
        regla: { kind: 'buy_x_get_y', productIds: [BATIDO], buyQty: c.buyQty, freeQty: c.freeQty }
      };
      expect(loQueFalta(p)).toBeNull();
    }
  });
});
