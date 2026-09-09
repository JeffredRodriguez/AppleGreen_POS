import { useState } from 'react';
import { Boton, Campo, Cifra, Estado, Panel } from '@agk/ui-glass';
import { formatearColones } from '@agk/core';
import type {
  Colones,
  Denominacion,
  Empleado,
  MovimientoDeCaja,
  TurnoDeCaja
} from '@agk/core';
import { QuienLoHizo } from '../../shared/ui/index.js';
import { ContarElCajon } from './ContarElCajon.js';
import { DetalleDelCierre } from './DetalleDelCierre.js';
import {
  MOTIVOS_DE_SIEMPRE,
  MOVIMIENTOS_A_MANO,
  arqueo,
  comoSeLee,
  conteoEnBlanco,
  esDeUnaAnulacion,
  loContado,
  resumenDelTurno,
  yaDijoAlgo
} from './turno.js';
import type { ElConteo } from './turno.js';

/**
 * LA CAJA: abrir, mover plata, cerrar.
 *
 * No sabe de IPC ni de la réplica: recibe el turno y devuelve tres acciones.
 * La misma costura que `Mostrador` y `ListaDeCatalogo`, por la misma razón —
 * poder mirarla en el banco sin levantar Electron.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL NÚMERO GRANDE ES "DEBERÍA HABER", NO "SE VENDIÓ".
 *
 * Lo que esta pantalla contesta es una sola pregunta, y es física: **cuánta
 * plata tiene que haber en ese cajón ahora mismo**. Las ventas del día son otra
 * pantalla (Reportes) y otra pregunta. Mezclarlas es exactamente el "la caja no
 * cuadra con el reporte" del README 5.6: caja agrupa por TURNO, ventas agrupan
 * por DÍA DE NEGOCIO, y no son el mismo recorte.
 *
 * Debajo del número van los tres sumandos, siempre visibles. Un total sin sus
 * partes obliga a creerle; con las partes, quien cuenta puede encontrar dónde
 * está la diferencia sin llamar a nadie.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * LA DIFERENCIA NO APARECE HASTA QUE SE CUENTA ALGO. Cero contado sobre
 * ¢187 400 esperados no es "faltan ¢187 400": es que todavía no empezó. Una
 * alarma que se enciende sola y se apaga sola deja de mirarse a la tercera vez.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ABRIR Y CERRAR PREGUNTAN QUIÉN, con el mismo diálogo que el tablero.
 *
 * Hay UNA sesión abierta y VARIAS manos: la caja queda logueada desde las seis
 * de la mañana, y quien cuenta el cajón a las once de la noche casi nunca es
 * quien puso el PIN. Con la firma sacada de la sesión, la lista de cierres
 * decía veinte veces el mismo nombre — un dato que no distingue a nadie.
 *
 * Es la misma excepción declarada que `changed_by` en el rastro de una orden, y
 * tiene el mismo costo: pasa a ser una declaración y no una prueba. Lo que
 * sigue siendo prueba es `expected_amount`, que lo calcula el servidor con las
 * órdenes que existen allá y ninguna pantalla puede tocar.
 * ────────────────────────────────────────────────────────────────────────────
 */

export type ResultadoDeCaja = { ok: true } | { ok: false; motivo: string };

