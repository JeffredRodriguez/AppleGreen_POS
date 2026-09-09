import { Panel } from '@agk/ui-glass';
import {
  empleadoSchema,
  movimientoDeCajaSchema,
  nombreDelEmpleado,
  rondaDeLaCuentaSchema,
  turnoDeCajaSchema,
  uuidV7
} from '@agk/core';
import type { Denominacion, Empleado, TurnoDeCaja } from '@agk/core';
import { UN_NUMERO, escribir, useConsulta } from '../../shared/datos/index.js';
import { Caja } from './Caja.js';
import type { ResultadoDeCaja } from './Caja.js';
import './caja.css';

/**
 * LA CAJA, ENCHUFADA.
 *
 * La mitad que habla con la réplica. El dibujo entero está en `Caja`, que no
 * sabe de IPC — la misma costura que `Mostrador` y `ListaDeCatalogo`, por la
 * misma razón: poder mirarla en el banco.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL TURNO SE PARTE EN DOS COMPONENTES, y no es estilo.
 *
 * Las consultas de los movimientos y del efectivo llevan el id del turno como
 * parámetro. Sin turno abierto ese id no existe, y un hook no se puede llamar
 * condicionalmente. Con el turno adentro de su propio componente —montado solo
 * cuando hay uno— las tres consultas son incondicionales y nadie tiene que
 * inventar un uuid de relleno para que React no se queje.
 * ────────────────────────────────────────────────────────────────────────────
 */

export interface LaCajaProps {
  /** Ya calculado con el reloj CORREGIDO y el corte de las 5 am (README 5.5). */
  dia: string;
}

export function LaCaja({ dia }: LaCajaProps) {
  const turnos = useConsulta('turnoAbierto', turnoDeCajaSchema);
  const cerrados = useConsulta('turnosCerrados', turnoDeCajaSchema);
  const empleados = useConsulta('empleados', empleadoSchema);
  const huerfanas = useConsulta('huerfanasDelDia', UN_NUMERO, [dia]);
  /* Las cuentas abiertas, para avisar antes de cerrar: despues del cierre esa
     plata ya no tiene por donde entrar (README 5.6). */
  const cuentas = useConsulta('cuentasAbiertas', rondaDeLaCuentaSchema);

  if (turnos.estado === 'cargando') {
    return (
      <div className="caja">
        <Panel>
          <p>Abriendo la caja…</p>
        </Panel>
      </div>
    );
  }

  if (turnos.estado === 'sin-datos') {
    return (
      <div className="caja">
        <Panel>
          <p>{turnos.motivo}</p>
        </Panel>
      </div>
    );
  }

  const equipo = empleados.estado === 'listo' ? empleados.filas : [];
  const quien = comoSeLlama(equipo);
  const losCerrados = cerrados.estado === 'listo' ? cerrados.filas : [];
  /*
   * Las huérfanas se cuentan aunque la consulta falle: cero es lo mismo que
   * "no hay", y un aviso que no se puede leer no puede frenar la apertura de
   * la caja. Lo que NO se hace es inventar un número.
   */
  const sinTurno = huerfanas.estado === 'listo' ? (huerfanas.filas[0] ?? 0) : 0;
  /* Lo mismo que arriba: si la consulta no cargo se avisa de nada en vez de
     inventar una deuda. */
  const deuda =
    cuentas.estado === 'listo' ? cuentas.filas.reduce((suma, c) => suma + c.falta, 0) : 0;

  const turno = turnos.filas[0] ?? null;

  if (turno === null) {
    return (
      <Caja
        turno={null}
        ventasEnEfectivo={0}
        movimientos={[]}
        cerrados={losCerrados}
        empleados={equipo}
        huerfanas={sinTurno}
        deudaSinCobrar={deuda}
        quien={quien}
        alAbrir={abrir}
        alMover={mover}
        alCerrar={cerrar}
      />
    );
  }

  return (
    <ConElTurnoAbierto
      turno={turno}
      dia={dia}
      cerrados={losCerrados}
      empleados={equipo}
      huerfanas={sinTurno}
      deudaSinCobrar={deuda}
      quien={quien}
    />
  );
}

function ConElTurnoAbierto({
  turno,
  dia,
  cerrados,
  empleados,
  huerfanas,
  deudaSinCobrar,
  quien
}: {
  turno: TurnoDeCaja;
  dia: string;
  cerrados: readonly TurnoDeCaja[];
  empleados: readonly Empleado[];
  huerfanas: number;
  deudaSinCobrar: number;
  quien: (id: string) => string;
}) {
  const movimientos = useConsulta('movimientosDelTurno', movimientoDeCajaSchema, [turno.id]);
  /*
   * EL DIA VA COMO PARAMETRO junto al turno: la consulta suma también las
   * huérfanas del mismo día de negocio, que son las que `open_shift` adopta del
   * lado del servidor (README 5.6). Sin eso, una venta cobrada antes de abrir
   * la caja no aparecería acá y quien cuenta el cajón anotaría una diferencia
   * falsa.
   */
  const efectivo = useConsulta('efectivoDelTurno', UN_NUMERO, [turno.id, dia]);

  return (
    <Caja
      turno={turno}
      ventasEnEfectivo={efectivo.estado === 'listo' ? (efectivo.filas[0] ?? 0) : 0}
      movimientos={movimientos.estado === 'listo' ? movimientos.filas : []}
      cerrados={cerrados}
      empleados={empleados}
      huerfanas={huerfanas}
      deudaSinCobrar={deudaSinCobrar}
      quien={quien}
      alAbrir={abrir}
      alMover={mover}
      alCerrar={(monto, desglose, quienCierra) =>
        cerrar(monto, desglose, quienCierra, turno.id)
      }
    />
  );
}

/**
 * EL ID LO GENERA EL CLIENTE Y ES LA CLAVE DE IDEMPOTENCIA (README 5.17).
 *
 * `open_shift` y `add_cash_movement` hacen `on conflict (id) do nothing`: un
 * reintento de la cola con el mismo id no abre un segundo turno ni anota dos
 * veces la misma plata.
 */
function abrir(
  monto: number,
  desglose: Denominacion[],
  quien: string
): Promise<ResultadoDeCaja> {
  return escribir({ nombre: 'abrirTurno', id: uuidV7(), monto, desglose, quien });
}

function mover(
  tipo: 'add' | 'drop',
  monto: number,
  motivo: string
): Promise<ResultadoDeCaja> {
  return escribir({ nombre: 'movimientoDeCaja', id: uuidV7(), tipo, monto, motivo });
}

/**
 * Cerrar NO genera id: el del turno ya existe, y el cierre es un UPDATE sobre
 * esa fila. Sin turno abierto no hay nada que cerrar — el caso existe porque la
 * pantalla cerrada comparte las tres acciones.
 */
function cerrar(
  monto: number,
  desglose: Denominacion[],
  quien: string,
  turnoId?: string
): Promise<ResultadoDeCaja> {
  if (turnoId === undefined) {
    return Promise.resolve({ ok: false, motivo: 'No hay ninguna caja abierta.' });
  }
  return escribir({ nombre: 'cerrarTurno', id: turnoId, monto, desglose, quien });
}

/** Una función y no un mapa: quien la usa pregunta por un id, no recorre una lista. */
const comoSeLlama =
  (empleados: readonly Empleado[]) =>
  (id: string): string =>
    nombreDelEmpleado(empleados, id);
