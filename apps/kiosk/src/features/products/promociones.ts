import { diaCalendarioDe, formatearColones, uuidV7 } from '@agk/core';
import type { Categoria, Producto, Promocion, PromotionRule, Scope } from '@agk/core';

/**
 * LAS PROMOS, DICHAS EN CASTELLANO.
 *
 * El motor vive en `@agk/core` y es una unión cerrada de cuatro tipos. Esto es
 * lo que hace falta para que esa unión se pueda configurar y —sobre todo— LEER.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE UNA PROMO SE ESCRIBE COMO UNA FRASE.
 *
 * La razón número 2 del README 5.16 para elegir cuatro tipos cerrados en vez de
 * un motor de reglas genérico es esta: "¿por qué esta orden tiene ¢500 menos?"
 * tiene que poder contestarse leyendo. Una fila que dice
 * `{"kind":"percent_off","scope":{"on":"categories",…}}` no contesta nada; una
 * que dice "20% en Bebidas" sí.
 *
 * Así que la frase no es adorno de la pantalla: es la mitad del argumento por
 * el que el motor es como es. Por eso vive acá, probada, y no armada en el JSX.
 * ────────────────────────────────────────────────────────────────────────────
 */

/** Los cuatro tipos, como se eligen. */
export const TIPOS_DE_PROMO: readonly {
  kind: PromotionRule['kind'];
  texto: string;
  ejemplo: string;
}[] = [
  { kind: 'buy_x_get_y', texto: 'Lleve varios, pague menos', ejemplo: '2x1 en batidos' },
  { kind: 'percent_off', texto: 'Un porcentaje', ejemplo: '20% en bebidas' },
  { kind: 'amount_off', texto: 'Un monto fijo', ejemplo: '₡500 menos' },
  { kind: 'combo_price', texto: 'Combo a precio fijo', ejemplo: 'Casado + fresco por ₡3 500' }
];

/**
 * LAS TRES COMBINACIONES QUE EXISTEN DE VERDAD.
 *
 * "Se llevan 2, se regalan 1" son dos campos numéricos para escribir algo que
 * en el mostrador tiene un nombre de toda la vida. Se elige el nombre, y los
 * números quedan puestos; el que quiera otra cosa los sigue teniendo.
 */
export const COMBINACIONES: readonly { buyQty: number; freeQty: number; texto: string }[] = [
  { buyQty: 2, freeQty: 1, texto: '2x1' },
  { buyQty: 3, freeQty: 1, texto: '3x2' },
  { buyQty: 4, freeQty: 1, texto: '4x3' }
];

/** 0 = domingo, como `getDay()`. El orden es el de la semana tica: de lunes. */
export const DIAS_DE_LA_SEMANA: readonly { valor: number; texto: string; corto: string }[] = [
  { valor: 1, texto: 'Lunes', corto: 'lun' },
  { valor: 2, texto: 'Martes', corto: 'mar' },
  { valor: 3, texto: 'Miércoles', corto: 'mié' },
  { valor: 4, texto: 'Jueves', corto: 'jue' },
  { valor: 5, texto: 'Viernes', corto: 'vie' },
  { valor: 6, texto: 'Sábado', corto: 'sáb' },
  { valor: 0, texto: 'Domingo', corto: 'dom' }
];

/**
 * UNA PROMO NUEVA, APAGADA.
 *
 * Nace inactiva a propósito: entre "el dueño configuró una promo y no se
 * aplicó" y "el dueño abrió el formulario y el negocio empezó a regalar
 * producto", el primero se nota al probarla y el segundo se descubre en el
 * arqueo de la noche.
 */
export function promocionNueva(): Promocion {
  return {
    id: uuidV7(),
    nombre: '',
    activa: false,
    dias: [],
    apilable: true,
    regla: { kind: 'percent_off', scope: { on: 'order' }, percent: 10 }
  };
}