export interface CajaProps {
  /** El turno abierto, o `null` si la caja está cerrada. */
  turno: TurnoDeCaja | null;
  /** Ventas en efectivo del turno, ya sumadas por la réplica. */
  ventasEnEfectivo: Colones;
  movimientos: readonly MovimientoDeCaja[];
  /** Los últimos cierres, para poder mirar el de ayer sin abrir Reportes. */
  cerrados: readonly TurnoDeCaja[];
  /** Para preguntar quién abre y quién cierra. Los mismos que edita Ajustes. */
  empleados: readonly Empleado[];
  /**
   * Órdenes cobradas hoy sin ningún turno (README 5.6). Se puede vender con la
   * caja cerrada; al abrir, el servidor las adopta.
   */
  huerfanas: number;
  /**
   * LO QUE FALTA COBRAR DE LAS CUENTAS ABIERTAS.
   *
   * Cero significa que no hay ninguna. Entra acá porque el cierre es el ÚNICO
   * momento en que este número cambia de ser un pendiente a ser una pérdida:
   * `settle_order` no cobra una cuenta de un turno ya cerrado —el arqueo que
   * el dueño leyó no se retoca (README 5.6)—, así que después de cerrar esa
   * plata ya no tiene por dónde entrar.
   */
  deudaSinCobrar: Colones;
  quien: (empleadoId: string) => string;
  alAbrir: (
    monto: Colones,
    desglose: Denominacion[],
    quien: string
  ) => Promise<ResultadoDeCaja>;
  alMover: (
    tipo: 'add' | 'drop',
    monto: Colones,
    motivo: string
  ) => Promise<ResultadoDeCaja>;
  alCerrar: (
    monto: Colones,
    desglose: Denominacion[],
    quien: string
  ) => Promise<ResultadoDeCaja>;
}

/** En qué está la pantalla. Uno por vez: contar el cajón no admite distracción. */
type Paso = 'mirando' | 'cerrando';

/**
 * LO QUE ESPERA UNA FIRMA.
 *
 * El monto y el desglose se congelan al tocar el botón y no se vuelven a leer
 * del conteo: entre la pregunta y la respuesta nadie puede tocar los campos
 * —el velo los tapa— pero congelarlos es lo que garantiza que lo que se guarda
 * es lo que decía el botón que se tocó.
 */
type Firmando =
  | { que: 'abrir' | 'cerrar'; monto: Colones; desglose: Denominacion[] }
  | null;

