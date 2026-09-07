/**
 * EL CARRITO.
 *
 * Toda la logica de tomar una orden, sin React y sin base de datos: entra un
 * carrito y sale otro. Es la capa 3 de TESTING —"todo `.ts` de feature que no
 * sea React"— y la razon es la de siempre: un error aca no se ve como un error,
 * se ve como un cobro equivocado.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * CUANDO DOS PRODUCTOS IGUALES SON UNA LINEA Y CUANDO SON DOS.
 *
 * Es la decision que mas se equivoca y la que mas molesta en el mostrador. Dos
 * cafes identicos tienen que juntarse en "2 x Café", porque tocar el mismo
 * boton dos veces significa "dos". Pero un café con leche y un café sin azucar
 * son DOS lineas aunque sean el mismo producto: se preparan distinto, y en la
 * cocina una linea es una cosa que alguien hace.
 *
 * La regla: se juntan si coinciden el producto, las variantes elegidas y la
 * nota. Cualquier diferencia abre una linea nueva.
 * ────────────────────────────────────────────────────────────────────────────
 */
import {
  applyPromotions,
  maxDiscountFor,
  orderTotals,
  percentDiscountAmount,
  recortarHasta,
  unitPriceWithVariants,
  uuidV7
} from '@agk/core';
import type {
  Colones,
  DiscountKind,
  DiscountReason,
  OrderType,
  Promotion,
  PromotionCartLine,
  TotalesDeOrden
} from '@agk/core';

/** Una variante elegida, con el nombre y el delta congelados al vender. */
export interface VarianteElegida {
  groupId: string;
  variantId: string;
  /** Como se llamaba AL VENDER: el catalogo puede renombrarla despues. */
  name: string;
  priceDelta: Colones;
}

export interface LineaDelCarrito {
  /** UUID v7 desde que la linea nace: es su id definitivo (README 5.17). */
  id: string;
  productoId: string;
  /** El nombre tal como se vendio. Igual que el precio: se congela aca. */
  nombre: string;
  precioUnitario: Colones;
  variantes: VarianteElegida[];
  cantidad: number;
  notas?: string;
}

export interface DescuentoDelCarrito {
  id: string;
  /** Sin esto, el descuento es de la orden entera. */
  lineaId?: string;
  kind: DiscountKind;
  /** Lo que escribio el cajero: 500, o 10 si es porcentaje. */
  value: number;
  reason: DiscountReason;
  /** El dato de verdad, ya en colones enteros (README 5.15). */
  amount: Colones;
  /** Puesto por el motor de promociones (F5), no a mano. */
  promotionId?: string;
}

/*
 * NO HAY `appliedBy` EN EL CARRITO, y es a proposito.
 *
 * La fila de `order_discounts` SI lo lleva —es todo el control que tiene el
 * negocio (README 5.8)— pero lo escribe el proceso principal con el empleado de
 * la SESION. Si el carrito lo cargara, seria un dato que la pantalla elige, y
 * un rastro que la pantalla elige se puede escribir a nombre de otra persona.
 *
 * Tenerlo aca ademas de alla seria peor que redundante: haria creer que el
 * valor de la pantalla es el que se guarda.
 */

export interface Carrito {
  lineas: LineaDelCarrito[];
  descuentos: DescuentoDelCarrito[];
  tipo: OrderType;
  cliente?: string;
  /**
   * LA NOTA DE TODA LA ORDEN. Aparte de `LineaDelCarrito.notas`, que es de una
   * linea sola.
   *
   * Son dos cosas distintas y confundirlas se paga en la cocina: "sin azucar"
   * es del cafe y va debajo del cafe; "sin cebolla en nada" es del pedido
   * entero, y metida en la nota de una linea se lee como si fuera solo de ese
   * plato. Antes no habia donde escribir la segunda, asi que terminaba en la
   * primera.
   */
  nota?: string;
}

export const carritoVacio = (tipo: OrderType = 'dine_in'): Carrito => ({
  lineas: [],
  descuentos: [],
  tipo
});

/* ==========================================================================
   COMO SE LLEVA LA ORDEN, Y A NOMBRE DE QUIEN.
   ========================================================================== */

