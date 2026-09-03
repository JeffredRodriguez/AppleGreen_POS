import { Panel } from '@agk/ui-glass';
import {
  filaDeCuentaSchema,
  filaDeEmpleadoSchema,
  filaDeMovimientoSchema,
  filaDeSumaSchema,
  filaDeTurnoSchema,
  nombreDelEmpleado,
  uuidV7
} from '@agk/core';
import type { Denominacion, Empleado, TurnoDeCaja } from '@agk/core';
import { escribir, useConsulta } from '../../shared/datos/index.js';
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
  const turnos = useConsulta('turnoAbierto', filaDeTurnoSchema);
  const cerrados = useConsulta('turnosCerrados', filaDeTurnoSchema);
  const empleados = useConsulta('empleados', filaDeEmpleadoSchema);
  const huerfanas = useConsulta('huerfanasDelDia', filaDeCuentaSchema, [dia]);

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

  const quien = comoSeLlama(empleados.estado === 'listo' ? empleados.filas : []);
  const losCerrados = cerrados.estado === 'listo' ? cerrados.filas : [];
  /*
   * Las huérfanas se cuentan aunque la consulta falle: cero es lo mismo que
   * "no hay", y un aviso que no se puede leer no puede frenar la apertura de
   * la caja. Lo que NO se hace es inventar un número.
   */
  const sinTurno = huerfanas.estado === 'listo' ? (huerfanas.filas[0] ?? 0) : 0;

  const turno = turnos.filas[0] ?? null;

  if (turno === null) {
    return (
      <Caja
        turno={null}
        ventasEnEfectivo={0}
        movimientos={[]}
        cerrados={losCerrados}
        huerfanas={sinTurno}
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
      huerfanas={sinTurno}
      quien={quien}
    />
  );
}

function ConElTurnoAbierto({
  turno,
  dia,
  cerrados,
  huerfanas,
  quien
}: {
  turno: TurnoDeCaja;
  dia: string;
  cerrados: readonly TurnoDeCaja[];
  huerfanas: number;
  quien: (id: string) => string;
}) {
  const movimientos = useConsulta('movimientosDelTurno', filaDeMovimientoSchema, [turno.id]);
  /*
   * EL DIA VA COMO PARAMETRO junto al turno: la consulta suma también las
   * huérfanas del mismo día de negocio, que son las que `open_shift` adopta del
   * lado del servidor (README 5.6). Sin eso, una venta cobrada antes de abrir
   * la caja no aparecería acá y quien cuenta el cajón anotaría una diferencia
   * falsa.
   */
  const efectivo = useConsulta('efectivoDelTurno', filaDeSumaSchema, [turno.id, dia]);

  return (
    <Caja
      turno={turno}
      ventasEnEfectivo={efectivo.estado === 'listo' ? (efectivo.filas[0] ?? 0) : 0}
      movimientos={movimientos.estado === 'listo' ? movimientos.filas : []}
      cerrados={cerrados}
      huerfanas={huerfanas}
      quien={quien}
      alAbrir={abrir}
      alMover={mover}
      alCerrar={(desglose) => cerrar(desglose, turno.id)}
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
function abrir(desglose: Denominacion[]): Promise<ResultadoDeCaja> {
  return escribir({ nombre: 'abrirTurno', id: uuidV7(), desglose });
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
function cerrar(desglose: Denominacion[], turnoId?: string): Promise<ResultadoDeCaja> {
  if (turnoId === undefined) {
    return Promise.resolve({ ok: false, motivo: 'No hay ninguna caja abierta.' });
  }
  return escribir({ nombre: 'cerrarTurno', id: turnoId, desglose });
}

/** Una función y no un mapa: quien la usa pregunta por un id, no recorre una lista. */
const comoSeLlama =
  (empleados: readonly Empleado[]) =>
  (id: string): string =>
    nombreDelEmpleado(empleados, id);