export function Caja({
  turno,
  ventasEnEfectivo,
  movimientos,
  cerrados,
  empleados,
  huerfanas,
  deudaSinCobrar,
  quien,
  alAbrir,
  alMover,
  alCerrar
}: CajaProps) {
  const [conteo, setConteo] = useState<ElConteo>(conteoEnBlanco);
  const [paso, setPaso] = useState<Paso>('mirando');
  const [firmando, setFirmando] = useState<Firmando>(null);
  const [mirando, setMirando] = useState<TurnoDeCaja | null>(null);
  const [moviendo, setMoviendo] = useState<'add' | 'drop' | null>(null);
  const [monto, setMonto] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const contado = loContado(conteo);
  const contesto = yaDijoAlgo(conteo);

  const limpiar = (): void => {
    setConteo(conteoEnBlanco());
    setPaso('mirando');
    setFirmando(null);
    setMoviendo(null);
    setMonto('');
    setMotivo('');
    setError('');
  };

  /** Una sola puerta para las tres acciones: nadie se olvida de apagar `ocupado`. */
  const hacer = (accion: () => Promise<ResultadoDeCaja>): void => {
    setError('');
    setFirmando(null);
    setOcupado(true);
    void accion()
      .then((r) => {
        if (r.ok) limpiar();
        else setError(r.motivo);
      })
      .catch(() => setError('No se pudo escribir en la base local.'))
      .finally(() => setOcupado(false));
  };

  /** La firma, que es el último paso de abrir y de cerrar. */
  const laFirma =
    firmando === null ? null : (
      <QuienLoHizo
        pregunta={firmando.que === 'abrir' ? '¿Quién abre la caja?' : '¿Quién cierra la caja?'}
        titulo={
          firmando.que === 'abrir'
            ? `Abre con ${formatearColones(firmando.monto)}`
            : `Cierra con ${formatearColones(firmando.monto)} contados`
        }
        empleados={empleados}
        alElegir={(empleadoId) =>
          hacer(() =>
            firmando.que === 'abrir'
              ? alAbrir(firmando.monto, firmando.desglose, empleadoId)
              : alCerrar(firmando.monto, firmando.desglose, empleadoId)
          )
        }
        alCerrar={() => setFirmando(null)}
      />
    );

  const elDetalle =
    mirando === null ? null : (
      <DetalleDelCierre turno={mirando} quien={quien} alCerrar={() => setMirando(null)} />
    );

  /* ---------------------------------------------------------------------- */
  /* LA CAJA CERRADA: contar lo que se pone y abrir.                          */
  /* ---------------------------------------------------------------------- */
  if (turno === null) {
    return (
      <div className="caja">
        <div className="caja-columna">
          <Panel>
            <section className="caja-abrir">
              <header className="caja-titulo">
                <h1>Caja cerrada</h1>
                <p>Contá con cuánto empieza el cajón, o escribí el monto.</p>
              </header>

              {huerfanas > 0 ? (
                <Estado forma="barra" tono="aviso">
                  <span>{textoDeHuerfanas(huerfanas)}</span>
                </Estado>
              ) : null}

              <ContarElCajon conteo={conteo} alContar={setConteo} etiqueta="Con cuánto abre" />

              {error === '' ? null : (
                <Estado forma="barra" tono="error">
                  <span>{error}</span>
                </Estado>
              )}

              {/* MIENTRAS NO HAY NADA CONTADO NO ES EL ACENTO. Un botón de
                  acento apagado al 42% sobre el panel es una mancha verde que
                  no se lee ni como botón ni como aviso; en neutro se lee como
                  lo que es: todavía no hay nada que hacer. */}
              <Boton
                variante={contesto ? 'acento' : 'normal'}
                peso="principal"
                ancho="completo"
                disabled={ocupado || !contesto}
                onClick={() =>
                  setFirmando({ que: 'abrir', monto: contado.monto, desglose: contado.desglose })
                }
              >
                {contesto
                  ? `Abrir caja con ${formatearColones(contado.monto)}`
                  : 'Contá el cajón o escribí el monto'}
              </Boton>
            </section>
          </Panel>
        </div>

        <div className="caja-columna">
          <UltimosCierres cerrados={cerrados} quien={quien} alVer={setMirando} />
        </div>

        {laFirma}
        {elDetalle}
      </div>
    );
  }

  const resumen = resumenDelTurno(turno, ventasEnEfectivo, movimientos);
  const cuenta = arqueo(contado.monto, resumen.esperado, contesto);

  /* ---------------------------------------------------------------------- */
  /* CERRANDO: contar el cajón contra lo que debería haber.                   */
  /* ---------------------------------------------------------------------- */
  if (paso === 'cerrando') {
    return (
      <div className="caja">
        <div className="caja-columna">
          <Panel>
            <section className="caja-abrir">
              <header className="caja-titulo">
                <h1>Cerrar la caja</h1>
                <p>Contá lo que hay. Lo esperado ya está calculado.</p>
              </header>

              <ContarElCajon conteo={conteo} alContar={setConteo} etiqueta="Contado" />

              <div className="caja-arqueo">
                <div className="caja-renglon">
                  <span>Debería haber</span>
                  <Cifra>{formatearColones(cuenta.esperado)}</Cifra>
                </div>
                {/* Hasta que se cuente algo no se dice nada: ver la cabecera. */}
                {cuenta.diferencia === null || cuenta.como === null ? null : (
                  <div className="caja-diferencia" data-como={cuenta.como}>
                    <span>{DIFERENCIA[cuenta.como]}</span>
                    {/* Cuando cuadra no va ningun numero: "Cuadra exacto ₡0"
                        hace leer dos veces lo mismo, y el cero es justo el
                        digito que no hay que buscar. */}
                    {cuenta.diferencia === 0 ? null : (
                      <Cifra tamano="total">
                        {formatearColones(Math.abs(cuenta.diferencia))}
                      </Cifra>
                    )}
                  </div>
                )}
              </div>

              {/* LAS CUENTAS SE CIERRAN ANTES QUE LA CAJA.
                  Se avisa ACÁ y no en otro lado porque es el último momento en
                  que se puede hacer algo: cerrado el turno, `settle_order` ya
                  no acepta el cobro y esa plata deja de tener por dónde
                  entrar. No frena el cierre —el dueño manda, y una cuenta
                  puede ser incobrable de verdad— pero no lo deja pasar sin
                  saberlo. */}
              {deudaSinCobrar > 0 ? (
                <Estado forma="barra" tono="aviso">
                  <span>
                    Quedan {formatearColones(deudaSinCobrar)} en cuentas sin cobrar. Si
                    cerrás la caja ya no se van a poder cobrar, ni hoy ni después: lo
                    único que va a quedar es anularlas.
                  </span>
                </Estado>
              ) : null}

              {error === '' ? null : (
                <Estado forma="barra" tono="error">
                  <span>{error}</span>
                </Estado>
              )}

              <div className="caja-acciones">
                <Boton variante="fantasma" onClick={limpiar} disabled={ocupado}>
                  Volver
                </Boton>
                <Boton
                  variante={contesto ? 'acento' : 'normal'}
                  peso="principal"
                  disabled={ocupado || !contesto}
                  onClick={() =>
                    setFirmando({
                      que: 'cerrar',
                      monto: contado.monto,
                      desglose: contado.desglose
                    })
                  }
                >
                  {contesto
                    ? `Cerrar con ${formatearColones(contado.monto)}`
                    : 'Contá el cajón o escribí el monto'}
                </Boton>
              </div>
            </section>
          </Panel>
        </div>

        <div className="caja-columna">
          <Movimientos movimientos={movimientos} />
        </div>

        {laFirma}
      </div>
    );
  }

  /* ---------------------------------------------------------------------- */
  /* ABIERTA: el estado del cajón y lo que se puede hacer con él.             */
  /* ---------------------------------------------------------------------- */
  const montoEscrito = Number(monto.replace(/[^\d]/g, ''));
  const montoBueno = Number.isFinite(montoEscrito) && montoEscrito > 0;
  const motivoBueno = motivo.trim() !== '';

  return (
    <div className="caja">
      <div className="caja-columna">
        <Panel>
          <section className="caja-estado">
            <header className="caja-titulo">
              <h1>Caja abierta</h1>
              <p>
                Desde {hora(turno.abiertoEn)} · la abrió {quien(turno.abiertoPor)}
              </p>
            </header>

            <div className="caja-deberia">
              <span>Debería haber en el cajón</span>
              <Cifra tamano="total">{formatearColones(resumen.esperado)}</Cifra>
            </div>

            {/* Las tres partes del número de arriba. Un total sin sus partes
                obliga a creerle; con ellas se puede buscar la diferencia. */}
            <div className="caja-partes">
              <div className="caja-renglon">
                <span>Apertura</span>
                <Cifra tamano="tenue">{formatearColones(resumen.apertura)}</Cifra>
              </div>
              <div className="caja-renglon">
                <span>Ventas en efectivo</span>
                <Cifra tamano="tenue">{formatearColones(resumen.ventasEnEfectivo)}</Cifra>
              </div>
              <div className="caja-renglon">
                <span>Entradas y salidas</span>
                <Cifra tamano="tenue">
                  {resumen.movimientos < 0 ? '−' : ''}
                  {formatearColones(Math.abs(resumen.movimientos))}
                </Cifra>
              </div>
            </div>

            {huerfanas > 0 ? (
              <Estado forma="barra" tono="aviso">
                <span>
                  {huerfanas === 1 ? 'Hay 1 orden' : `Hay ${String(huerfanas)} órdenes`} de hoy
                  sin turno. Ya cuentan acá; el servidor las adjudica al subir la apertura.
                </span>
              </Estado>
            ) : null}

            {error === '' ? null : (
              <Estado forma="barra" tono="error">
                <span>{error}</span>
              </Estado>
            )}

            <div className="caja-acciones">
              {/*
                NO SON FANTASMA CUANDO NO HAY NINGUNA ELEGIDA, y es medido, no
                gusto: el texto fantasma sobre el panel da 4,31:1 — por debajo
                del 4,5:1 de AA, y el mismo tono que un subtítulo tenue. Estas
                dos son la ÚNICA puerta para anotar plata que entra o sale del
                cajón; un botón que es la única puerta no puede verse más flojo
                que el texto que tiene al lado. Cuando una está elegida, la otra
                sí se apaga: ahí el contraste entre las dos es lo que dice cuál
                se está haciendo.
              */}
              {MOVIMIENTOS_A_MANO.map((m) => (
                <Boton
                  key={m.valor}
                  variante={moviendo === null || moviendo === m.valor ? 'normal' : 'fantasma'}
                  aria-pressed={moviendo === m.valor}
                  onClick={() => {
                    setMoviendo(moviendo === m.valor ? null : m.valor);
                    setMonto('');
                    setMotivo('');
                    setError('');
                  }}
                >
                  {m.texto}
                </Boton>
              ))}
              <Boton
                variante="acento"
                onClick={() => {
                  setConteo(conteoEnBlanco());
                  setMoviendo(null);
                  setError('');
                  setPaso('cerrando');
                }}
              >
                Cerrar la caja
              </Boton>
            </div>

            {moviendo === null ? null : (
              <div className="caja-mover">
                <div className="caja-mover-campos">
                  <Campo
                    etiqueta={moviendo === 'add' ? 'Cuánto entra' : 'Cuánto sale'}
                    inputMode="numeric"
                    autoFocus
                    maxLength={9}
                    placeholder="0"
                    value={monto}
                    onChange={(evento) => setMonto(evento.target.value.replace(/[^\d]/g, ''))}
                  />
                  <Campo
                    etiqueta="Por qué"
                    maxLength={200}
                    placeholder="Sin motivo no hay auditoría"
                    value={motivo}
                    onChange={(evento) => setMotivo(evento.target.value)}
                  />
                </div>

                {/* Los motivos de siempre, para que la mayoría se anote sin
                    teclear. No es una lista cerrada: "pagué el agua" es un
                    motivo real que ninguna lista iba a tener. */}
                <div className="caja-motivos">
                  {MOTIVOS_DE_SIEMPRE[moviendo].map((m) => (
                    <Boton
                      key={m}
                      variante={motivo === m ? 'normal' : 'fantasma'}
                      aria-pressed={motivo === m}
                      onClick={() => setMotivo(m)}
                    >
                      {m}
                    </Boton>
                  ))}
                </div>

                <Boton
                  variante="normal"
                  peso="principal"
                  ancho="completo"
                  disabled={ocupado || !montoBueno || !motivoBueno}
                  onClick={() =>
                    hacer(() => alMover(moviendo, montoEscrito, motivo.trim()))
                  }
                >
                  {!montoBueno
                    ? 'Escribí el monto'
                    : !motivoBueno
                      ? 'Escribí el motivo'
                      : `Anotar ${moviendo === 'add' ? 'entrada' : 'salida'} de ${formatearColones(montoEscrito)}`}
                </Boton>
              </div>
            )}
          </section>
        </Panel>
      </div>

      <div className="caja-columna">
        <Movimientos movimientos={movimientos} />
        <UltimosCierres cerrados={cerrados} quien={quien} alVer={setMirando} />
      </div>

      {elDetalle}
    </div>
  );
}