/**
 * PARA COMER AQUI O PARA LLEVAR.
 *
 * Ya viajaba entero —`order_type` esta en la tabla, en la fila del tablero y en
 * el papel, donde `armarTicket` lo escribe como "Para comer aquí" o "Para
 * llevar"— pero el mostrador mandaba SIEMPRE `dine_in`. O sea: todos los
 * tickets de comida para llevar decian que era para comer ahi.
 *
 * `delivery` existe en el schema y NO esta en la pantalla a proposito: no es
 * algo que alguien elige en el mostrador, es un canal — cuando exista, la orden
 * va a entrar por otro lado con ese tipo puesto.
 */
export function ponerTipo(carrito: Carrito, tipo: OrderType): Carrito {
  return { ...carrito, tipo };
}

/** Los dos que se eligen en el mostrador, con el nombre que se lee. */
export const TIPOS_DEL_MOSTRADOR: readonly { valor: OrderType; texto: string }[] = [
  { valor: 'dine_in', texto: 'Para comer aquí' },
  { valor: 'pickup', texto: 'Para llevar' }
];

/* ==========================================================================
   EL NOMBRE DEL CLIENTE.
   ========================================================================== */

/**
 * A NOMBRE DE QUIEN VA LA ORDEN. Opcional, y por una razon concreta.
 *
 * El numero de orden —`K1-042`— alcanza para llamarla, pero en un mostrador
 * donde hay tres personas esperando lo que funciona es el nombre: se grita
 * "Marcela" y la orden llega a quien la pidio. Va al ticket (`aTexto` imprime
 * "Cliente: ...") y a la fila del tablero, que es donde se busca cuando alguien
 * pregunta por lo suyo.
 *
 * Se guarda TAL COMO SE ESCRIBE y se limpia recien al armar la orden: recortar
 * en cada tecla haria imposible escribir un apellido, porque el espacio del
 * medio desapareceria antes de la siguiente letra.
 */
export function ponerCliente(carrito: Carrito, nombre: string): Carrito {
  /* SE QUITA `cliente` Y SE DEJA TODO LO DEMAS.
     Antes esto listaba a mano los tres campos que sobrevivian, y el dia que el
     carrito creciera —crecio: ahora lleva `nota`— borrar el nombre habria
     borrado tambien lo nuevo, en silencio y solo en ese camino. Con el resto
     recogido, un campo nuevo se conserva sin que nadie tenga que acordarse. */
  if (nombre !== '') return { ...carrito, cliente: nombre };
  const sinNombre = { ...carrito };
  delete sinNombre.cliente;
  return sinNombre;
}

/** El nombre ya limpio, o `undefined` si no dieron ninguno. */
export function clienteDeLaOrden(carrito: Carrito): string | undefined {
  const limpio = (carrito.cliente ?? '').trim();
  return limpio === '' ? undefined : limpio;
}

/**
 * SI EL CAMPO DEL NOMBRE TIENE QUE ESTAR ABIERTO.
 *
 * Vivia escrita adentro del JSX y ahi se rompio sin que nadie lo viera, asi
 * que salio a donde se pueda romper con un `expect`. Son dos partes:
 *
 *   - sin lineas no hay orden que nombrar, asi que no se dibuja;
 *   - `cerrado` es que quien cobra YA LO CERRO —Enter, Escape o salirse—.
 *
 * EL PARAMETRO DICE "LO CERRE" Y NO "LO ESTOY ESCRIBIENDO", que es la vuelta
 * que arregla el bug de raiz. Con la lectura vieja habia que ENCENDER algo en
 * cada tecla para que el campo no se cerrara solo al aparecer el nombre —y esa
 * linea se borra sin que ningun test se entere—. Asi, escribir no toca este
 * parametro: la primera letra llega con el mismo `cerrado` que la ultima.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * Y NO MIRA EL NOMBRE. ESA ERA LA SEGUNDA PUERTA DEL MISMO BUG.
 *
 * Habia una tercera condicion: "aunque lo haya cerrado, mientras no haya
 * nombre se queda abierto". Estaba para que el campo nunca fuera inalcanzable
 * —el lapiz de la cabecera solo aparece si YA hay un nombre, asi que cerrarlo
 * en blanco lo dejaba sin puerta de vuelta— y arrastraba el bug entero de
 * regreso: era una condicion que una TECLA mueve.
 *
 * El camino real, el que aparecio probando: nombre puesto, lapiz, borrarlo
 * entero, salir del campo. Ahi `cerrado` es verdadero y el campo sigue abierto
 * por la excepcion. La primera letra pone un nombre, la excepcion deja de
 * aplicar, y el campo se desmonta encima de quien esta tecleando. "Marcela"
 * otra vez en "M".
 *
 * Lo que hay que arreglar no es esta funcion: es que la puerta de vuelta
 * dependiera de que hubiera un nombre. La cabecera ahora ofrece "Ponerle
 * nombre" cuando no lo hay, asi que cerrar en blanco es una salida legitima y
 * esta funcion puede ser lo que dice su nombre — abierto hasta que alguien lo
 * cierre, y nada mas.
 * ────────────────────────────────────────────────────────────────────────────
 */
