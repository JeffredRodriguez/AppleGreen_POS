/**
 * COMO SE REPARTE UNA CUENTA ENTRE LOS METODOS CON QUE SE PAGA.
 *
 * Vive en `@agk/core` y no en la pantalla que lo dibuja porque es aritmetica
 * de dinero entero, sin una linea de React: se prueba con una funcion y un
 * expect (README 4), y lo usan DOS rebanadas —el mostrador, que cobra una
 * orden nueva, y las cuentas, que cobran una vieja—. Una copia en cada una
 * seria dos definiciones de como se calcula un vuelto.
 *
 * Antes vivia en `features/take-order/carrito.ts`. Se subio cuando aparecio el
 * segundo cliente, que es exactamente cuando la regla 1 del README 3 lo pide.
 */
import { loQueSeAplica, vuelto } from '../money.js';
import type { Colones } from '../money.js';
import type { PaymentMethod } from '../schemas/vocabulary.js';

export interface PagoDelCobro {
  method: PaymentMethod;
  amount: Colones;
  /** El numero de comprobante de un SINPE o de una tarjeta. */
  referenceNumber?: string;
}

/**
 * UN METODO ELEGIDO PARA PAGAR, con lo que se tecleo en su casilla.
 *
 * `entregado` en cero significa **"lo que falte"**, y es el caso normal: el que
 * paga justo en efectivo no teclea nada, y el que paga todo con tarjeta
 * tampoco. Solo se escribe un numero cuando la cuenta se reparte, o cuando el
 * billete es mayor que la cuenta.
 */
export interface ParteDelCobro {
  metodo: PaymentMethod;
  entregado: Colones;
}

/** Como quedo cada metodo despues del reparto. Es lo que dibuja cada renglon. */
export interface PartePagada {
  metodo: PaymentMethod;
  /** Lo que se le aplica a la orden. Es lo que va a `order_payments.amount`. */
  aplicado: Colones;
  /** Lo que entrego el cliente. Distinto del aplicado solo en efectivo. */
  entregado: Colones;
  vuelto: Colones;
  /**
   * LO TECLEADO QUE NO ES NI PAGO NI VUELTO, y por lo tanto no existe.
   *
   * Siempre cero en un cobro sano. Deja de serlo cuando a un metodo se le
   * escribe mas de lo que quedaba por cubrir: la tarjeta que dice ₡20 000
   * sobre una cuenta de ₡4 000 aplica ₡4 000 y las otras ₡16 000 no van a
   * ningun lado. Antes eso se recortaba en silencio.
   */
  deMas: Colones;
  /** Tomo lo que quedaba faltando porque no traia monto escrito. */
  porElResto: boolean;
}

export interface CobroRepartido {
  partes: PartePagada[];
  /** Lo que se escribe. Sin los ceros: un pago de ₡0 es ruido en la orden. */
  pagos: PagoDelCobro[];
  /** Cero EXACTO enciende el boton de cobrar (README 5.15). */
  falta: Colones;
  vueltoTotal: Colones;
  /**
   * LO QUE SOBRA Y NO ES VUELTO. Cero para poder cobrar.
   *
   * `falta` sola no alcanza para saber si un cobro cuadra: con la cuenta ya
   * tapada por un metodo, cualquier numero en los otros da `falta === 0` y el
   * boton se encendia igual. Los dos tienen que ser cero.
   */
  deMas: Colones;
}

/**
 * LA CUENTA REPARTIDA ENTRE LOS METODOS ELEGIDOS.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * TRES REGLAS, Y EL ORDEN ENTRE ELLAS ES EL DOMINIO.
 *
 *   1. Los montos escritos en TARJETA y SINPE se aplican primero. Son exactos:
 *      el datafono cobra lo que se le teclea y el cliente manda lo que se le
 *      pide, asi que lo entregado y lo aplicado son siempre el mismo numero y
 *      no hay vuelto posible.
 *
 *   2. Despues el EFECTIVO escrito, y va al final justo porque es el unico que
 *      puede traer un billete de mas. "₡1 000 en tarjeta y me paga con ₡5 000"
 *      sobre una cuenta de ₡3 000: la tarjeta se lleva ₡1 000, al efectivo le
 *      quedan ₡2 000 por cubrir, y el vuelto son ₡3 000. Aplicando el efectivo
 *      primero se habria comido la cuenta entera y la tarjeta quedaria en cero.
 *
 *   3. Un metodo SIN monto escrito toma lo que siga faltando. Por eso el cobro
 *      normal no cuesta ni un toque —efectivo solo, sin teclear nada, cuadra—
 *      y por eso "₡1 000 en efectivo y el resto en tarjeta" se escribe una vez
 *      sola. Si hay dos sin monto, el primero se lleva el resto y el otro
 *      queda en cero: se ve en su renglon, que dice ₡0.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * NUNCA SE APLICA DE MAS. Cada parte se recorta a lo que falta, asi que de aca
 * no puede salir un `Σ pagos > total` — la igualdad es exacta (README 5.15) y
 * es la unica que el arqueo de la noche puede sostener.
 *
 * `total === 0` —una cortesia del 100%— reparte cero entre todos y devuelve
 * `pagos` vacio. El pago de cero que necesita el schema lo pone la pantalla:
 * es una decision de que se escribe, no de como se reparte.
 */
