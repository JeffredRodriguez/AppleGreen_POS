/**
 * LO QUE PASA UNA VEZ POR DIA: el respaldo (5.18) y la reconciliacion (5.19).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * NO SE PROGRAMA UNA HORA. SE MIRA SI EL DIA CAMBIO.
 *
 * Lo natural seria un temporizador a las 3 de la mañana. En un negocio de
 * comida con UNA PC eso no funciona: a las 3 de la mañana la maquina esta
 * apagada, y un `setTimeout` a un instante que nunca llega no se ejecuta nunca.
 * Peor todavia, no falla — simplemente no pasa, y nadie se entera hasta que
 * hace falta un respaldo que no existe.
 *
 * Asi que en vez de programar un INSTANTE se vigila una CONDICION: "el dia de
 * negocio de ahora no es el del ultimo respaldo". Eso se cumple sola la primera
 * vez que la PC se enciende en un dia nuevo, sin importar a que hora fue ni
 * cuantos dias estuvo apagada.
 *
 * Y como el dia de negocio corta a las 5am (5.5), la primera vez que alguien
 * abre la caja en la mañana el respaldo capta EXACTAMENTE el estado con que
 * cerro el dia anterior. Que es lo que uno querria de un respaldo nocturno.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Cada cuanto se mira. No es cada cuanto se corre: lo que se hace cada diez
 * minutos es comparar dos strings.
 */
export const CADA_CUANTO_SE_MIRA_MS = 10 * 60_000;

const ARCHIVO = 'trabajo-diario.json';

/** El ultimo dia de negocio que ya se respaldo, o `null` si nunca corrio. */
export function leerUltimoDia(carpeta: string): string | null {
  try {
    const ruta = join(carpeta, ARCHIVO);
    if (!existsSync(ruta)) return null;
    const leido: unknown = JSON.parse(readFileSync(ruta, 'utf8'));
    const dia = (leido as { ultimoDia?: unknown })?.ultimoDia;
    return typeof dia === 'string' && dia !== '' ? dia : null;
  } catch (causa) {
    // Un archivo roto se trata como "nunca corrio": se vuelve a respaldar, que
    // es el lado seguro del error.
    console.error('[diario] no se pudo leer la marca', causa);
    return null;
  }
}

export function guardarUltimoDia(carpeta: string, dia: string): void {
  try {
    mkdirSync(carpeta, { recursive: true });
    writeFileSync(join(carpeta, ARCHIVO), JSON.stringify({ ultimoDia: dia }), 'utf8');
  } catch (causa) {
    console.error('[diario] no se pudo guardar la marca', causa);
  }
}

/** Si el dia de negocio cambio desde el ultimo respaldo. Pura. */
export function hayQueCorrer(ultimoDia: string | null, hoy: string): boolean {
  return ultimoDia !== hoy;
}

export interface QueHacerCadaDia {
  /** El dia de negocio de ahora, ya corregido por el offset del reloj (5.5). */
  hoy: () => string;
  /** El respaldo del estado actual. Devuelve si salio bien. */
  respaldar: (dia: string) => Promise<boolean>;
  /** La comparacion del dia que ACABA de cerrar, no la del que empieza. */
  reconciliar: (dia: string) => Promise<void>;
  /**
   * Sacar del bucket las fotos que ya no usa ningun producto (5.21).
   *
   * Una vez al dia alcanza: lo que produce fotos sueltas es cargar el menu, y
   * eso pasa de a ratos. Ademas la pantalla de Productos programa una
   * recoleccion propia cada vez que alguien cambia una foto — esta es la red
   * de abajo, para lo que se cambio sin red o para lo que quedo de un
   * formulario cancelado.
   */
  recogerFotos: () => Promise<void>;
}

export type Resultado = 'ya-estaba' | 'primera-vez' | 'corrio' | 'fallo-el-respaldo';

/**
 * Corre si toca, y no hace nada si no.
 *
 * QUE SE RECONCILIA: el dia ANTERIOR, no el que empieza. Un dia se compara
 * cuando ya cerro; comparar el que arranca daria cero contra cero.
 *
 * LA MARCA SE GUARDA SOLO SI EL RESPALDO SALIO BIEN. Si el disco esta lleno,
 * queremos que lo vuelva a intentar dentro de diez minutos, no que el dia quede
 * marcado como respaldado sin estarlo. Cada intento fallido deja su linea en el
 * log, que es de donde sale el zip de diagnostico (5.14).
 */
export async function correrSiToca(
  carpeta: string,
  que: QueHacerCadaDia
): Promise<Resultado> {
  const hoy = que.hoy();
  const ultimo = leerUltimoDia(carpeta);

  if (!hayQueCorrer(ultimo, hoy)) return 'ya-estaba';

  const respaldado = await que.respaldar(hoy);
  if (!respaldado) return 'fallo-el-respaldo';

  if (ultimo !== null) {
    // Si esto falla no importa para la marca: es informativo, y el boton de
    // Ajustes lo puede volver a correr cuando alguien quiera mirarlo.
    try {
      await que.reconciliar(ultimo);
    } catch (causa) {
      console.error('[diario] no se pudo reconciliar el dia anterior', causa);
    }
  }

  // Tampoco decide la marca: no borrar una foto suelta hoy no le hace nada a
  // nadie, y el respaldo —que si decide— ya salio bien.
  try {
    await que.recogerFotos();
  } catch (causa) {
    console.error('[diario] no se pudieron recoger las fotos sueltas', causa);
  }

  guardarUltimoDia(carpeta, hoy);
  return ultimo === null ? 'primera-vez' : 'corrio';
}

let reloj: ReturnType<typeof setInterval> | null = null;
let corriendo = false;

/**
 * Enciende la vigilancia. Mira UNA VEZ de entrada y despues cada diez minutos.
 *
 * La primera mirada es la que importa: si la PC estuvo apagada tres dias, el
 * respaldo se hace al encenderla y no diez minutos despues.
 */
export function arrancarElRelojDiario(correr: () => Promise<unknown>): void {
  if (reloj !== null) return;

  const mirar = (): void => {
    // Un ciclo no empieza si el anterior no termino. `VACUUM INTO` sobre una
    // base grande puede pasarse de diez minutos, y dos respaldos a la vez sobre
    // el mismo archivo es exactamente lo que no queremos.
    if (corriendo) return;
    corriendo = true;
    void correr().finally(() => {
      corriendo = false;
    });
  };

  mirar();
  reloj = setInterval(mirar, CADA_CUANTO_SE_MIRA_MS);
}

export function pararElRelojDiario(): void {
  if (reloj === null) return;
  clearInterval(reloj);
  reloj = null;
}