export function seEscribeElNombre(carrito: Carrito, cerrado: boolean): boolean {
  if (carrito.lineas.length === 0) return false;
  return !cerrado;
}

/* ==========================================================================
   LAS LINEAS.
   ========================================================================== */

/** Las variantes de una linea, en un texto comparable sin importar el orden. */
const firmaDeVariantes = (variantes: readonly VarianteElegida[]): string =>
  [...variantes]
    .map((v) => v.variantId)
    .sort()
    .join('|');

/**
 * Si dos lineas son "la misma cosa" y por lo tanto se suman.
 *
 * Las notas se comparan ya recortadas: "sin sal" y "sin sal " son la misma
 * indicacion para quien cocina, y dejarlas separadas parte una linea en dos por
 * un espacio que nadie ve.
 */
export function esLaMismaLinea(
  a: Pick<LineaDelCarrito, 'productoId' | 'variantes' | 'notas'>,
  b: Pick<LineaDelCarrito, 'productoId' | 'variantes' | 'notas'>
): boolean {
  return (
    a.productoId === b.productoId &&
    firmaDeVariantes(a.variantes) === firmaDeVariantes(b.variantes) &&
    (a.notas ?? '').trim() === (b.notas ?? '').trim()
  );
}

export interface LoQueSeAgrega {
  productoId: string;
  nombre: string;
  precioUnitario: Colones;
  variantes?: readonly VarianteElegida[];
  notas?: string;
  cantidad?: number;
}

/**
 * Agrega al carrito. Si ya hay una linea igual, le sube la cantidad.
 *
 * `nuevoId` se inyecta en los tests para poder afirmar sobre ids concretos; en
 * la app es `uuidV7`.
 */
export function agregar(
  carrito: Carrito,
  que: LoQueSeAgrega,
  nuevoId: () => string = uuidV7
): Carrito {
  const cantidad = que.cantidad ?? 1;
  if (cantidad <= 0) return carrito;

  const nueva = {
    productoId: que.productoId,
    variantes: [...(que.variantes ?? [])],
    ...(que.notas === undefined ? {} : { notas: que.notas })
  };

  const yaEsta = carrito.lineas.find((l) => esLaMismaLinea(l, nueva));
  if (yaEsta !== undefined) {
    return cambiarCantidad(carrito, yaEsta.id, yaEsta.cantidad + cantidad);
  }

  return {
    ...carrito,
    lineas: [
      ...carrito.lineas,
      {
        id: nuevoId(),
        productoId: que.productoId,
        nombre: que.nombre,
        precioUnitario: que.precioUnitario,
        variantes: [...(que.variantes ?? [])],
        cantidad,
        ...(que.notas === undefined ? {} : { notas: que.notas })
      }
    ]
  };
}

/**
 * Cambia la cantidad de una linea. Cero o menos la saca.
 *
 * Bajar a cero SACA la linea en vez de dejarla en cero: una linea de cero
 * unidades no significa nada, y si llegara a la orden el RPC la rechazaria
 * —`qty` es `positive()`— con la venta ya cobrada.
 */
export function cambiarCantidad(carrito: Carrito, lineaId: string, cantidad: number): Carrito {
  if (cantidad <= 0) return quitar(carrito, lineaId);
  return {
    ...carrito,
    lineas: carrito.lineas.map((l) =>
      l.id === lineaId ? { ...l, cantidad: Math.floor(cantidad) } : l
    )
  };
}

/**
 * LA NOTA DE UNA LINEA: "sin cebolla", "bien cocido", "para llevar".
 *
 * Es una instruccion para quien cocina, y ya viajaba entera —el schema la
 * acepta, el RPC la guarda y `aTexto` la imprime debajo de su linea en el
 * ticket— pero no habia por donde escribirla. Un cable conectado de punta a
 * punta sin interruptor: la cocina no se enteraba de nada.
 *
 * Se guarda TAL COMO SE ESCRIBE y se limpia al armar la orden, igual que el
 * nombre del cliente y por la misma razon.
 *
 * NO REUNE LINEAS. `agregar` junta dos lineas iguales porque tocar el mismo
 * boton dos veces significa "dos"; dejar una nota igual a la de otra linea no
 * significa eso, y juntarlas moveria la linea que se esta escribiendo debajo
 * del cursor.
 */