export function repartirElCobro(
  total: Colones,
  elegidos: readonly ParteDelCobro[]
): CobroRepartido {
  let restante = total;
  const aplicado = new Map<number, Colones>();

  /* Primero lo exacto y despues el billete: ver la regla 2 de arriba. Dos
     pasadas sobre los indices para no perder el orden en que se dibujan los
     renglones, que es el que eligio quien cobra. */
  const conMonto = elegidos
    .map((parte, i) => ({ parte, i }))
    .filter(({ parte }) => parte.entregado > 0);

  for (const { parte, i } of [
    ...conMonto.filter(({ parte }) => parte.metodo !== 'cash'),
    ...conMonto.filter(({ parte }) => parte.metodo === 'cash')
  ]) {
    /* `loQueSeAplica` y no un `Math.min` escrito aca: es la funcion que
       define "lo entregado, pero nunca mas de lo que se debia", y es de
       donde sale que `Σ pagos == total` sea exacto (README 5.15). */
    const cubre = loQueSeAplica(parte.entregado, restante);
    aplicado.set(i, cubre);
    restante -= cubre;
  }

  /* El primero sin monto se lleva lo que quedo. Los demas quedan en cero, y su
     renglon lo dice — un metodo elegido que no cobra nada es un error de quien
     cobra, no algo que este calculo pueda adivinar. */
  const elDelResto = elegidos.findIndex((parte) => parte.entregado <= 0);
  if (elDelResto !== -1) {
    aplicado.set(elDelResto, restante);
    restante = 0;
  }

  const partes: PartePagada[] = elegidos.map((parte, i) => {
    const cubre = aplicado.get(i) ?? 0;
    const entregado = parte.entregado > 0 ? parte.entregado : cubre;
    /* EL VUELTO NACE DEL EFECTIVO QUE DE VERDAD PAGO ALGO.
       En tarjeta y SINPE lo entregado ES lo aplicado, asi que un `entregado`
       mayor inventaria un vuelto que nadie da. Y `cubre > 0` no es un detalle:
       un efectivo que aplica CERO —porque los otros metodos ya taparon la
       cuenta— daba un vuelto por todo lo tecleado. Un cobro mixto de ₡4 000
       con ₡12 222 escritos en la casilla de efectivo pedia devolver ₡12 222
       que nunca entraron al cajon. */
    const suVuelto =
      parte.metodo === 'cash' && cubre > 0 && parte.entregado > 0
        ? vuelto(parte.entregado, cubre)
        : 0;

    return {
      metodo: parte.metodo,
      aplicado: cubre,
      entregado,
      vuelto: suVuelto,
      /* LO QUE SE TECLEO Y NO ES NI PAGO NI VUELTO.
         Es la unica forma de que un renglon mienta: lo aplicado se recorta en
         silencio a lo que faltaba, asi que la pantalla mostraba ₡20 000 en
         tarjeta y la orden guardaba ₡4 000. Aca eso deja de ser invisible. */
      deMas: entregado - cubre - suVuelto,
      porElResto: i === elDelResto
    };
  });

  return {
    partes,
    pagos: partes
      .filter((p) => p.aplicado > 0)
      .map((p) => ({ method: p.metodo, amount: p.aplicado })),
    falta: total - partes.reduce((s, p) => s + p.aplicado, 0),
    vueltoTotal: partes.reduce((s, p) => s + p.vuelto, 0),
    deMas: partes.reduce((s, p) => s + p.deMas, 0)
  };
}