/**
 * Una regla en blanco de cada tipo.
 *
 * Cambiar de tipo REEMPLAZA la regla entera y no conserva nada: los campos de
 * un 2x1 y los de un combo no significan lo mismo, y arrastrar un `productIds`
 * de uno a otro produce una promo que parece configurada y no lo está.
 */
export function reglaEnBlanco(kind: PromotionRule['kind']): PromotionRule {
  switch (kind) {
    case 'buy_x_get_y':
      return { kind, productIds: [], buyQty: 2, freeQty: 1 };
    case 'percent_off':
      return { kind, scope: { on: 'order' }, percent: 10 };
    case 'amount_off':
      return { kind, scope: { on: 'order' }, amount: 500 };
    case 'combo_price':
      return { kind, productIds: [], price: 0 };
  }
}

/* ==========================================================================
   SIEMPRE, O SOLO A VECES.
   ========================================================================== */

/**
 * SI LA PROMO TIENE ALGUN LIMITE DE CUANDO.
 *
 * Es lo que decide si el formulario muestra los cinco campos de vigencia o los
 * guarda. La mayoría de las promos son "siempre" —mientras estén encendidas— y
 * mostrarles días, dos horas y dos fechas a quien solo quiere un 20% es la
 * mitad de lo que hace confusa esta pantalla.
 *
 * Mira los cinco campos y no uno: una promo con fechas pero sin días también
 * tiene límites, y abrirle la sección cerrada sería esconderle lo que ya
 * configuró.
 */
export function tieneLimites(p: Promocion): boolean {
  return (
    p.dias.length > 0 ||
    p.horaDesde !== undefined ||
    p.horaHasta !== undefined ||
    p.desde !== undefined ||
    p.hasta !== undefined
  );
}

/**
 * La misma promo sin ningún límite de cuándo.
 *
 * Volver a "Siempre" BORRA lo que había, y por eso es una función y no un
 * booleano en la pantalla: una promo que dice "siempre" y por dentro guarda
 * "solo los martes" aplicaría los martes. El estado de la pantalla y el dato
 * tienen que decir lo mismo.
 */
export function sinLimites(p: Promocion): Promocion {
  const copia: Promocion = { ...p, dias: [] };
  delete copia.horaDesde;
  delete copia.horaHasta;
  delete copia.desde;
  delete copia.hasta;
  return copia;
}

/* ==========================================================================
   COMO SE LEE.
   ========================================================================== */