export function cambiarNota(carrito: Carrito, lineaId: string, nota: string): Carrito {
  return {
    ...carrito,
    lineas: carrito.lineas.map((l) => {
      if (l.id !== lineaId) return l;
      const base: LineaDelCarrito = {
        id: l.id,
        productoId: l.productoId,
        nombre: l.nombre,
        precioUnitario: l.precioUnitario,
        variantes: l.variantes,
        cantidad: l.cantidad
      };
      return nota === '' ? base : { ...base, notas: nota };
    })
  };
}

/** La nota ya recortada, o `undefined` si quedo en blanco. */
export function notaDeLaLinea(linea: LineaDelCarrito): string | undefined {
  const limpia = (linea.notas ?? '').trim();
  return limpia === '' ? undefined : limpia;
}

/**
 * LA NOTA DE TODA LA ORDEN.
 *
 * Misma forma que `ponerCliente` y por las mismas razones: se guarda tal como
 * se escribe —recortar en cada tecla haria imposible escribir dos palabras,
 * porque el espacio del medio desapareceria antes de la siguiente letra— y se
 * limpia recien al armar la orden. Vacia BORRA el campo en vez de guardar una
 * cadena vacia, para que "sin nota" tenga una sola representacion.
 */
export function ponerNotaDeLaOrden(carrito: Carrito, nota: string): Carrito {
  /* Se COPIA y se quita el campo, en vez de listar a mano los que sobreviven:
     asi un campo nuevo del carrito se conserva sin que nadie tenga que
     acordarse de agregarlo aca. Ver `ponerCliente`, que lo aprendio por las
     malas. */
  if (nota !== '') return { ...carrito, nota };
  const sinNota = { ...carrito };
  delete sinNota.nota;
  return sinNota;
}

/** La nota de la orden ya recortada, o `undefined` si quedo en blanco. */
export function notaDeLaOrden(carrito: Carrito): string | undefined {
  const limpia = (carrito.nota ?? '').trim();
  return limpia === '' ? undefined : limpia;
}

/**
 * Saca una linea, Y LOS DESCUENTOS QUE ERAN SUYOS.
 *
 * Sin esa segunda parte queda un descuento apuntando a una linea que ya no
 * existe: el subtotal baja y el descuento se queda, y el total puede terminar
 * en negativo. Es el tipo de error que se ve recien al cobrar.
 */
export function quitar(carrito: Carrito, lineaId: string): Carrito {
  /* SE COPIA EL CARRITO Y SE FILTRAN DOS LISTAS. Antes esto listaba a mano los
     campos que sobrevivian —lineas, descuentos, tipo y cliente— y por eso
     sacar un producto BORRABA la nota de la orden en cuanto el carrito gano
     ese campo: un dato que desaparece por tocar algo que no tiene nada que
     ver, en silencio y solo en este camino. Lo cazo un test.

     Copiar y cambiar lo que cambia es lo unico que sobrevive a que el carrito
     crezca. Es la misma correccion que `ponerCliente`. */
  return {
    ...carrito,
    lineas: carrito.lineas.filter((l) => l.id !== lineaId),
    descuentos: carrito.descuentos.filter((d) => d.lineaId !== lineaId)
  };
}

/**
 * EMPEZAR DE NUEVO: se van las lineas, los descuentos y el nombre.
 *
 * Sacar una por una lo que ya no va cuesta un toque por linea mas uno de
 * confirmar cada uno, y el caso real no es "me sobra una": es la orden del
 * cliente anterior que quedo a medias, o la que se armo entera equivocada.
 *
 * LO QUE SE QUEDA ES EL TIPO. Para comer aqui o para llevar es de la persona
 * que esta enfrente y no de lo que pidio: quien vacia la orden porque se
 * equivoco de producto sigue teniendo al mismo cliente delante, y volver a
 * elegir "para llevar" seria hacerle pagar dos veces por un error que no fue
 * suyo. El nombre SI se va, porque el nombre es de la orden.
 */
