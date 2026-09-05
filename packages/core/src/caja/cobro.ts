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
    return {
      metodo: parte.metodo,
      aplicado: cubre,
      entregado: parte.entregado > 0 ? parte.entregado : cubre,
      /* El vuelto solo nace del efectivo. En tarjeta y SINPE lo entregado ES lo
         aplicado, asi que un `entregado` mayor inventaria un vuelto que nadie
         da — se recorta y punto. */
      vuelto: parte.metodo === 'cash' && parte.entregado > 0
        ? vuelto(parte.entregado, cubre)
        : 0,
      porElResto: i === elDelResto
    };
  });

  return {
    partes,
    pagos: partes
      .filter((p) => p.aplicado > 0)
      .map((p) => ({ method: p.metodo, amount: p.aplicado })),
    falta: total - partes.reduce((s, p) => s + p.aplicado, 0),
    vueltoTotal: partes.reduce((s, p) => s + p.vuelto, 0)
  };
}
