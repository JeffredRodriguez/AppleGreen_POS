/**
 * EL ARQUEO: LO QUE DEBERIA HABER EN EL CAJON, Y LO QUE HAY.
 *
 * README 9 lo llama `cash/expected.ts` y dice para que sirve y para que NO:
 *
 * > sigue existiendo, pero **solo para mostrar**: mientras el turno esta
 * > abierto, la pantalla necesita decir cuanto deberia haber en el cajon, y eso
 * > se calcula en local con la replica. **El numero que se GUARDA lo calcula el
 * > servidor**, dentro de `close_shift`, con las ordenes que llegaron.
 *
 * O sea que la formula existe dos veces a proposito: en SQL adentro de
 * `close_shift` —esa es la que queda escrita— y aca, que es la que se lee
 * mientras el turno esta vivo. No es una duplicacion por descuido: son dos
 * preguntas distintas. "Cuanto deberia haber ahora, con lo que esta PC sabe" y
 * "cuanto hubo, con lo que el negocio entero sabe". Si una venta se quedo en el
 * buzon, las dos respuestas DIFIEREN, y esconder esa diferencia detras de un
 * solo numero es como se produce el "la caja no cuadra con el reporte" que el
 * README 5.6 quiere evitar.
 *
 * Por eso el cierre espera: `cierreDiferido.ts` no deja subir el cierre hasta
 * que todas las ventas del turno esten arriba, y recien ahi los dos numeros son
 * el mismo.
 */
import type { Colones } from '../money.js';
import type { Denominacion } from '../schemas/caja.js';

/**
 * LO QUE CIRCULA EN COSTA RICA, de mayor a menor.
 *
 * Billetes hasta el de ¢1 000 y despues las monedas. Se cuentan las monedas
 * tambien —¢500, ¢100, ¢50, ¢25— porque el vuelto sale de ahi todo el dia y un
 * arqueo que solo cuenta billetes descuadra por unos cientos todos los dias,
 * hasta que nadie mira mas la diferencia. Un arqueo que nadie mira no sirve de
 * nada.
 *
 * Las de ¢10 y ¢5 no estan: no se dan de vuelto porque no hay precios que las
 * necesiten (todo termina en 0 o en 5 decenas), y ponerlas serian dos renglones
 * mas que contar en cada cierre para siempre cero.
 */
export const DENOMINACIONES: readonly Colones[] = [
  20000, 10000, 5000, 2000, 1000, 500, 100, 50, 25
];

/**
 * Cuantas de cada denominacion. Las que no estan valen cero.
 *
 * Es lo que la pantalla tiene en la mano mientras alguien cuenta el cajon, y lo
 * que se convierte en el desglose que viaja al servidor.
 */
export type Conteo = Readonly<Record<number, number>>;

/** Lo que suma un desglose. La misma cuenta que el `refine` de los payloads. */
export function sumaDelDesglose(desglose: readonly Denominacion[]): Colones {
  return desglose.reduce((total, d) => total + d.valor * d.cantidad, 0);
}

/**
 * El conteo hecho desglose, en el orden de DENOMINACIONES y sin los ceros.
 *
 * Se sacan los ceros porque el desglose se guarda para poder revisar DONDE
 * estuvo el error cuando el arqueo no da, y nueve renglones en cero no dicen
 * nada. Lo que no se conto no aparece.
 */
export function desgloseDelConteo(conteo: Conteo): Denominacion[] {
  return DENOMINACIONES.filter((valor) => (conteo[valor] ?? 0) > 0).map((valor) => ({
    valor,
    cantidad: conteo[valor] ?? 0
  }));
}

/** Lo contado, directo del conteo. El monto NUNCA se teclea aparte: ver abajo. */
export function totalDelConteo(conteo: Conteo): Colones {
  return sumaDelDesglose(desgloseDelConteo(conteo));
}

/**
 * LO QUE DEBERIA HABER. La misma suma que hace `close_shift` en el servidor.
 *
 * Las tres partes, y ninguna es obvia:
 *
 *   apertura           con cuanto se abrio el cajon.
 *   ventasEnEfectivo   los `order_payments` de metodo 'cash' del turno. Es el
 *                      monto APLICADO, no el billete que entrego el cliente: el
 *                      vuelto ya salio del cajon, asi que la plata que queda es
 *                      exactamente lo aplicado (README 5.15).
 *   movimientos        `sum(amount)` con signo. 'add' entra, 'drop' y 'payout'
 *                      salen, y el signo lo lleva el monto: no hay ningun `case`
 *                      por tipo ni aca ni en el SQL.
 *
 * LAS ANULADAS CUENTAN. Una orden cobrada en efectivo y anulada despues metio
 * la plata al cajon; lo que la saca es el movimiento 'payout' de la anulacion
 * (README 5.12). Excluir la orden Y restar el payout descontaria dos veces la
 * misma plata, y el arqueo cerraria con una diferencia que nadie puede explicar.
 */
export function loQueDeberiaHaber(
  apertura: Colones,
  ventasEnEfectivo: Colones,
  movimientos: Colones
): Colones {
  return apertura + ventasEnEfectivo + movimientos;
}

/** Contado menos esperado: positivo sobra, negativo falta. Igual que la columna generada. */
export function diferenciaDelArqueo(contado: Colones, esperado: Colones): Colones {
  return contado - esperado;
}

/**
 * Como se LEE la diferencia.
 *
 * Existe con nombre propio porque la pantalla tiene que decir tres cosas
 * distintas —y ninguna de las tres es "-300"—. Un numero negativo con signo
 * obliga a quien cierra la caja a traducirlo, a las once de la noche, cansado.
 */
export type ComoCierra = 'cuadra' | 'sobra' | 'falta';

export function comoCierra(diferencia: Colones): ComoCierra {
  if (diferencia === 0) return 'cuadra';
  return diferencia > 0 ? 'sobra' : 'falta';
}