export function vaciarLaOrden(carrito: Carrito): Carrito {
  return carritoVacio(carrito.tipo);
}

/* ==========================================================================
   LOS TOTALES.
   ========================================================================== */

/** Una linea en la forma que entiende `@agk/core/money`. */
const comoCobrable = (l: LineaDelCarrito) => ({
  unitPrice: l.precioUnitario,
  variantDeltas: l.variantes.map((v) => v.priceDelta),
  qty: l.cantidad
});

/** Lo que vale UNA unidad de la linea, con sus variantes puestas. */
export const precioDeUnaUnidad = (l: LineaDelCarrito): Colones =>
  unitPriceWithVariants(comoCobrable(l));

/** `qty x (precio + variantes)`. La misma cuenta que valida el RPC. */
export const totalDeLaLinea = (l: LineaDelCarrito): Colones =>
  precioDeUnaUnidad(l) * l.cantidad;

export function totales(carrito: Carrito): TotalesDeOrden {
  return orderTotals(
    carrito.lineas.map(comoCobrable),
    carrito.descuentos.map((d) => d.amount)
  );
}

/* ==========================================================================
   LOS DESCUENTOS.
   ========================================================================== */

export interface DescuentoAAplicar {
  /** Sin linea, el descuento es de la orden entera. */
  lineaId?: string;
  kind: DiscountKind;
  value: number;
  reason: DiscountReason;
  promotionId?: string;
}

/**
 * La base sobre la que se calcula un porcentaje.
 *
 * Un 10% de una linea es 10% de ESA linea, no del subtotal. Confundirlos es
 * regalar plata en una orden grande y no se nota en la prueba, porque con una
 * sola linea los dos numeros coinciden.
 */
export function baseDelDescuento(carrito: Carrito, lineaId?: string): Colones {
  if (lineaId === undefined) return totales({ ...carrito, descuentos: [] }).subtotal;
  const linea = carrito.lineas.find((l) => l.id === lineaId);
  return linea === undefined ? 0 : totalDeLaLinea(linea);
}

/** Lo que se descontaria, ya redondeado. El porcentaje no se guarda para recalcular. */
export function montoDelDescuento(carrito: Carrito, que: DescuentoAAplicar): Colones {
  if (que.kind === 'amount') return Math.max(0, Math.round(que.value));
  return percentDiscountAmount(baseDelDescuento(carrito, que.lineaId), que.value);
}

export type ResultadoDeDescuento =
  | { ok: true; carrito: Carrito }
  | { ok: false; motivo: string };

/**
 * Aplica un descuento, o dice por que no.
 *
 * NO SE RECORTA EL EXCESO. `orderTotals` lanza si los descuentos superan el
 * subtotal, y recortarlo aca dejaria `discount_total` distinto de la suma de las
 * filas de OrderDiscount — que es el invariante n.o 2 de la lista corta. Mejor
 * que no se pueda aplicar a que se guarde una suma que miente.
 */
export function aplicarDescuento(
  carrito: Carrito,
  que: DescuentoAAplicar,
  nuevoId: () => string = uuidV7
): ResultadoDeDescuento {
  if (carrito.lineas.length === 0) {
    return { ok: false, motivo: 'No hay nada en la orden para descontar.' };
  }
  if (que.lineaId !== undefined && !carrito.lineas.some((l) => l.id === que.lineaId)) {
    return { ok: false, motivo: 'Esa línea ya no está en la orden.' };
  }
  if (que.kind === 'percent' && !(que.value > 0 && que.value <= 100)) {
    return { ok: false, motivo: 'Un porcentaje va de 1 a 100.' };
  }

  const amount = montoDelDescuento(carrito, que);
  if (amount <= 0) return { ok: false, motivo: 'Ese descuento no descuenta nada.' };

  const { subtotal } = totales({ ...carrito, descuentos: [] });
  const yaAplicado = carrito.descuentos.reduce((s, d) => s + d.amount, 0);
  if (amount > maxDiscountFor(subtotal, yaAplicado)) {
    return { ok: false, motivo: 'Ese descuento deja la orden por debajo de cero.' };
  }

  return {
    ok: true,
    carrito: {
      ...carrito,
      descuentos: [
        ...carrito.descuentos,
        {
          id: nuevoId(),
          ...(que.lineaId === undefined ? {} : { lineaId: que.lineaId }),
          kind: que.kind,
          value: que.value,
          reason: que.reason,
          amount,
          ...(que.promotionId === undefined ? {} : { promotionId: que.promotionId })
        }
      ]
    }
  };
}

