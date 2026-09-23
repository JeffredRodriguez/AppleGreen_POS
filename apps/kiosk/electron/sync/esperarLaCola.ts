/**
 * ESPERAR A QUE LA COLA TERMINE DE SUBIR, ANTES DE CORTAR.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL BUG QUE ESTO ARREGLA, CON NOMBRE Y APELLIDO.
 *
 * Se da de alta a alguien en Ajustes, se sale de la sesión, y esa persona
 * escribe su PIN: "PIN incorrecto". Y después de un rato —sin que nadie toque
 * nada— el mismo PIN entra.
 *
 * El motivo es que las dos mitades del alta no van por el mismo camino. La
 * fila del empleado se escribe en la RÉPLICA y sube por la cola; el login, en
 * cambio, lo resuelve `auth-pin` contra el SERVIDOR. Entre una cosa y la otra
 * hay una ventana, y salir de la sesión la agrandaba a "hasta la próxima vez
 * que alguien entre": `auth:salir` borraba el token y desconectaba el motor,
 * así que la cola se quedaba con el alta adentro. El "rato" era el dueño
 * volviendo a entrar.
 *
 * Por eso salir ahora espera —poco, y solo si hay con quién hablar— a que no
 * quede nada por subir.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Todo lo que decide algo está acá y no adentro de `replica.ts`, que importa
 * Electron y no se puede probar (TESTING capa 3).
 */

/**
 * TRES SEGUNDOS, Y NI UNO MÁS.
 *
 * Salir tiene que seguir sintiéndose instantáneo: la pantalla ya volvió al PIN
 * mientras esto corre, pero si alguien apaga la PC de un botonazo, lo que no
 * terminó no terminó. Tres segundos alcanzan de sobra para un puñado de filas
 * contra una conexión que funciona, y no castigan a nadie cuando no funciona.
 */
export const ESPERA_MAXIMA_MS = 3000;

/** Cada cuánto se vuelve a mirar. Ni tan seguido que moleste, ni tan espaciado
    que se pierdan dos décimas por gusto. */
export const CADA_MS = 120;

export interface ComoSeEspera {
  /** Cuántas escrituras quedan sin subir. */
  cuantasFaltan: () => Promise<number>;
  /**
   * Si el motor está conectado.
   *
   * SIN CONEXIÓN NO SE ESPERA NADA, y esa es la mitad que evita el peor
   * resultado posible: que salir de la sesión tarde tres segundos justo cuando
   * no hay internet, que es cuando más veces se sale y se entra.
   */
  hayConexion: () => boolean;
  dormir: (ms: number) => Promise<void>;
  /** El reloj de la máquina alcanza: esto mide una duración, no una hora. */
  ahora: () => number;
}

export interface ComoTermino {
  /** Si la cola quedó en cero. */
  vacia: boolean;
  /** Lo que quedó sin subir. */
  quedaron: number;
  /** Si hubo que esperar. `false` cuando no había nada o no había conexión. */
  espero: boolean;
}

export async function esperarAQueSuba(
  como: ComoSeEspera,
  maximo: number = ESPERA_MAXIMA_MS
): Promise<ComoTermino> {
  let quedan = await como.cuantasFaltan();
  if (quedan === 0) return { vacia: true, quedaron: 0, espero: false };
  if (!como.hayConexion()) return { vacia: false, quedaron: quedan, espero: false };

  const hasta = como.ahora() + maximo;

  while (quedan > 0 && como.ahora() < hasta) {
    await como.dormir(CADA_MS);
    // Si la conexión se cayó mientras esperábamos, seguir esperando es esperar
    // a nadie.
    if (!como.hayConexion()) break;
    quedan = await como.cuantasFaltan();
  }

  return { vacia: quedan === 0, quedaron: quedan, espero: true };
}
