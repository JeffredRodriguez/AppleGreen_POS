/**
 * EL RELOJ DE LA PC NO ES CONFIABLE, Y ES UN BUG INVISIBLE.
 *
 * README 5.5, tercera regla:
 *
 * > El reloj de la PC es la unica fuente de hora offline, y no es confiable.
 * > Una PC con el reloj veinte minutos corrido arruina los reportes y el corte
 * > de turno en silencio.
 *
 * En silencio es la parte que importa. Nada falla: las ordenes se guardan, se
 * suben y se ven bien. Lo unico que pasa es que `business_day` —que es una
 * columna MATERIALIZADA, escrita una sola vez— queda mal, y las ventas de
 * medianoche caen del lado equivocado del corte. Nadie lo detecta hasta que el
 * dueno reclama que el mes no le da.
 *
 * Esto lo convierte en un aviso visible, que es todo lo que se puede hacer:
 * corregir la hora es cosa de Windows, no nuestra.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * DE DONDE SALE LA HORA DEL SERVIDOR: de la cabecera `Date`.
 *
 * Toda respuesta HTTP la trae, asi que no hace falta ni una migracion, ni un
 * RPC, ni un servicio de terceros. Su resolucion es de UN SEGUNDO — tres
 * ordenes de magnitud por debajo de los dos minutos que hay que detectar.
 *
 * Si algun dia hiciera falta la hora exacta de POSTGRES (no la del gateway),
 * el camino es un RPC que devuelva `now()`. Hoy no hace falta: los dos relojes
 * estan sincronizados por NTP en el mismo centro de datos, y lo que se busca
 * es una PC con la pila del CMOS muerta, no una deriva de milisegundos.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

/**
 * Dos minutos, del README. Debajo de eso no vale la pena avisar: el corte del
 * dia de negocio son las 5am, y nadie cobra a las 4:59:30.
 */
export const TOLERANCIA_MS = 120_000;

/**
 * Una medicion mas lenta que esto se descarta.
 *
 * El error de este metodo esta acotado por `rtt / 2 + 1s`. Con diez segundos
 * de tope, el peor error posible son seis segundos: veinte veces menor que la
 * tolerancia. Sin el tope, una conexion pesima podria inventar un desfase de
 * un minuto y disparar un aviso falso — que es peor que no avisar, porque el
 * aviso que miente se aprende a ignorar.
 */
export const RTT_MAXIMO_MS = 10_000;

export interface MedicionDelReloj {
  /** Cuanto ADELANTA el reloj local respecto del servidor, en ms. Negativo: atrasa. */
  offsetMs: number;
  /** Cuando se midio, en hora del SERVIDOR — el local es justamente el sospechoso. */
  medidoEn: string;
}

/**
 * El calculo, aislado y puro para poder probar los bordes sin red.
 *
 * `t0` y `t1` son el reloj LOCAL antes y despues de la respuesta. El instante
 * en que el servidor escribio su cabecera cae en algun punto del medio, asi
 * que el mejor candidato local para ese instante es el punto medio. Es la
 * misma cuenta que hace NTP, sin el resto de NTP.
 *
 * Devuelve `null` cuando la medicion no es de fiar, y NO un cero: un cero
 * significa "el reloj esta bien", que es una afirmacion distinta de "no se
 * pudo saber".
 */
export function calcularOffset(t0: number, servidorMs: number, t1: number): number | null {
  if (!Number.isFinite(servidorMs)) return null;
  const rtt = t1 - t0;
  // Un rtt negativo solo pasa si el reloj local salto DURANTE la medicion.
  // Es justo el caso que esto detecta, pero el numero no serviria de nada.
  if (rtt < 0 || rtt > RTT_MAXIMO_MS) return null;
  return Math.round((t0 + t1) / 2 - servidorMs);
}

/** Si hay que avisar. Se compara el valor absoluto: atrasar tambien rompe. */
export function estaCorrido(offsetMs: number): boolean {
  return Math.abs(offsetMs) >= TOLERANCIA_MS;
}

/**
 * DONDE SE GUARDA, y por que en claro.
 *
 * A diferencia de la sesion, esto no es un secreto: es un numero. Cifrarlo con
 * safeStorage ataria la medicion a la cuenta de Windows y la haria ilegible
 * desde el zip de diagnostico (README 5.14), que es justo donde alguien
 * querria mirarla.
 *
 * Persiste entre arranques porque el offset tiene que sobrevivir a un reinicio
 * sin red: es lo que se sella en las ordenes de un dia entero offline.
 */
const ARCHIVO = 'reloj.json';
const ruta = (): string => join(app.getPath('userData'), ARCHIVO);

let enMemoria: MedicionDelReloj | null = null;

export function guardarMedicion(medicion: MedicionDelReloj): void {
  enMemoria = medicion;
  try {
    writeFileSync(ruta(), JSON.stringify(medicion), 'utf8');
  } catch (causa) {
    // Que no se pueda escribir no invalida la medicion: sigue en memoria y
    // sirve para esta sesion. Se pierde al reiniciar, y eso es todo.
    console.error('[reloj] no se pudo guardar la medicion', causa);
  }
}