/**
 * EL 2x1, CALCULADO.
 *
 * Es la promocion que el negocio usa de verdad y era la que peor quedaba: la
 * pantalla ofrecia un motivo llamado "2x1" pero el monto lo tenia que sacar la
 * persona a mano —el precio de la unidad, por cuantos pares hay en la linea— y
 * escribirlo. Una cuenta mental arriba de un mostrador con gente esperando es
 * una cuenta que sale mal.
 *
 * Dos por uno significa que de cada DOS unidades se cobra una, asi que el
 * descuento son `piso(cantidad / 2)` unidades regaladas. Tres cafes con 2x1
 * pagan dos: se regala una sola, no una y media.
 *
 * Lo que se regala es `precioDeUnaUnidad` —el precio CON las variantes puestas
 * (README 5.16)— y no el precio de lista: si el cliente pidio dos grandes, lo
 * que no se cobra es un grande.
 *
 * Devuelve `null` cuando no hay par que regalar, para que la pantalla pueda
 * apagar el boton en vez de dejar aplicar un descuento de cero.
 */
export function descuentoDe2x1(carrito: Carrito, lineaId: string): DescuentoAAplicar | null {
  const linea = carrito.lineas.find((l) => l.id === lineaId);
  if (linea === undefined || linea.cantidad < 2) return null;

  return {
    lineaId,
    kind: 'amount',
    value: Math.floor(linea.cantidad / 2) * precioDeUnaUnidad(linea),
    reason: '2x1'
  };
}

/** Las lineas que tienen al menos un par: las unicas donde el 2x1 significa algo. */
export const lineasCon2x1 = (carrito: Carrito): LineaDelCarrito[] =>
  carrito.lineas.filter((l) => l.cantidad >= 2);

export function quitarDescuento(carrito: Carrito, descuentoId: string): Carrito {
  return { ...carrito, descuentos: carrito.descuentos.filter((d) => d.id !== descuentoId) };
}

/* ==========================================================================
   LAS PROMOCIONES AUTOMATICAS.
   ========================================================================== */

/**
 * EL CARRITO CON SUS PROMOS PUESTAS.
 *
 * El motor vive en `@agk/core/promotions/apply.ts` y no sabe nada del carrito:
 * recibe lineas, promos y un instante, y devuelve descuentos resueltos. Esto es
 * la traduccion entre los dos, y las cuatro decisiones que lleva:
 *
 * ────────────────────────────────────────────────────────────────────────────
 * 1. SE VUELVE A EVALUAR DESDE CERO, SIEMPRE.
 *
 * Los descuentos automaticos que ya estaban se TIRAN antes de evaluar. Sumar
 * sobre lo anterior es como un 2x1 termina aplicado dos veces cuando alguien
 * agrega y saca una unidad: el motor es una funcion del carrito, no un
 * historial de lo que fue pasando.
 *
 * 2. LOS DE MANO NO SE TOCAN. Manual y automatico conviven (README 5.16): el
 * motor propone y el cajero puede sumar un descuento encima. Lo que el motor
 * borra es lo suyo, reconocible por tener `promotionId`.
 *
 * 3. EL ID SE CONSERVA cuando la promo sigue aplicando a la misma linea. Ese id
 * es la clave de idempotencia de la fila de `order_discounts` (README 5.17), y
 * regenerarlo en cada toque significaria que un reintento de la cola escribe un
 * descuento nuevo en vez de reconocer el que ya subio.
 *
 * 4. LO QUE LAS PROMOS PUEDEN OCUPAR ES LO QUE SOBRA. El motor recorta al
 * subtotal, pero no ve los descuentos manuales; sin este segundo recorte, un
 * carrito con una cortesia del 100% mas un 2x1 le pediria a `orderTotals` un
 * descuento mayor que el subtotal, y `orderTotals` corta con una excepcion — la
 * pantalla de cobro se caeria con la orden ya armada.
 * ────────────────────────────────────────────────────────────────────────────
 */