/** Cómo se lee una diferencia. Nunca "−300": eso obliga a traducir. */
const DIFERENCIA: Record<'cuadra' | 'sobra' | 'falta', string> = {
  cuadra: 'Cuadra exacto',
  sobra: 'Sobra',
  falta: 'Falta'
};

const textoDeHuerfanas = (cuantas: number): string =>
  cuantas === 1
    ? 'Hay 1 orden cobrada hoy sin caja abierta. Al abrir entra a este turno.'
    : `Hay ${String(cuantas)} órdenes cobradas hoy sin caja abierta. Al abrir entran a este turno.`;

/** La hora sola: el día ya lo sabe quien está mirando la pantalla. */
function hora(instante: string): string {
  const cuando = new Date(instante);
  if (Number.isNaN(cuando.getTime())) return '—';
  return cuando.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' });
}

function Movimientos({ movimientos }: { movimientos: readonly MovimientoDeCaja[] }) {
  return (
    <Panel>
      <section className="caja-lista">
        <header className="caja-lista-titulo">
          <h2>Entradas y salidas</h2>
        </header>
        {movimientos.length === 0 ? (
          <p className="caja-vacio">Todavía no se movió plata en este turno.</p>
        ) : (
          <ul className="caja-movimientos">
            {movimientos.map((m) => (
              <li key={m.id} data-anulacion={esDeUnaAnulacion(m) ? 'si' : 'no'}>
                <span className="caja-mov-que">{comoSeLee(m)}</span>
                <span className="caja-mov-motivo">{m.motivo}</span>
                <span className="caja-mov-hora">{hora(m.creadoEn)}</span>
                <Cifra tamano="tenue">
                  {m.monto < 0 ? '−' : ''}
                  {formatearColones(Math.abs(m.monto))}
                </Cifra>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Panel>
  );
}

/**
 * LOS CIERRES ANTERIORES.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ERAN TREINTA RENGLONES DE CUATRO COLUMNAS, y ninguno se podía abrir.
 *
 * Ocupaban la columna entera de arriba abajo, todos iguales, y lo que decían
 * —fecha, nombre, "sin subir", monto— no alcanzaba para revisar nada. Un cierre
 * viejo se mira por un motivo y uno solo: algo no cuadró y hay que entender
 * qué pasó esa noche.
 *
 * Ahora cada uno es un BOTÓN que abre el arqueo entero, la lista se desplaza en
 * su propia caja en vez de empujar la pantalla, y arriba dice cuántos hay — que
 * es el dato que la lista larga daba haciendo scroll.
 *
 * LO QUE SE LEE SIN ABRIR SIGUE SIENDO LA DIFERENCIA: si cuadró no hay nada que
 * revisar, y si no cuadró es lo único que importa. El monto contado va al lado,
 * tenue, porque es lo que hace falta cuando sí hay algo que revisar.
 * ────────────────────────────────────────────────────────────────────────────
 */
function UltimosCierres({
  cerrados,
  quien,
  alVer
}: {
  cerrados: readonly TurnoDeCaja[];
  quien: (empleadoId: string) => string;
  alVer: (turno: TurnoDeCaja) => void;
}) {
  return (
    <Panel>
      <section className="caja-lista">
        <header className="caja-lista-titulo">
          <h2>Cierres anteriores</h2>
          {cerrados.length === 0 ? null : (
            <span className="caja-lista-cuenta">{cerrados.length}</span>
          )}
        </header>

        {cerrados.length === 0 ? (
          <p className="caja-vacio">Todavía no se cerró ninguna caja.</p>
        ) : (
          <ul className="caja-cierres">
            {cerrados.map((t) => {
              /*
               * `difference` puede ser nula mientras el cierre no subió: la
               * calcula el servidor. Hasta entonces se dice eso y no un cero,
               * que se leería como "cuadró".
               */
              const d = t.diferencia;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    className="cierre"
                    onClick={() => alVer(t)}
                    aria-label={`Ver el cierre del ${dia(t.cerradoEn)}`}
                  >
                    <span className="cierre-cuando">
                      <span className="cierre-dia">
                        {dia(t.cerradoEn)} · {hora(t.cerradoEn ?? '')}
                      </span>
                      <span className="cierre-firma">
                        {t.cerradoPor === null ? 'sin firma' : quien(t.cerradoPor)}
                      </span>
                    </span>

                    {d === null ? (
                      <Estado forma="punto" tono="neutro" hueco>
                        sin subir
                      </Estado>
                    ) : (
                      <Estado forma="punto" tono={d === 0 ? 'ok' : 'aviso'}>
                        {d === 0
                          ? 'cuadró'
                          : `${d > 0 ? 'sobró' : 'faltó'} ${formatearColones(Math.abs(d))}`}
                      </Estado>
                    )}

                    <Cifra tamano="tenue">{formatearColones(t.contado ?? 0)}</Cifra>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </Panel>
  );
}

function dia(instante: string | null): string {
  if (instante === null) return '—';
  const cuando = new Date(instante);
  if (Number.isNaN(cuando.getTime())) return '—';
  return cuando.toLocaleDateString('es-CR', { day: '2-digit', month: 'short' });
}