/**
 * REPARTIR UN MONTO EN PARTES IGUALES, EN COLONES ENTEROS.
 *
 * Para el relleno rapido del cobro mixto: se teclea lo de un metodo y los
 * demas se completan solos con lo que falta, en vez de tener que hacer la
 * resta de cabeza con el cliente enfrente.
 *
 * La suma da EXACTO, siempre. Con `Math.round` en cada parte, ₡1 000 entre
 * tres daria 333+333+333 = 999 y la pantalla quedaria pidiendo un colon que
 * nadie sabe de donde salio. Lo que sobra de la division se reparte de a uno
 * entre los primeros, que es la unica forma de que tres partes de ₡1 000 den
 * 334+333+333.
 */
/** Una orden de la cuenta, con lo que le falta para estar saldada. */
export interface OrdenPorCobrar {
  id: string;
  falta: Colones;
}

/** Los pagos que le tocan a una orden. Suman EXACTO su `falta`. */
export interface CobroDeUnaOrden {
  id: string;
  pagos: PagoDelCobro[];
}

/**
 * REPARTIR UN COBRO ENTRE LAS RONDAS DE UNA CUENTA.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL CLIENTE PAGA UNA VEZ; LA BASE COBRA ORDEN POR ORDEN.
 *
 * Una cuenta con tres rondas son TRES ordenes, cada una con su total y su
 * ticket (ver `tabId` en el schema de la orden). `settle_order` cobra UNA, y
 * exige `Σ pagos == total` de esa orden, exacto. Pero quien paga no paga por
 * ronda: pone ₡20 000 sobre una cuenta de ₡18 500 y ya.
 *
 * Esto es la traduccion entre las dos cosas. Entra lo que el mostrador
 * repartio entre metodos —lo APLICADO, sin vuelto— y sale que le toca a cada
 * orden.
 *
 * SE PARTE UN PAGO SI HACE FALTA, y no es un problema: una tarjeta de ₡10 000
 * que tapa ₡6 000 de la primera ronda y ₡4 000 de la segunda son dos filas de
 * `order_payments` con el mismo metodo —y el mismo comprobante, si lo hay—,
 * que es exactamente lo que paso en la vida real. Lo que NO se puede es
 * redondear: cada orden tiene que quedar en su numero, al colon.
 *
 * EN ORDEN, Y EL ORDEN IMPORTA. Las rondas se llenan de la mas vieja a la mas
 * nueva y los pagos se gastan en el orden en que se eligieron. Con eso el
 * reparto es determinista: el mismo cobro dos veces da las mismas filas, que
 * es lo que hace que un reintento se pueda comparar con lo que ya esta.
 *
 * SI LOS PAGOS NO ALCANZAN, las ultimas ordenes quedan cortas y esta funcion
 * no protesta: no es su trabajo. Lo rechaza quien escribe —`cobrarCuenta`
 * comprueba orden por orden contra la replica— y lo vuelve a rechazar
 * `settle_order`. Aca inventar un pago que nadie hizo seria peor que devolver
 * un reparto corto.
 * ────────────────────────────────────────────────────────────────────────────
 */
export function repartirEntreLasOrdenes(
  ordenes: readonly OrdenPorCobrar[],
  pagos: readonly PagoDelCobro[]
): CobroDeUnaOrden[] {
  /* Copia con el monto mutable: lo que se va gastando. Los de afuera no se
     tocan — el que llama sigue teniendo su lista para mostrarla. */
  const porGastar = pagos.map((p) => ({ pago: p, queda: p.amount }));
  let i = 0;

  return ordenes.map((orden) => {
    let falta = orden.falta;
    const suyos: PagoDelCobro[] = [];

    while (falta > 0 && i < porGastar.length) {
      const actual = porGastar[i];
      if (actual === undefined) break;
      if (actual.queda <= 0) {
        i += 1;
        continue;
      }

      const toma = Math.min(actual.queda, falta);
      suyos.push({
        method: actual.pago.method,
        amount: toma,
        ...(actual.pago.referenceNumber === undefined
          ? {}
          : { referenceNumber: actual.pago.referenceNumber })
      });
      actual.queda -= toma;
      falta -= toma;
      if (actual.queda === 0) i += 1;
    }

    return { id: orden.id, pagos: suyos };
  });
}

export function repartirEnPartesIguales(monto: Colones, entre: number): Colones[] {
  if (entre <= 0) return [];
  // Negativo significa que lo tecleado a mano ya se paso del total. No hay
  // nada que repartir y los ceros lo dicen; de la denuncia se encarga `deMas`.
  if (monto <= 0) return Array.from({ length: entre }, () => 0);

  const base = Math.floor(monto / entre);
  const sobrante = monto - base * entre;
  return Array.from({ length: entre }, (_, i) => (i < sobrante ? base + 1 : base));
}