export function conLasPromos(
  carrito: Carrito,
  promociones: readonly Promotion[],
  categoriaDe: (productoId: string) => string,
  ahora: Date,
  nuevoId: () => string = uuidV7
): Carrito {
  const aMano = carrito.descuentos.filter((d) => d.promotionId === undefined);
  if (promociones.length === 0) {
    return aMano.length === carrito.descuentos.length ? carrito : { ...carrito, descuentos: aMano };
  }

  const lineas: PromotionCartLine[] = carrito.lineas.map((l) => ({
    id: l.id,
    productId: l.productoId,
    categoryId: categoriaDe(l.productoId),
    qty: l.cantidad,
    unitPriceWithVariants: precioDeUnaUnidad(l)
  }));

  const subtotal = lineas.reduce((s, l) => s + l.qty * l.unitPriceWithVariants, 0);
  const yaDescontado = aMano.reduce((s, d) => s + d.amount, 0);

  const resueltos = recortarHasta(
    applyPromotions(lineas, promociones, ahora),
    maxDiscountFor(subtotal, yaDescontado)
  );

  // El id que YA tenia cada par (promo, linea), para no regenerarlo.
  const clave = (promotionId: string, lineaId?: string): string =>
    `${promotionId}|${lineaId ?? ''}`;
  const yaEstaban = new Map(
    carrito.descuentos
      .filter((d) => d.promotionId !== undefined)
      .map((d) => [clave(d.promotionId as string, d.lineaId), d.id])
  );

  const automaticos: DescuentoDelCarrito[] = resueltos.map((r) => ({
    id: yaEstaban.get(clave(r.promotionId, r.orderItemId)) ?? nuevoId(),
    kind: r.kind,
    value: r.value,
    reason: r.reason,
    amount: r.amount,
    promotionId: r.promotionId,
    ...(r.orderItemId === undefined ? {} : { lineaId: r.orderItemId })
  }));

  return { ...carrito, descuentos: [...aMano, ...automaticos] };
}

/** Si un descuento lo puso el motor y no una persona. */
export const esAutomatico = (d: DescuentoDelCarrito): boolean => d.promotionId !== undefined;

/**
 * COMO SE LLAMA LA PROMO QUE PUSO ESTE DESCUENTO.
 *
 * La linea del carrito dice "2x1" o "promo" —el `reason` tipificado—, que no es
 * lo que el cliente pregunta. Lo que pregunta es por que su cuenta bajó ¢500, y
 * eso lo contesta el NOMBRE: "2x1 en batidos". Es la razon numero 2 por la que
 * el README 5.16 eligio cuatro tipos cerrados en vez de un motor de reglas.
 */
export function nombreDeLaPromo(
  d: DescuentoDelCarrito,
  promociones: readonly Promotion[]
): string | undefined {
  if (d.promotionId === undefined) return undefined;
  return promociones.find((p) => p.id === d.promotionId)?.name;
}

/* ==========================================================================
   Y SI SE PUEDE COBRAR.
   ========================================================================== */

/**
 * Si el carrito esta listo para cobrarse.
 *
 * Una orden sin lineas no es una orden. Un total de cero SI se puede cobrar
 * —una cortesia del 100% es legitima— y se salda con un pago de cero, que es
 * lo que hace que `Σ pagos == total` siga siendo exacto.
 */
export const sePuedeCobrar = (carrito: Carrito): boolean => carrito.lineas.length > 0;

/**
 * UN PAGO DEL COBRO, antes de tener id.
 *
 * Vive aca y no en el componente de cobro: es del dominio de la venta, y
 * ponerlo en la pantalla obligaba al formulario de cobro a importar tipos del
 * mostrador y al mostrador a importar el formulario — un ciclo, que depcruise
 * rechaza con razon.
 */
/*
 * EL REPARTO DEL COBRO SE MUDO A `@agk/core`.
 *
 * `repartirElCobro` y sus tipos son aritmetica de dinero entero sin una linea
 * de React, y desde que las cuentas abiertas tambien cobran, los usan DOS
 * rebanadas. La regla 1 del README 3 dice exactamente que hacer con eso: lo
 * que dos rebanadas necesitan sube. Se reexportan desde aca para que quien ya
 * los pedia al carrito no tenga que enterarse.
 */
export type {
  CobroRepartido,
  PagoDelCobro,
  ParteDelCobro,
  PartePagada
} from '@agk/core';
export { repartirElCobro } from '@agk/core';

/** Cuanto falta por pagar. Negativo significa que se paso. */
export function loQueFaltaPagar(carrito: Carrito, pagos: readonly Colones[]): Colones {
  return totales(carrito).total - pagos.reduce((s, p) => s + p, 0);
}