/**
 * La ultima medicion conocida, o `null` si esta PC nunca se conecto.
 *
 * README 5.5: el offset sellado en la orden es "nulo si nunca se ha
 * conectado". Ese null es informacion —dice que no se puede saber si esa orden
 * tiene la hora bien— y por eso no se reemplaza por un cero.
 */
export function medicionActual(): MedicionDelReloj | null {
  if (enMemoria !== null) return enMemoria;
  try {
    if (!existsSync(ruta())) return null;
    const leido: unknown = JSON.parse(readFileSync(ruta(), 'utf8'));
    if (
      typeof leido !== 'object' ||
      leido === null ||
      typeof (leido as MedicionDelReloj).offsetMs !== 'number' ||
      !Number.isFinite((leido as MedicionDelReloj).offsetMs) ||
      typeof (leido as MedicionDelReloj).medidoEn !== 'string'
    ) {
      return null;
    }
    enMemoria = leido as MedicionDelReloj;
    return enMemoria;
  } catch (causa) {
    console.error('[reloj] no se pudo leer la medicion guardada', causa);
    return null;
  }
}

/** El offset para sellar en la orden (`clock_offset_ms`). Null si nunca se midio. */
export function offsetConocido(): number | null {
  return medicionActual()?.offsetMs ?? null;
}

/**
 * Mide contra el servidor y guarda. `null` si no se pudo.
 *
 * NO alcanza con que la respuesta sea un 200: tiene que contestarla GoTrue. Un
 * portal cautivo de wifi tambien devuelve 200 con su propia cabecera `Date`, y
 * creerle seria medir el reloj del hotel. La unica forma barata de saber que
 * hablamos con Supabase es que el cuerpo lo diga.
 */
export async function medirElReloj(url: string, anon: string): Promise<MedicionDelReloj | null> {
  try {
    const t0 = Date.now();
    const respuesta = await fetch(`${url}/auth/v1/health`, {
      headers: { apikey: anon },
      // El mismo tope que el del rtt: una respuesta mas lenta se iba a
      // descartar igual, asi que no tiene sentido esperarla.
      signal: AbortSignal.timeout(RTT_MAXIMO_MS)
    });
    // ANTES de leer el cuerpo: leerlo tarda, y ese tiempo no es del viaje.
    const t1 = Date.now();

    const cabecera = respuesta.headers.get('date');
    if (cabecera === null) return null;
    if (!respuesta.ok) {
      console.error('[reloj] el servidor de hora contesto', respuesta.status);
      return null;
    }
    if (!(await respuesta.text()).includes('GoTrue')) {
      console.error('[reloj] la respuesta no es de Supabase: no se mide contra ella');
      return null;
    }

    const offsetMs = calcularOffset(t0, Date.parse(cabecera), t1);
    if (offsetMs === null) return null;

    // La marca se escribe en hora del servidor: local menos lo que adelanta.
    // Fecharla con el reloj local seria fechar el diagnostico con el enfermo.
    const medicion: MedicionDelReloj = {
      offsetMs,
      medidoEn: new Date(Date.now() - offsetMs).toISOString()
    };
    guardarMedicion(medicion);
    return medicion;
  } catch (causa) {
    // Sin red no se mide, y no pasa nada: la medicion vieja sigue valiendo.
    console.error('[reloj] no se pudo medir contra el servidor', causa);
    return null;
  }
}

/**
 * Lo que cruza el IPC. Mide UNA vez si nunca se midio en este arranque.
 *
 * Se mide aca y no al conectar la replica a proposito: asi el aviso aparece
 * aunque la sincronizacion no haya podido encenderse, que es precisamente
 * cuando mas conviene saber si el reloj esta bien.
 *
 * Una sola vez por arranque alcanza MIENTRAS EL RELOJ ESTE BIEN. El caso real
 * no es la deriva —un reloj de PC se corre segundos por dia— sino una pila de
 * CMOS muerta, que deja la hora mal desde el arranque y no se mueve despues.
 *
 * PERO SI ESTA CORRIDO SE VUELVE A MEDIR, y esa asimetria es el punto. El
 * aviso le pide a alguien que corrija la hora en Windows; si despues de
 * corregirla el aviso siguiera puesto hasta reiniciar la app, la proxima vez
 * nadie le va a hacer caso. Un reloj que esta bien no se rompe solo, asi que
 * ese lado no necesita reintentos; uno que esta mal se espera que cambie.
 */
export async function estadoDelReloj(): Promise<
  (MedicionDelReloj & { corrido: boolean }) | null
> {
  const previa = medicionActual();
  if (previa === null || estaCorrido(previa.offsetMs)) {
    const url = process.env['SUPABASE_URL'] ?? '';
    const anon = process.env['SUPABASE_ANON_KEY'] ?? '';
    if (url !== '' && anon !== '') await medirElReloj(url, anon);
  }
  const medicion = medicionActual();
  if (medicion === null) return null;
  return { ...medicion, corrido: estaCorrido(medicion.offsetMs) };
}

/**
 * Vacia el cache de proceso para que la proxima consulta vuelva a medir.
 *
 * No borra el archivo: si la medicion nueva falla, la vieja sigue siendo la
 * mejor que hay. La usan los tests, y la va a usar el "medir de nuevo" del
 * panel de Ajustes, que es donde vive el diagnostico (README 5.14).
 */
export function olvidarMedicion(): void {
  enMemoria = null;
}