/** Los nombres de una lista de ids, como se dicen: "Café, Casado y Fresco". */
export function enumerar(nombres: readonly string[]): string {
  if (nombres.length === 0) return '—';
  if (nombres.length === 1) return nombres[0] as string;
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1] as string}`;
}

export interface ComoSeLlaman {
  producto: (id: string) => string;
  categoria: (id: string) => string;
}

const alcance = (scope: Scope, como: ComoSeLlaman): string => {
  if (scope.on === 'order') return 'toda la orden';
  const nombres = scope.ids.map(scope.on === 'products' ? como.producto : como.categoria);
  return enumerar(nombres);
};

/** Qué hace la promo, en una frase. */
export function explicarLaRegla(regla: PromotionRule, como: ComoSeLlaman): string {
  switch (regla.kind) {
    case 'buy_x_get_y': {
      const que = enumerar(regla.productIds.map(como.producto));
      const paga = regla.buyQty - regla.freeQty;
      return `Lleve ${String(regla.buyQty)}, pague ${String(paga)} en ${que}`;
    }
    case 'percent_off':
      return `${String(regla.percent)}% en ${alcance(regla.scope, como)}`;
    case 'amount_off':
      return `${formatearColones(regla.amount)} menos en ${alcance(regla.scope, como)}`;
    case 'combo_price':
      return `${enumerar(regla.productIds.map(como.producto))} por ${formatearColones(regla.price)}`;
  }
}

/**
 * CUANDO APLICA, en una frase.
 *
 * "Siempre" cuando no hay ninguna restricción, y no una lista de campos vacíos:
 * lo que el dueño quiere saber de un vistazo es si esta promo está corriendo
 * ahora o espera a un día concreto.
 */
export function explicarLaVigencia(p: Promocion): string {
  const partes: string[] = [];

  if (p.dias.length > 0 && p.dias.length < 7) {
    const enOrden = DIAS_DE_LA_SEMANA.filter((d) => p.dias.includes(d.valor));
    partes.push(enumerar(enOrden.map((d) => d.texto.toLocaleLowerCase('es'))));
  }
  if (p.horaDesde !== undefined && p.horaHasta !== undefined) {
    partes.push(`de ${p.horaDesde} a ${p.horaHasta}`);
  } else if (p.horaDesde !== undefined) {
    partes.push(`desde las ${p.horaDesde}`);
  } else if (p.horaHasta !== undefined) {
    partes.push(`hasta las ${p.horaHasta}`);
  }
  /*
   * LAS DOS FECHAS SE DICEN JUNTAS. Antes, con las dos puestas, solo se
   * imprimia la de fin: una promo "del 10 al 30" se leia "hasta el 30", que es
   * la mitad que no hace falta preguntar. La que se calla es la que confunde.
   */
  if (p.desde !== undefined && p.hasta !== undefined) {
    partes.push(`del ${comoSeLeeElDia(p.desde)} al ${comoSeLeeElDia(p.hasta)}`);
  } else if (p.desde !== undefined) partes.push(`desde el ${comoSeLeeElDia(p.desde)}`);
  else if (p.hasta !== undefined) partes.push(`hasta el ${comoSeLeeElDia(p.hasta)}`);

  return partes.length === 0 ? 'Siempre' : partes.join(', ');
}

/**
 * Un instante, como se lee una fecha en Costa Rica: 30/09/2026.
 *
 * Con el dia LOCAL y no con los diez primeros caracteres del ISO: el cierre del
 * 30 de setiembre en Bagaces cae el 1 de octubre en UTC, y recortar el texto
 * diria "hasta el 2026-10-01" sobre una promo que se apaga el 30. Es el mismo
 * error de seis horas que `arranqueDelDia` existe para no cometer.
 */
const comoSeLeeElDia = (iso: string): string => {
  const dia = diaCalendarioDe(iso);
  if (dia === '') return iso;
  const [anio, mes, numero] = dia.split('-');
  return `${numero ?? ''}/${mes ?? ''}/${anio ?? ''}`;
};

/* ==========================================================================
   Y LO QUE LA PANTALLA TIENE QUE FRENAR ANTES DE GUARDAR.
   ========================================================================== */

/**
 * Lo que le falta a una promo para poder guardarse, dicho con las palabras del
 * formulario y no con las del schema.
 *
 * `promocionSchema` ya la rechaza —es la frontera de verdad— pero su mensaje
 * habla de `regla.productIds`. Acá se dice qué campo tocar. Es la misma
 * división que ya tienen los editores de producto y de categoría.
 */
export function loQueFalta(p: Promocion): string | null {
  if (p.nombre.trim() === '') return 'Ponele un nombre: es lo que va a leer quien cobra.';

  const r = p.regla;
  if (r.kind === 'buy_x_get_y') {
    if (r.productIds.length === 0) return 'Elegí sobre qué productos aplica.';
    if (r.freeQty >= r.buyQty) return 'Se tienen que pagar más unidades de las que se regalan.';
  }
  if (r.kind === 'combo_price' && r.productIds.length < 2) {
    return 'Un combo necesita al menos dos productos.';
  }
  if (r.kind === 'percent_off' && r.scope.on !== 'order' && r.scope.ids.length === 0) {
    return r.scope.on === 'products' ? 'Elegí los productos.' : 'Elegí las categorías.';
  }
  if (r.kind === 'amount_off' && r.scope.on !== 'order' && r.scope.ids.length === 0) {
    return r.scope.on === 'products' ? 'Elegí los productos.' : 'Elegí las categorías.';
  }
  if (r.kind === 'amount_off' && r.amount <= 0) return 'Escribí cuánto se descuenta.';
  if (r.kind === 'percent_off' && (r.percent <= 0 || r.percent > 100)) {
    return 'El porcentaje va de 1 a 100.';
  }
  /*
   * UNA FRANJA A MEDIAS SI VALE, y por eso no se frena: "desde las 14:00" sin
   * hasta significa "de las dos en adelante", que es una promo de tarde. Lo que
   * no existe es una franja con las dos horas iguales — eso es un instante, no
   * una franja, y no aplicaria nunca.
   */
  if (p.horaDesde !== undefined && p.horaDesde === p.horaHasta) {
    return 'La franja empieza y termina a la misma hora: no aplicaría nunca.';
  }
  /*
   * Y lo mismo con las fechas al reves. Los dos son el mismo error —una
   * vigencia vacia— y los dos se ven igual desde afuera: una promo encendida
   * que no descuenta nunca, sin ningun mensaje en ninguna parte.
   */
  if (p.desde !== undefined && p.hasta !== undefined && p.hasta < p.desde) {
    return 'La fecha de fin es anterior a la de inicio: no aplicaría nunca.';
  }
  return null;
}

/**
 * LO QUE LA PROMO NOMBRA Y YA NO ESTA.
 *
 * Una promo que apunta a un producto eliminado no falla: no aplica, callada.
 * Y es el peor sitio para eso —README 5.16, razon 2— porque una promo se
 * configura una vez y despues nadie la vuelve a mirar; se descubre cuando un
 * cliente reclama su 2x1 y el mostrador no se lo hace.
 *
 * "Agotado hoy" NO cuenta: eso es normal y se arregla solo mañana. Lo que se
 * avisa es lo que no vuelve por si mismo — eliminado, o un id que ya no existe
 * en la lista.
 */
export function loQueNoAplica(
  p: Promocion,
  productos: readonly Producto[],
  categorias: readonly Categoria[]
): string | null {
  const r = p.regla;
  const apunta: { a: 'productos' | 'categorias'; ids: readonly string[] } | null =
    r.kind === 'buy_x_get_y' || r.kind === 'combo_price'
      ? { a: 'productos', ids: r.productIds }
      : r.scope.on === 'order'
        ? null
        : { a: r.scope.on === 'products' ? 'productos' : 'categorias', ids: r.scope.ids };

  if (apunta === null) return null;

  const rotos = apunta.ids.filter((id) =>
    apunta.a === 'productos'
      ? !productos.some((x) => x.id === id && !x.eliminado)
      : !categorias.some((x) => x.id === id && !x.eliminada)
  );
  if (rotos.length === 0) return null;

  const cuantos = rotos.length;
  if (apunta.a === 'productos') {
    return cuantos === 1
      ? 'Nombra un producto que ya no está: por él no va a descontar nada.'
      : `Nombra ${String(cuantos)} productos que ya no están: por ellos no va a descontar nada.`;
  }
  return cuantos === 1
    ? 'Nombra una categoría que ya no está: por ella no va a descontar nada.'
    : `Nombra ${String(cuantos)} categorías que ya no están: por ellas no va a descontar nada.`;
}

/** Cómo se llaman los productos y las categorías, para las frases de arriba. */
export function comoSeLlaman(
  productos: readonly Producto[],
  categorias: readonly Categoria[]
): ComoSeLlaman {
  return {
    producto: (id) => productos.find((p) => p.id === id)?.nombre ?? 'un producto que ya no está',
    categoria: (id) => categorias.find((c) => c.id === id)?.nombre ?? 'una categoría que ya no está'
  };
}
