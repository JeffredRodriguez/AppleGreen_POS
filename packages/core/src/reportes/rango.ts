/**
 * EL RANGO DE UN REPORTE, EN DIAS DE NEGOCIO.
 *
 * Todo lo que se cuenta se cuenta por `business_day` y NUNCA por fecha de
 * calendario. Es la regla del README 5.5 llevada a su consecuencia: una venta
 * de las 00:30 del miercoles pertenece al martes, y un reporte que la ponga en
 * el miercoles no cuadra con el arqueo del turno que la cobro.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE ESTO ES ARITMETICA DE TEXTO Y NO DE `Date`.
 *
 * Un dia de negocio YA es una fecha resuelta —'2026-09-02', sin hora y sin
 * zona—, asi que restarle dias no necesita saber nada de husos horarios ni de
 * horarios de verano. Convertirlo a `Date` para restar 24 horas es como se
 * pierde un dia dos veces al año en los paises que si cambian la hora, y
 * ademas reintroduce la zona local de la maquina en un dato que ya no la
 * tiene.
 *
 * `Date.UTC` se usa solo como calculadora de calendario: meses, años y
 * bisiestos. Nunca como instante.
 * ────────────────────────────────────────────────────────────────────────────
 */

/** Un rango de dias de negocio. Los dos extremos ENTRAN. */
export interface Rango {
  desde: string;
  hasta: string;
}

/**
 * Los recortes que se ofrecen.
 *
 * 'sieteDias' y no "esta semana" a proposito: "esta semana" significa cosas
 * distintas segun quien pregunte —¿desde el lunes? ¿desde el domingo?— y la
 * respuesta correcta depende de una convencion que nadie acordó. Siete dias
 * hacia atras no tiene ambigüedad y contesta la pregunta que de verdad se hace:
 * "¿cómo venimos?".
 */
export const RECORTES = ['hoy', 'ayer', 'sieteDias', 'mes'] as const;
export type Recorte = (typeof RECORTES)[number];

const ES_DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Si el texto tiene forma de dia de negocio. */
export const esDia = (dia: string): boolean => ES_DIA.test(dia);

const dosDigitos = (n: number): string => String(n).padStart(2, '0');

const comoTexto = (d: Date): string =>
  `${String(d.getUTCFullYear())}-${dosDigitos(d.getUTCMonth() + 1)}-${dosDigitos(d.getUTCDate())}`;

/** El dia como calculadora de calendario. Nunca como instante. */
function comoFecha(dia: string): Date {
  const [a, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(a ?? 1970, (m ?? 1) - 1, d ?? 1));
}

/** Correr un dia de negocio hacia atras o hacia adelante. */
export function correr(dia: string, dias: number): string {
  const fecha = comoFecha(dia);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return comoTexto(fecha);
}

/** El primer dia del mes al que pertenece un dia de negocio. */
export const primeroDelMes = (dia: string): string => `${dia.slice(0, 7)}-01`;

/**
 * El rango de un recorte, contado desde HOY.
 *
 * `hoy` se pasa desde afuera —es el dia de negocio calculado con el reloj
 * CORREGIDO— y no se saca de `new Date()` acá: en una PC con la hora corrida,
 * un reporte "de hoy" traeria las ventas de ayer sin decir nada.
 */
export function rangoDe(recorte: Recorte, hoy: string): Rango {
  switch (recorte) {
    case 'hoy':
      return { desde: hoy, hasta: hoy };
    case 'ayer': {
      const ayer = correr(hoy, -1);
      return { desde: ayer, hasta: ayer };
    }
    case 'sieteDias':
      // Seis hacia atras MAS hoy son siete dias. Restar siete da ocho.
      return { desde: correr(hoy, -6), hasta: hoy };
    case 'mes':
      return { desde: primeroDelMes(hoy), hasta: hoy };
  }
}

/**
 * EL MISMO RANGO, PERO EL ANTERIOR.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * SIN ESTO, UN TOTAL NO SIGNIFICA NADA.
 *
 * "₡763 300 en siete dias" no contesta la pregunta que alguien tiene cuando
 * abre un reporte, que es si eso esta bien o mal. La contesta al lado del
 * numero de los siete dias anteriores, y no hay ningun otro dato de esta
 * pantalla que la conteste.
 *
 * Son los MISMOS DIAS hacia atras, pegados: para 'hoy', ayer; para siete dias,
 * los siete de antes; para un mes empezado el dia 12, los 12 dias anteriores.
 * Esa ultima parte se dice con todas las letras en la pantalla —"los 12 dias
 * anteriores"— porque comparar 12 dias contra un mes entero seria mentir, y
 * comparar contra el mes pasado completo tampoco es lo que se pregunta.
 * ────────────────────────────────────────────────────────────────────────────
 */
