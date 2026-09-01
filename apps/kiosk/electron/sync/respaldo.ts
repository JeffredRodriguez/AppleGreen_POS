/**
 * EL RESPALDO NOCTURNO — README 5.18.
 *
 * > `db.backup()` cada noche a `userData/backups/`, se conservan siete, y se
 * > copia una a la carpeta de OneDrive del negocio. Es una copia consistente en
 * > caliente, sin detener la app.
 *
 * POR QUE LA COPIA FUERA DE LA MAQUINA, que es lo que de verdad justifica todo
 * esto: Supabase respalda el servidor, pero solo tiene lo que ya se sincronizo.
 * Si el disco muere con la cola llena, esas ventas solo existen en ese disco.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * SE USA `VACUUM INTO` Y NO `db.backup()`.
 *
 * `backup()` es de better-sqlite3 y el SDK de PowerSync no lo expone. `VACUUM
 * INTO` es una sola sentencia de SQLite que escribe una copia CONSISTENTE del
 * archivo sin detener la base, que es exactamente lo que el README pide, y
 * ademas sale compactada. Verificado a traves del SDK antes de escribir esto.
 *
 * Se copia la base ENTERA, con `ps_crud` adentro. No es un detalle: la cola
 * pendiente es justo lo que el servidor todavia no tiene, o sea lo unico que
 * este respaldo puede salvar y ningun otro.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { copyFileSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** Los siete del README. Una semana: alcanza para notar y volver atras. */
export const CUANTOS_SE_GUARDAN = 7;

/**
 * El nombre lleva el dia de negocio, no la hora.
 *
 * Uno por dia y no uno por corrida: la app puede abrirse y cerrarse diez veces
 * en un dia, y diez copias del mismo dia gastan disco sin agregar nada. El
 * mismo nombre se sobreescribe, que ademas hace la operacion idempotente.
 */
export function nombreDelRespaldo(dia: string): string {
  return `replica-${dia}.db`;
}

/**
 * Solo lo que ESTE codigo escribio. Un patron laxo aca es la diferencia entre
 * limpiar respaldos viejos y borrar lo que alguien dejo en la carpeta.
 */
const ES_RESPALDO = /^replica-\d{4}-\d{2}-\d{2}\.db$/;

/**
 * Cuales sobran. Pura, para poder probar el borrado sin borrar nada.
 *
 * Ordena por nombre y no por fecha del archivo: el nombre lleva la fecha ISO,
 * que ordena cronologicamente sola. La fecha del sistema de archivos cambia con
 * una copia o una restauracion, y entonces se borraria el respaldo equivocado.
 */
export function cualesSobran(
  archivos: readonly string[],
  cuantos: number = CUANTOS_SE_GUARDAN
): string[] {
  const respaldos = archivos.filter((a) => ES_RESPALDO.test(a)).sort();
  return respaldos.slice(0, Math.max(0, respaldos.length - cuantos));
}

export interface ResultadoRespaldo {
  ok: boolean;
  /** Donde quedo la copia local. */
  archivo?: string;
  /** Donde quedo la copia de afuera, si habia a donde. */
  espejo?: string;
  /** Cuantos respaldos viejos se borraron. */
  borrados?: number;
  motivo?: string;
}

/** Lo minimo que hace falta de la base: correr una sentencia. */
export interface BaseQueSeRespalda {
  execute: (sql: string) => Promise<unknown>;
}

/**
 * La carpeta de afuera. `null` si no hay ninguna, que es un estado legitimo:
 * una PC sin OneDrive respalda igual, solo que sin copia externa.
 *
 * Se puede fijar a mano con RESPALDO_ESPEJO. En Windows, si no, se usa la
 * carpeta de OneDrive de la cuenta, que es la que el negocio ya sincroniza.
 */
export function carpetaEspejo(): string | null {
  const aMano = process.env['RESPALDO_ESPEJO'] ?? '';
  if (aMano !== '') return aMano;

  const oneDrive = process.env['OneDrive'] ?? '';
  if (oneDrive === '') return null;
  return join(oneDrive, 'Apple Green', 'respaldos');
}

/**
 * Una copia consistente, en caliente, con su rotacion.
 *
 * NUNCA LANZA. Un respaldo que falla no puede tumbar la app ni la venta que se
 * este cobrando: se devuelve el motivo y queda en el log, que es de donde lo
 * saca el zip de diagnostico (README 5.14).
 */
export async function respaldar(
  base: BaseQueSeRespalda,
  carpeta: string,
  dia: string,
  espejo: string | null = carpetaEspejo()
): Promise<ResultadoRespaldo> {
  try {
    mkdirSync(carpeta, { recursive: true });

    const destino = join(carpeta, nombreDelRespaldo(dia));
    // Se escribe con otro nombre y se renombra al final. `VACUUM INTO` falla si
    // el destino existe, y ademas un corte a media copia dejaria un archivo con
    // nombre de respaldo que no es un respaldo — el peor archivo posible en una
    // carpeta a la que alguien va a acudir un dia malo.
    const enProceso = `${destino}.parcial`;
    rmSync(enProceso, { force: true });

    // El nombre va inline y no como parametro: SQLite no acepta un placeholder
    // en VACUUM INTO. Por eso `dia` viene de businessDayOf y no del usuario, y
    // el nombre se arma con una plantilla fija.
    await base.execute(`VACUUM INTO '${enProceso.replace(/'/g, "''")}'`);

    rmSync(destino, { force: true });
    renameSync(enProceso, destino);

    // --- La rotacion ------------------------------------------------------
    const sobran = cualesSobran(readdirSync(carpeta));
    for (const viejo of sobran) rmSync(join(carpeta, viejo), { force: true });

    // --- Y la copia de afuera ---------------------------------------------
    let dondeElEspejo: string | undefined;
    if (espejo !== null) {
      try {
        mkdirSync(espejo, { recursive: true });
        const alla = join(espejo, nombreDelRespaldo(dia));
        copyFileSync(destino, alla);
        // Afuera se guarda UNA sola, la de hoy. La carpeta del negocio no es
        // un archivo historico; es el bote salvavidas si el disco muere.
        for (const otro of readdirSync(espejo)) {
          if (ES_RESPALDO.test(otro) && otro !== nombreDelRespaldo(dia)) {
            rmSync(join(espejo, otro), { force: true });
          }
        }
        dondeElEspejo = alla;
      } catch (causa) {
        // La copia de afuera puede fallar sola —OneDrive pausado, disco lleno,
        // permisos— y eso NO invalida el respaldo local, que es el que importa.
        console.error('[respaldo] no se pudo copiar afuera', causa);
      }
    }

    return {
      ok: true,
      archivo: destino,
      borrados: sobran.length,
      ...(dondeElEspejo === undefined ? {} : { espejo: dondeElEspejo })
    };
  } catch (causa) {
    console.error('[respaldo] no se pudo respaldar', causa);
    return { ok: false, motivo: String(causa) };
  }
}
