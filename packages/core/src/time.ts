/**
 * EL DIA DE NEGOCIO.
 *
 * Tres reglas (README 5.5). Todo se guarda en UTC. El dia de negocio NO es el
 * dia calendario: una venta de las 00:30 pertenece al dia anterior, porque el
 * negocio cerro despues de medianoche. Y el reloj de la PC no es confiable,
 * pero eso se resuelve en el main con `clockOffset`, no aca.
 *
 * Una sola funcion, en un solo lugar, con su espejo en SQL. El test de paridad
 * TS <-> SQL es obligatorio: si divergen, los totales del mes se corren de a una
 * venta y nadie lo detecta hasta que el dueño reclama.
 */

/**
 * La zona IANA y no un offset fijo. Costa Rica es UTC-6 sin horario de verano
 * desde 1992, asi que hoy da igual — pero cuesta lo mismo y no nos ata a que
 * eso siga siendo cierto ni a que el negocio siga estando solo aca.
 */
export const BUSINESS_TZ = 'America/Costa_Rica';

/** 05:00 hora local. Antes de esa hora, la venta es del dia anterior. */
export const BUSINESS_DAY_CUTOFF_HOUR = 5;

/**
 * Lee el reloj de pared de Costa Rica para un instante dado.
 *
 * `formatToParts` y no una plantilla de formato: pedir fecha y hora juntas
 * cambia el orden y los separadores segun el locale, y ese es justo el tipo de
 * detalle que funciona en la maquina del que lo escribio.
 *
 * `hourCycle: 'h23'` porque con `hour12: false` algunas versiones de ICU
 * devuelven '24' para la medianoche en vez de '00'. Un 24 pasaria el corte y
 * mandaria las ventas de medianoche al dia que no es.
 */
const RELOJ_LOCAL = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

const dosDigitos = (n: number): string => String(n).padStart(2, '0');

/** El reloj de pared del negocio, leido de una vez. */
export interface RelojDelNegocio {
  anio: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  /** 0 = domingo, como `getDay()`. "Solo martes" es 2. */
  diaDeLaSemana: number;
  /** 'HH:MM' con ceros adelante, para comparar franjas como texto. */
  hhmm: string;
}

/**
 * QUE HORA ES EN EL NEGOCIO.
 *
 * Existe con nombre propio desde F5, cuando el motor de promociones necesito
 * preguntar dos cosas que `businessDayOf` ya sabia y no decia: que dia de la
 * semana es y que hora del reloj de pared. "20% en bebidas los martes de 2 a 5"
 * evaluado contra UTC corre seis horas: a las 8 de la noche de un lunes en
 * Bagaces ya es martes en Londres, y la promo se activaria un dia antes.
 *
 * El dia de la semana se calcula desde la fecha LOCAL ya resuelta, no desde el
 * instante: `getDay()` sobre el `Date` daria el dia de la zona de la maquina.
 */
export function relojDelNegocio(instant: Date): RelojDelNegocio {
  if (Number.isNaN(instant.getTime())) {
    throw new RangeError('relojDelNegocio recibio una fecha invalida');
  }

  const partes = RELOJ_LOCAL.formatToParts(instant);
  const leer = (tipo: Intl.DateTimeFormatPartTypes): number => {
    const parte = partes.find((p) => p.type === tipo);
    if (parte === undefined) throw new Error(`Intl no devolvio '${tipo}' para ${BUSINESS_TZ}`);
    return Number(parte.value);
  };

  const anio = leer('year');
  const mes = leer('month');
  const dia = leer('day');
  const hora = leer('hour');
  const minuto = leer('minute');

  return {
    anio,
    mes,
    dia,
    hora,
    minuto,
    // Date.UTC con la fecha local y sin hora: no la puede mover ningun offset.
    diaDeLaSemana: new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay(),
    hhmm: `${dosDigitos(hora)}:${dosDigitos(minuto)}`
  };
}

/**
 * El dia de negocio al que pertenece un instante, como 'YYYY-MM-DD'.
 *
 * Es lo que se materializa en `Order.business_day` — no se calcula al vuelo en
 * cada consulta, porque recalcular la zona horaria por fila es lento y da lugar
 * a que dos consultas discrepen (README 7).
 */
export function businessDayOf(instant: Date): string {
  if (Number.isNaN(instant.getTime())) {
    throw new RangeError('businessDayOf recibio una fecha invalida');
  }

  const { anio, mes, dia, hora } = relojDelNegocio(instant);

  // >= y no >: a las 05:00:00 en punto la venta ya es del dia nuevo. Un `<` de
  // mas aca mueve todas las ventas de las cinco de la mañana al dia anterior.
  if (hora >= BUSINESS_DAY_CUTOFF_HOUR) {
    return `${anio}-${dosDigitos(mes)}-${dosDigitos(dia)}`;
  }

  // Retroceder un dia en el CALENDARIO, no restando 24 horas al instante.
  // Date.UTC hace la aritmetica de meses, años y bisiestos por nosotros, y al
  // ser una fecha sin hora no la puede mover ningun cambio de offset.
  const anterior = new Date(Date.UTC(anio, mes - 1, dia));
  anterior.setUTCDate(anterior.getUTCDate() - 1);

  return `${anterior.getUTCFullYear()}-${dosDigitos(anterior.getUTCMonth() + 1)}-${dosDigitos(anterior.getUTCDate())}`;
}
