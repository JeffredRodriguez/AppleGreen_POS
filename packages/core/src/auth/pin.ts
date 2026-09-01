/**
 * EL PIN COMO REGLA DE NEGOCIO.
 *
 * La pantalla de entrada no pregunta quien sos: se teclean SEIS DIGITOS y
 * `auth-pin` devuelve la persona y su rol (README 5.8). Un toque menos por
 * turno y, de paso, la pantalla no publica quien trabaja en el local.
 *
 * Eso convierte una cosa en obligatoria: LOS PIN SON UNICOS ENTRE EMPLEADOS.
 * Si dos personas comparten PIN, `applied_by` y `cancelled_by` apuntan a la
 * persona equivocada — y ese rastro es todo el control que tiene el negocio.
 *
 * El largo vive aca y no en la pantalla: el mismo seis lo usan el teclado del
 * login, la migracion y la edge function, y tres seises sueltos son tres
 * lugares donde cambiar uno y olvidar los otros.
 */

export const LARGO_PIN = 6;

const SOLO_DIGITOS = /^[0-9]+$/;

/**
 * PIN demasiado obvio. No es una lista de "contraseñas comunes": son las tres
 * formas en que alguien elige un PIN sin pensarlo, y las tres son lo primero
 * que prueba quien mira el teclado de reojo.
 */
function esDemasiadoObvio(pin: string): boolean {
  // 000000, 111111...
  if (new Set(pin).size === 1) return true;

  const digitos = [...pin].map(Number) as number[];
  const paso = (digitos[1] as number) - (digitos[0] as number);
  // 123456 y 654321, y cualquier otra escalera de paso 1.
  if (Math.abs(paso) === 1) {
    const esEscalera = digitos.every(
      (d, i) => i === 0 || d - (digitos[i - 1] as number) === paso
    );
    if (esEscalera) return true;
  }
  return false;
}

export type MotivoPinInvalido = 'largo' | 'no-son-digitos' | 'demasiado-obvio';

/**
 * Si el PIN sirve para darlo de alta. Devuelve el motivo y no un booleano
 * porque Ajustes tiene que decir QUE esta mal — "PIN invalido" a secas obliga a
 * adivinar, y quien lo esta creando es el dueño, no un atacante.
 */
export function revisarPin(pin: string): MotivoPinInvalido | null {
  if (pin.length !== LARGO_PIN) return 'largo';
  if (!SOLO_DIGITOS.test(pin)) return 'no-son-digitos';
  if (esDemasiadoObvio(pin)) return 'demasiado-obvio';
  return null;
}

/** Si el PIN tiene la forma para intentar entrar. */
export function esPinCompleto(pin: string): boolean {
  return pin.length === LARGO_PIN && SOLO_DIGITOS.test(pin);
}
