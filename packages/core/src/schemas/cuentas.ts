/**
 * LAS CUENTAS ABIERTAS: lo que se le debe al negocio ahora mismo.
 *
 * Un cliente se sienta, pide, la cocina prepara, come, y paga al irse. Entre
 * que pide y que paga hay una orden REAL —con numero, con ticket y en el
 * tablero— que todavia no tiene la plata.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * NO HAY COLUMNA `abierta`, Y ESO ES LO QUE HACE QUE ESTA LISTA NO MIENTA.
 *
 * Una cuenta abierta es una orden cuyos pagos no llegan a su total. Se
 * pregunta, no se marca. Con una columna, cobrar por otro camino —el servidor,
 * otra caja, un reintento que llego dos veces— dejaria la bandera diciendo
 * "abierta" sobre una orden ya pagada, y nadie se enteraria hasta que alguien
 * cobrara dos veces.
 *
 * Es la misma definicion que `esta_saldada()` del lado del servidor, dicha en
 * SQLite. Una sola idea, escrita en los dos idiomas que hacen falta.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ────────────────────────────────────────────────────────────────────────────
 * UNA CUENTA SON VARIAS ORDENES. CADA UNA ES UNA RONDA.
 *
 * "Don Beto pidio otra cerveza" no reescribe la orden de antes: una orden se
 * escribe completa y no se retoca (README 5.1), y esa ya salio a la cocina,
 * ya tiene su ticket y ya esta en los reportes. Lo que se hace es otra orden
 * apuntando a la primera (`orders.tab_id`), igual que una comanda de
 * restaurante — la mesa acumula rondas, no se tacha la primera.
 *
 * Asi que lo que sale de la base es una fila POR RONDA, y quien las junta es
 * `agruparLasCuentas`, aca abajo. En SQL habria que elegir: o se agrupa y se
 * pierde el detalle —que hace falta para anular una ronda sola y para repartir
 * el cobro entre ellas—, o no se agrupa y la pantalla muestra tres filas de
 * don Beto. Agrupando en una funcion pura se tienen las dos, y se prueba con
 * un `expect`.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { z } from 'zod';
import { numeroVisible } from '../ids.js';
import { idSchema, orderTypeSchema } from './vocabulary.js';
import type { OrderType } from './vocabulary.js';

/** Una orden de una cuenta. Sola, es la cuenta entera. */
export interface RondaDeLaCuenta {
  id: string;
  /**
   * A QUE CUENTA PERTENECE: el id de la PRIMERA orden.
   *
   * En la primera ronda es su propio id —la cuenta ES esa orden, y por eso no
   * hace falta escribirle nada para "ligarla"— y en las demas es el `tab_id`
   * que traen. Sale de `coalesce(tab_id, id)`.
   */
  cuentaId: string;
  /** `K1-042`, ya armado: no hay columna `number` (README 7). */
  numero: string;
  tipo: OrderType;
  /** Sin nombre no hay cuenta que valga: es como se sabe de quien es. */
  cliente: string | null;
  total: number;
  /** Lo que YA entro. Hoy siempre cero —no hay abonos—, pero se lee de la suma. */
  pagado: number;
  /** Lo que falta para saldarla. Es lo que se va a cobrar. */
  falta: number;
  /** ISO-8601 con Z. La edad se calcula contra el reloj de quien mira. */
  creadaEn: string;
}

/*
 * `filaDeRondaSchema` y no `filaDeCuentaSchema` porque ese nombre ya existe en
 * `caja.ts` y ahi "cuenta" es del verbo CONTAR: cuantas ordenes del dia no
 * tienen turno. Dos cosas sin nada que ver con el mismo nombre corto, que en
 * español se prestan a confusion.
 */
export const filaDeRondaSchema = z
  .object({
    id: idSchema,
    cuenta_id: idSchema,
    device_id: z.string(),
    seq: z.number().int(),
    order_type: orderTypeSchema,
    customer_name: z.string().nullable(),
    total: z.number().int(),
    pagado: z.number().int(),
    created_at: z.string()
  })
  .transform(
    (f): RondaDeLaCuenta => ({
      id: f.id,
      cuentaId: f.cuenta_id,
      numero: numeroVisible(f.device_id, f.seq),
      tipo: f.order_type,
      cliente: f.customer_name,
      total: f.total,
      pagado: f.pagado,
      falta: f.total - f.pagado,
      creadaEn: f.created_at
    })
  );

/**
 * LA MISMA RONDA, YA EN DOMINIO.
 *
 * El puente valida dos veces la misma fila, una en cada proceso, y el segundo
 * no puede usar un schema con `transform`: espera `{ device_id, seq }` y le
 * llega `{ numero }`. Ver la nota larga de `ordenDelTableroSchema` — el
 * tablero de ordenes estuvo vacio desde F4 por exactamente esto.
 */
