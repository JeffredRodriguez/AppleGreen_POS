import { Boton, Cifra } from '@agk/ui-glass';
import { formatearColones } from '@agk/core';
import type { Denominacion, TurnoDeCaja } from '@agk/core';
import { Dialogo } from '../../shared/ui/index.js';
import { cuantoDuro } from './turno.js';

/**
 * UN CIERRE, ABIERTO.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LA LISTA CONTESTA "¿CUADRÓ?"; ESTO CONTESTA "¿POR QUÉ NO?".
 *
 * En la lista, un cierre son cuatro datos y ninguno explica nada: la fecha, un
 * nombre, "faltó ¢2 300" y el monto. Cuando algo no cuadra hay que ir a
 * preguntarle a alguien que ya se fue a la casa.
 *
 * Acá está todo lo que la fila ya traía y la lista no mostraba: a qué hora se
 * abrió y a qué hora se cerró, cuánto duró el turno, quién hizo cada cosa, y
 * los tres sumandos de lo que debería haber —apertura, ventas en efectivo,
 * entradas y salidas—. Con eso, "faltan ¢2 300" deja de ser un veredicto y pasa
 * a ser una cuenta que se puede seguir.
 *
 * Y EL DESGLOSE, que es lo único que permite encontrar DÓNDE estuvo el error:
 * "anoté seis de mil y había cinco". Si se cerró escribiendo el monto no hay
 * ninguno, y eso también se dice — el hueco es un dato.
 * ────────────────────────────────────────────────────────────────────────────
 */

export interface DetalleDelCierreProps {
  turno: TurnoDeCaja;
  quien: (empleadoId: string) => string;
  alCerrar: () => void;
}

export function DetalleDelCierre({ turno, quien, alCerrar }: DetalleDelCierreProps) {
  const duro = cuantoDuro(turno.abiertoEn, turno.cerradoEn);
  const d = turno.diferencia;

  return (
    <Dialogo
      titulo={`Cierre del ${diaLargo(turno.cerradoEn)}`}
      tamano="ancho"
      alCerrar={alCerrar}
      acciones={
        <Boton variante="normal" autoFocus onClick={alCerrar}>
          Listo
        </Boton>
      }
    >
      <div className="cierre-detalle">
        {/* LAS DOS PUNTAS DEL TURNO, una al lado de la otra: es la primera
            pregunta que se hace sobre un cierre viejo. */}
        <div className="cierre-puntas">
          <Punta
            que="Se abrió"
            cuando={horaLarga(turno.abiertoEn)}
            nombre={quien(turno.abiertoPor)}
            monto={turno.apertura}
            rotulo="Con"
          />
          <Punta
            que="Se cerró"
            cuando={horaLarga(turno.cerradoEn)}
            nombre={turno.cerradoPor === null ? null : quien(turno.cerradoPor)}
            monto={turno.contado}
            rotulo="Contado"
          />
        </div>

        {duro === null ? null : <p className="cierre-duro">El turno duró {duro}.</p>}

        {/* LOS TRES SUMANDOS. Un total sin sus partes obliga a creerle; con las
            partes, la diferencia se puede buscar. Son los que calculó el
            SERVIDOR al cerrar, no los de esta PC. */}
        <dl className="cierre-cuentas">
          <Renglon que="Apertura" cuanto={turno.apertura} />
          <Renglon que="Ventas en efectivo" cuanto={turno.ventasEnEfectivo} />
          <Renglon que="Entradas y salidas" cuanto={turno.movimientos} conSigno />
          <Renglon que="Debería haber" cuanto={turno.esperado} />
          <Renglon que="Se contó" cuanto={turno.contado} />
        </dl>

        {/* EL VEREDICTO. `difference` es nula mientras el cierre no subió: la
            calcula el servidor, y hasta entonces se dice eso y no un cero, que
            se leería como "cuadró". */}
        <div className="cierre-veredicto" data-como={como(d)}>
          {d === null ? (
            <span>Todavía no subió: el arqueo lo calcula el servidor.</span>
          ) : d === 0 ? (
            <span>Cuadró exacto.</span>
          ) : (
            <>
              <span>{d > 0 ? 'Sobró' : 'Faltó'}</span>
              <Cifra tamano="total">{formatearColones(Math.abs(d))}</Cifra>
            </>
          )}
        </div>

        <Desglose que="Cómo se contó al cerrar" desglose={turno.desgloseDeCierre} />
        <Desglose que="Cómo se contó al abrir" desglose={turno.desgloseDeApertura} />
      </div>
    </Dialogo>
  );
}

