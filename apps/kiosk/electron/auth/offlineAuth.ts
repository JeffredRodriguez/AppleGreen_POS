/**
 * ENTRAR SIN RED.
 *
 * Un POS que no deja entrar durante un corte no sirve para nada, y los cortes
 * son la razon de ser de toda la arquitectura offline de este proyecto. Asi que
 * el PIN se verifica CONTRA LA PC cuando la nube no contesta.
 *
 * Usa exactamente el mismo `pinCoincide` que corre en la edge function
 * (@agk/core/auth/hash.ts). Ese "exactamente" es literal y es a proposito: si
 * fueran dos copias, el dia que alguien suba las iteraciones en una y no en la
 * otra, entrar con red y entrar sin red darian respuestas distintas — y eso se
 * descubre en el peor momento, que es cuando no hay internet.
 *
 * DE DONDE SALEN LOS HASHES. En F2 salen de la replica local, que ya declara
 * `employees.pin_hash` en el AppSchema. Mientras esa replica no existe, salen
 * de una foto que se guarda al entrar CON red. Por eso `FuenteDeEmpleados` es
 * una interface y no una consulta: en F2 se cambia el adaptador y esta funcion
 * no se toca. Es el mismo patron que el puerto de impresion (5.7).
 *
 * CONSECUENCIA ACEPTADA: no se puede entrar sin red en una PC que nunca estuvo
 * en linea. Es correcto — esa PC tampoco tendria catalogo, ni turno, ni nada
 * que hacer. El primer arranque necesita internet (README 5.13).
 */
import { pinCoincide } from '@agk/core';

export interface EmpleadoLocal {
  id: string;
  nombre: string;
  rol: 'owner' | 'employee';
  pinHash: string;
  activo: boolean;
}

export interface FuenteDeEmpleados {
  /** Los que pueden entrar hoy. Vacio si nunca se sincronizo. */
  activos(): Promise<readonly EmpleadoLocal[]>;
}

export interface EntradaSinRed {
  empleadoId: string;
  nombre: string;
  rol: 'owner' | 'employee';
}

/**
 * Quien es el dueno de ese PIN, segun lo que la PC sabe.
 *
 * No corta al primer acierto, igual que `quienTienePin`: recorre la lista
 * entera para no filtrar por tiempo en que posicion estaba la persona.
 *
 * Devuelve `null` tanto si el PIN no es de nadie como si la lista esta vacia.
 * Quien llama decide como contarlo; aca no se distingue a proposito, porque
 * "no hay datos" y "PIN incorrecto" no son cosas que el mostrador pueda
 * resolver de forma distinta.
 */
export async function entrarSinRed(
  pin: string,
  fuente: FuenteDeEmpleados
): Promise<EntradaSinRed | null> {
  const empleados = await fuente.activos();

  let encontrado: EmpleadoLocal | null = null;
  for (const empleado of empleados) {
    if (!empleado.activo) continue;
    if (await pinCoincide(pin, empleado.pinHash)) {
      encontrado ??= empleado;
    }
  }

  if (encontrado === null) return null;
  return { empleadoId: encontrado.id, nombre: encontrado.nombre, rol: encontrado.rol };
}