export const rondaDeLaCuentaSchema: z.ZodType<RondaDeLaCuenta, RondaDeLaCuenta> = z.object({
  id: idSchema,
  cuentaId: idSchema,
  numero: z.string(),
  tipo: orderTypeSchema,
  cliente: z.string().nullable(),
  total: z.number().int(),
  pagado: z.number().int(),
  falta: z.number().int(),
  creadaEn: z.string()
});

/** Una cuenta: una o mas rondas de la misma mesa. */
export interface CuentaAbierta {
  /** El id de la primera orden. Es la identidad de la cuenta. */
  id: string;
  /** El numero de la ronda mas vieja que sigue viva. Es con el que se busca. */
  numero: string;
  tipo: OrderType;
  cliente: string | null;
  /** La suma de las rondas. */
  total: number;
  pagado: number;
  falta: number;
  /** Cuando empezo la cuenta, no la ultima ronda: es la edad que importa. */
  creadaEn: string;
  /** De la mas vieja a la mas nueva, que es el orden en que se pidieron. */
  rondas: RondaDeLaCuenta[];
}

/**
 * LAS RONDAS, JUNTADAS POR CUENTA.
 *
 * Entra la lista de la base —una fila por orden, de la mas vieja a la mas
 * nueva— y sale una cuenta por mesa. Pura: se prueba sin base y sin React.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * TRES DECISIONES, Y LAS TRES SE VEN CUANDO UNA RONDA SE ANULA.
 *
 * 1. LA CABECERA ES LA RONDA MAS VIEJA QUE SIGUE VIVA, no la primera que
 *    existio. Anulada la primera, la lista ya no la trae —las anuladas no son
 *    cuentas abiertas— y la cuenta tiene que seguir teniendo un numero con el
 *    que buscarla. El `cuentaId` NO cambia: sigue apuntando a la orden
 *    anulada, que es lo correcto porque es lo que las otras rondas tienen
 *    escrito y nada se reescribe.
 *
 * 2. EL NOMBRE ES EL PRIMERO QUE HAYA. Las rondas siguientes pueden venir sin
 *    nombre —quien las tomo ya sabia de quien era la mesa— y una cuenta sin
 *    nombre no se puede ir a cobrar. Se busca en todas y gana la mas vieja que
 *    tenga uno.
 *
 * 3. EL ORDEN DE LAS CUENTAS ES EL DE SU PRIMERA RONDA VIVA. Lo mas viejo
 *    primero, igual que la consulta: lo que urge es la cuenta que lleva mas
 *    rato sin cobrarse, y una ronda nueva no la hace menos urgente.
 * ────────────────────────────────────────────────────────────────────────────
 */
export function agruparLasCuentas(rondas: readonly RondaDeLaCuenta[]): CuentaAbierta[] {
  const porCuenta = new Map<string, RondaDeLaCuenta[]>();

  for (const ronda of rondas) {
    const suyas = porCuenta.get(ronda.cuentaId);
    if (suyas === undefined) porCuenta.set(ronda.cuentaId, [ronda]);
    else suyas.push(ronda);
  }

  return [...porCuenta].map(([id, suyas]) => {
    const cabeza = suyas[0];
    return {
      id,
      numero: cabeza?.numero ?? '',
      tipo: cabeza?.tipo ?? 'dine_in',
      cliente: suyas.find((r) => r.cliente !== null)?.cliente ?? null,
      total: suyas.reduce((s, r) => s + r.total, 0),
      pagado: suyas.reduce((s, r) => s + r.pagado, 0),
      falta: suyas.reduce((s, r) => s + r.falta, 0),
      creadaEn: cabeza?.creadaEn ?? '',
      rondas: suyas
    };
  });
}

/**
 * COMO SE LLAMA UNA CUENTA CUANDO HAY QUE NOMBRARLA EN UNA FRASE.
 *
 * «¿Agregar a la cuenta de Don Beto?» sale solo. Sin nombre habria que
 * escribir «¿Agregar a la cuenta de 38?», que no es castellano y ademas
 * confunde el numero de la orden con un monto — en esa misma pantalla hay
 * cuatro cifras mas.
 *
 * Vive aca y no en la pantalla porque lo usan dos —el mostrador para preguntar
 * y la lista de cuentas para titular— y porque la regla de cual gana (el nombre
 * si lo hay, el numero si no) es la misma que aplica `agruparLasCuentas` al
 * buscar el nombre entre las rondas. Dos copias se desincronizan.
 */
export function comoSeLlamaLaCuenta(cuenta: Pick<CuentaAbierta, 'cliente' | 'numero'>): string {
  return cuenta.cliente ?? `la orden ${cuenta.numero}`;
}