/** Una punta del turno: cuándo, quién y con cuánto. */
function Punta({
  que,
  cuando,
  nombre,
  monto,
  rotulo
}: {
  que: string;
  cuando: string;
  nombre: string | null;
  monto: number | null;
  rotulo: string;
}) {
  return (
    <div className="cierre-punta">
      <span className="cierre-punta-que">{que}</span>
      <span className="cierre-punta-cuando">{cuando}</span>
      {/* Sin firma es un dato, no un hueco: pasa con los turnos de antes de que
          la pantalla preguntara quién lo hacía. */}
      <span className="cierre-punta-quien">{nombre ?? 'sin firma'}</span>
      <span className="cierre-punta-monto">
        {rotulo} <Cifra tamano="tenue">{formatearColones(monto ?? 0)}</Cifra>
      </span>
    </div>
  );
}

function Renglon({
  que,
  cuanto,
  conSigno = false
}: {
  que: string;
  cuanto: number | null;
  conSigno?: boolean;
}) {
  return (
    <div>
      <dt>{que}</dt>
      <dd>
        {cuanto === null ? (
          '—'
        ) : (
          <Cifra tamano="tenue">
            {conSigno && cuanto < 0 ? '−' : ''}
            {formatearColones(Math.abs(cuanto))}
          </Cifra>
        )}
      </dd>
    </div>
  );
}

/**
 * EL DESGLOSE GUARDADO, si lo hay.
 *
 * Cuando se cerró escribiendo el monto no hay ninguno, y decirlo importa: es la
 * diferencia entre "no se anotó" y "no se puede saber". Un panel vacío se lee
 * como lo segundo.
 */
function Desglose({ que, desglose }: { que: string; desglose: readonly Denominacion[] }) {
  const conAlgo = desglose.filter((d) => d.cantidad > 0);

  return (
    <section className="cierre-desglose">
      <h4>{que}</h4>
      {conAlgo.length === 0 ? (
        <p className="cierre-sin-desglose">
          Se escribió el monto, sin contar billete por billete.
        </p>
      ) : (
        <ul>
          {conAlgo.map((d) => (
            <li key={d.valor}>
              <span>
                {d.cantidad} × {formatearColones(d.valor)}
              </span>
              <Cifra tamano="tenue">{formatearColones(d.valor * d.cantidad)}</Cifra>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Para el `data-como` del veredicto. `sin-subir` no es ni bueno ni malo. */
const como = (d: number | null): string =>
  d === null ? 'sin-subir' : d === 0 ? 'cuadra' : d > 0 ? 'sobra' : 'falta';

/** "lunes 9 de setiembre". Es un cierre viejo: el día importa entero. */
function diaLargo(instante: string | null): string {
  if (instante === null) return '—';
  const cuando = new Date(instante);
  if (Number.isNaN(cuando.getTime())) return '—';
  return cuando.toLocaleDateString('es-CR', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** "9 sept, 21:14". Acá sí va el día: los dos extremos pueden caer en días distintos. */
function horaLarga(instante: string | null): string {
  if (instante === null) return '—';
  const cuando = new Date(instante);
  if (Number.isNaN(cuando.getTime())) return '—';
  const dia = cuando.toLocaleDateString('es-CR', { day: 'numeric', month: 'short' });
  const hora = cuando.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' });
  return `${dia}, ${hora}`;
}

