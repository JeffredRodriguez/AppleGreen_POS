/**
 * El teclado de PIN, sin React.
 *
 * Cada regla de aca falla de una forma que no se ve mirando la pantalla: un
 * caracter que no es digito entrando por el teclado fisico, un digito de mas
 * que se pierde en silencio, un borrado sobre vacio, una tecla del numpad que
 * llega disfrazada de flecha. Por eso viven aca, donde se prueban con una
 * funcion y un expect (README 4).
 *
 * Nada de esto valida el PIN. La verificacion es de la edge function
 * `auth-pin` y llega en F1: esta pantalla es solo lo visual.
 */

// El seis NO se escribe aca. Es la misma cifra que usan la regla de negocio, la
// migracion y la edge function (README 5.8): cuatro seises sueltos son cuatro
// lugares donde cambiar uno y olvidar los otros tres.
import { LARGO_PIN } from '@agk/core';

export { LARGO_PIN };

const ES_DIGITO = /^[0-9]$/;
/** 'Digit4' del teclado de arriba, 'Numpad4' del bloque numerico. */
const TECLA_FISICA = /^(?:Digit|Numpad)([0-9])$/;

/**
 * Que digito se tecleo, o null si esa tecla no es un digito.
 *
 * Mira la tecla Y la tecla fisica porque no siempre coinciden, y el caso que
 * importa es el numpad: **con NumLock apagado, el 4 del bloque numerico llega
 * como 'ArrowLeft' y el 2 como 'ArrowDown'**. Mirando solo `key`, el PIN no
 * recibe nada y parece que el teclado se rompio, cuando lo unico que paso es
 * que alguien rozo NumLock. `code` describe la tecla que apreto el dedo,
 * independientemente del estado del teclado.
 */
export function digitoDeTecla(key: string, code = ''): string | null {
  if (ES_DIGITO.test(key)) return key;
  return TECLA_FISICA.exec(code)?.[1] ?? null;
}

/**
 * Ignora lo que no sea un digito en vez de rechazarlo, porque quien llama es
 * el manejador de teclado: le llegan 'Shift', 'F5' y 'a' todo el tiempo.
 */
export function agregarDigito(pin: string, tecla: string, largo = LARGO_PIN): string {
  if (!ES_DIGITO.test(tecla)) return pin;
  if (pin.length >= largo) return pin;
  return pin + tecla;
}

export function borrarDigito(pin: string): string {
  return pin.slice(0, -1);
}

export function estaCompleto(pin: string, largo = LARGO_PIN): boolean {
  return pin.length === largo;
}