export function rangoAnterior(rango: Rango): Rango | null {
  const dias = cuantosDias(rango);
  if (dias === 0) return null;
  return { desde: correr(rango.desde, -dias), hasta: correr(rango.desde, -1) };
}

/** Como se dice cada recorte. */
export const COMO_SE_DICE_EL_RECORTE: Readonly<Record<Recorte, string>> = {
  hoy: 'Hoy',
  ayer: 'Ayer',
  sieteDias: 'Últimos 7 días',
  mes: 'Este mes'
};

/** Si un rango se puede consultar: dos dias con forma, y en orden. */
export function esRangoValido(rango: Rango): boolean {
  return esDia(rango.desde) && esDia(rango.hasta) && rango.desde <= rango.hasta;
}

/** Cuantos dias abarca, contando los dos extremos. */
export function cuantosDias(rango: Rango): number {
  if (!esRangoValido(rango)) return 0;
  const ms = comoFecha(rango.hasta).getTime() - comoFecha(rango.desde).getTime();
  return Math.round(ms / 86_400_000) + 1;
}

/**
 * TODOS LOS DIAS DEL RANGO, incluidos los que no vendieron nada.
 *
 * Es lo que convierte una lista de dias con ventas en una serie. Un martes sin
 * ventas que no aparece no se lee como "cerramos": se lee como que el reporte
 * se saltó una fila, y peor, la comparacion con el dia de al lado queda contra
 * un dia que no es el anterior.
 *
 * El tope de 400 no es una optimizacion: es lo que impide que un rango escrito
 * con un año mal tecleado —'2026' contra '2926'— arme un arreglo de trescientos
 * mil elementos y congele la pantalla.
 */
export const DIAS_MAXIMOS = 400;

export function diasDelRango(rango: Rango): string[] {
  if (!esRangoValido(rango)) return [];
  const dias: string[] = [];
  let dia = rango.desde;
  while (dia <= rango.hasta && dias.length < DIAS_MAXIMOS) {
    dias.push(dia);
    dia = correr(dia, 1);
  }
  return dias;
}

/**
 * Una serie con TODOS los dias, rellenando con cero los que no vinieron.
 *
 * `valores` es lo que devolvio la base: solo los dias que tuvieron algo. Lo que
 * sale tiene un renglon por dia del rango, en orden.
 */
export function serieCompleta<T extends { dia: string }>(
  rango: Rango,
  valores: readonly T[],
  vacio: (dia: string) => T
): T[] {
  const porDia = new Map(valores.map((v) => [v.dia, v]));
  return diasDelRango(rango).map((dia) => porDia.get(dia) ?? vacio(dia));
}

/** Como se lee un rango: "2 de septiembre" o "del 1 al 7 de septiembre". */
export function comoSeLeeElRango(rango: Rango): string {
  if (!esRangoValido(rango)) return '—';
  if (rango.desde === rango.hasta) return comoSeLeeElDia(rango.desde);
  return `del ${comoSeLeeElDia(rango.desde)} al ${comoSeLeeElDia(rango.hasta)}`;
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre'
];

/**
 * 'YYYY-MM-DD' leido como se dice.
 *
 * Se arma a mano y no con `toLocaleDateString`: ese recibe un `Date`, o sea un
 * INSTANTE, y lo formatea en la zona de la maquina — '2026-09-02' interpretado
 * como medianoche UTC se lee "1 de septiembre" en Costa Rica. Un dia de negocio
 * no tiene hora, y meterlo en un `Date` para mostrarlo es como se corre un dia
 * entero en la pantalla del reporte.
 */
export function comoSeLeeElDia(dia: string): string {
  if (!esDia(dia)) return '—';
  const mes = MESES[Number(dia.slice(5, 7)) - 1] ?? '';
  return `${String(Number(dia.slice(8, 10)))} de ${mes}`;
}

const DIAS_DE_LA_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/**
 * Que dia de la semana cayo, en tres letras.
 *
 * Es para la forma de una semana dibujada: sobre siete columnas, "lun mar mié"
 * dice de un vistazo que el valle es el martes y el pico el sábado, y eso con
 * los numeros del mes no se lee.
 *
 * `Date.UTC` como calculadora de calendario, igual que el resto del archivo:
 * un dia de negocio no tiene hora, y meterlo en la zona local lo corre uno.
 */
export function queDiaCayo(dia: string): string {
  if (!esDia(dia)) return '';
  return DIAS_DE_LA_SEMANA[comoFecha(dia).getUTCDay()] ?? '';
}
