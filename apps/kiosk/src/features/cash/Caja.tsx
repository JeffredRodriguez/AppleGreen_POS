import { useState } from 'react';
import { Boton, Campo, Cifra, Estado, Panel } from '@agk/ui-glass';
import { desgloseDelConteo, formatearColones, totalDelConteo } from '@agk/core';
import type { Colones, Denominacion, MovimientoDeCaja, TurnoDeCaja } from '@agk/core';
import { ContadorDeBilletes } from './ContadorDeBilletes.js';
import {
  MOTIVOS_DE_SIEMPRE,
  MOVIMIENTOS_A_MANO,
  arqueo,
  comoSeLee,
  conteoVacio,
  esDeUnaAnulacion,
  resumenDelTurno,
  yaSeConto
} from './turno.js';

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
  alAbrir: (desglose: Denominacion[]) => Promise<ResultadoDeCaja>;
  alMover: (
    tipo: 'add' | 'drop',
    monto: Colones,
    motivo: string
  ) => Promise<ResultadoDeCaja>;
  alCerrar: (desglose: Denominacion[]) => Promise<ResultadoDeCaja>;
}

/** En qué está la pantalla. Uno por vez: contar el cajón no admite distracción. */
type Paso = 'mirando' | 'cerrando';

export function Caja({
  turno,
  ventasEnEfectivo,
  movimientos,
  cerrados,
  huerfanas,
  deudaSinCobrar,
  quien,
  alAbrir,
  alMover,
  alCerrar
}: CajaProps) {
  const [conteo, setConteo] = useState(conteoVacio);
  const [paso, setPaso] = useState<Paso>('mirando');
  const [moviendo, setMoviendo] = useState<'add' | 'drop' | null>(null);
  const [monto, setMonto] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const contado = totalDelConteo(conteo);
  const empezoAContar = yaSeConto(conteo);

  const limpiar = (): void => {
    setConteo(conteoVacio());
    setPaso('mirando');
    setMoviendo(null);
    setMonto('');
    setMotivo('');
    setError('');
  };

  /** Una sola puerta para las tres acciones: nadie se olvida de apagar `ocupado`. */
  const hacer = (accion: () => Promise<ResultadoDeCaja>): void => {
    setError('');
    setOcupado(true);
    void accion()
      .then((r) => {
        if (r.ok) limpiar();
        else setError(r.motivo);
      })
      .catch(() => setError('No se pudo escribir en la base local.'))
      .finally(() => setOcupado(false));
  };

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
                <p>Contá con cuánto empieza el cajón.</p>
              </header>

              {huerfanas > 0 ? (
                <Estado forma="barra" tono="aviso">
                  <span>{textoDeHuerfanas(huerfanas)}</span>
                </Estado>
              ) : null}

              <ContadorDeBilletes conteo={conteo} alContar={setConteo} total={contado} />

              {error === '' ? null : (
                <Estado forma="barra" tono="error">
                  <span>{error}</span>
                </Estado>
              )}

              <Boton
                variante="acento"
                peso="principal"
                ancho="completo"
                disabled={ocupado || !empezoAContar}
                onClick={() => hacer(() => alAbrir(desgloseDelConteo(conteo)))}
              >
                {empezoAContar ? `Abrir caja con ${formatearColones(contado)}` : 'Contá el cajón'}
              </Boton>
            </section>
          </Panel>
        </div>

        <div className="caja-columna">
          <UltimosCierres cerrados={cerrados} quien={quien} />
        </div>
      </div>
    );
  }

  const resumen = resumenDelTurno(turno, ventasEnEfectivo, movimientos);
  const cuenta = arqueo(contado, resumen.esperado, empezoAContar);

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

              <ContadorDeBilletes conteo={conteo} alContar={setConteo} total={contado} />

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
                  variante="acento"
                  peso="principal"
                  disabled={ocupado || !empezoAContar}
                  onClick={() => hacer(() => alCerrar(desgloseDelConteo(conteo)))}
                >
                  Cerrar con {formatearColones(contado)}
                </Boton>
              </div>
            </section>
          </Panel>
        </div>

        <div className="caja-columna">
          <Movimientos movimientos={movimientos} />
        </div>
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
                  setConteo(conteoVacio());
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
        <UltimosCierres cerrados={cerrados} quien={quien} />
      </div>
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
        <h2>Entradas y salidas</h2>
        {movimientos.length === 0 ? (
          <p className="caja-vacio">Todavía no se movió plata en este turno.</p>
        ) : (
          <ul>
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

function UltimosCierres({
  cerrados,
  quien
}: {
  cerrados: readonly TurnoDeCaja[];
  quien: (empleadoId: string) => string;
}) {
  return (
    <Panel>
      <section className="caja-lista">
        <h2>Cierres anteriores</h2>
        {cerrados.length === 0 ? (
          <p className="caja-vacio">Todavía no se cerró ninguna caja.</p>
        ) : (
          <ul>
            {cerrados.map((t) => {
              /*
               * LO QUE SE MIRA DE UN CIERRE VIEJO ES LA DIFERENCIA, no el
               * monto: si cuadró no hay nada que revisar, y si no cuadró es lo
               * único que importa. El monto contado va al lado, tenue, porque
               * es el dato que hace falta cuando sí hay algo que revisar.
               *
               * `difference` puede ser nula mientras el cierre no subió: la
               * calcula el servidor. Hasta entonces se dice eso y no un cero,
               * que se leería como "cuadró".
               */
              const d = t.diferencia;
              return (
                <li key={t.id}>
                  <span className="caja-mov-que">{dia(t.cerradoEn)}</span>
                  <span className="caja-mov-motivo">
                    {t.cerradoPor === null ? '' : quien(t.cerradoPor)}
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
