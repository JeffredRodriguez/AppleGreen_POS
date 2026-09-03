import { Boton, Cifra, Estado, Panel } from '@agk/ui-glass';
import {
  comoSeLeeElDia,
  esperaEnElMostrador,
  formatearColones,
  minutosDeEspera,
  resumirElReporte
} from '@agk/core';
import type {
  DiaDelReporte,
  OrdenDelTablero,
  PagoDelReporte,
  ProductoDelReporte,
  TurnoDeCaja
} from '@agk/core';

/**
 * EL PULSO DEL DÍA.
 *
 * Es la primera pantalla del menú y la que alguien mira **de pie, cinco
 * segundos, entre dos órdenes**. Así que no es un reporte chiquito: contesta
 * cuatro preguntas y ninguna más.
 *
 *   1. ¿Cuánto llevamos hoy?
 *   2. ¿Hay algo esperando en el mostrador?
 *   3. ¿Está la caja abierta, y cuánto debería haber?
 *   4. ¿Qué se está vendiendo?
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LO QUE ESTA PANTALLA NO HACE: rangos, filtros, comparaciones con la semana
 * pasada. Todo eso es Reportes, y está a un clic. Un dashboard que intenta ser
 * los dos termina siendo un reporte que nadie mira porque tarda en leerse, y
 * entonces las cuatro preguntas de arriba tampoco tienen respuesta.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Y NO HAY NINGÚN NÚMERO SIN SU UNIDAD DE TIEMPO. "₡148 300" solo no dice nada;
 * "₡148 300 hoy" sí. Es el error clásico del dashboard: cifras grandes que
 * nadie sabe contra qué leer.
 *
 * No sabe de IPC: recibe listas. La misma costura que el resto.
 */

export interface TableroProps {
  /** El día de negocio de hoy, con el reloj CORREGIDO (README 5.5). */
  dia: string;
  /** Lo vendido hoy. Una sola fila, o ninguna si no se vendió nada. */
  hoy: readonly DiaDelReporte[];
  pagos: readonly PagoDelReporte[];
  productos: readonly ProductoDelReporte[];
  /** Las órdenes del día, para saber qué está esperando. */
  ordenes: readonly OrdenDelTablero[];
  /** El turno abierto, si hay uno. */
  turno: TurnoDeCaja | null;
  /** Lo que debería haber en el cajón ahora mismo, ya calculado. */
  enElCajon: number;
  /** Órdenes cobradas hoy sin turno (README 5.6). */
  huerfanas: number;
  ahora: number;
  alIrA: (donde: 'orders' | 'cash' | 'reports' | 'take-order') => void;
}

export function Tablero({
  dia,
  hoy,
  pagos,
  productos,
  ordenes,
  turno,
  enElCajon,
  huerfanas,
  ahora,
  alIrA
}: TableroProps) {
  const resumen = resumirElReporte(hoy);
  const esperando = ordenes.filter(esperaEnElMostrador);
  /*
   * LA MÁS VIEJA ES EL NÚMERO QUE IMPORTA, no el promedio: lo que se pregunta
   * de un mostrador con cola es "¿hay alguien esperando demasiado?", y eso lo
   * contesta la peor, no el promedio de todas.
   */
  const laMasVieja = esperando.reduce(
    (peor, o) => Math.max(peor, minutosDeEspera(o, ahora)),
    0
  );

  return (
    <div className="pulso">
      <div className="pulso-encabezado">
        <h1>Hoy</h1>
        <span className="pulso-cuando">{comoSeLeeElDia(dia)}</span>
      </div>

      {/* --- 1. Cuánto llevamos ---------------------------------------- */}
      <div className="pulso-cifras">
        <div className="pulso-grande">
          <span className="pulso-que">Se vendió hoy</span>
          <Cifra tamano="total">{formatearColones(resumen.total)}</Cifra>
          <span className="pulso-detalle">
            {resumen.ordenes === 0
              ? 'Todavía no hay ventas'
              : `${String(resumen.ordenes)} ${resumen.ordenes === 1 ? 'orden' : 'órdenes'} · ${formatearColones(resumen.promedio)} en promedio`}
          </span>
        </div>

        <ul className="pulso-pagos">
          {pagos.length === 0 ? (
            <li className="pulso-vacio">Nadie ha pagado nada.</li>
          ) : (
            pagos.map((p) => (
              <li key={p.metodo}>
                <span className="pulso-que">{COMO_SE_PAGA[p.metodo]}</span>
                <Cifra tamano="tenue">{formatearColones(p.total)}</Cifra>
              </li>
            ))
          )}
        </ul>
      </div>

      <div className="pulso-columnas">
        {/* --- 2. Qué está esperando ----------------------------------- */}
        <Panel>
          <section className="pulso-panel">
            <header>
              <h2>En el mostrador</h2>
              <Boton variante="fantasma" onClick={() => alIrA('orders')}>
                Ver el tablero
              </Boton>
            </header>

            {esperando.length === 0 ? (
              <p className="pulso-vacio">
                {resumen.ordenes === 0 ? 'Nada todavía.' : 'Nada esperando: todo entregado.'}
              </p>
            ) : (
              <>
                <div className="pulso-esperando">
                  <Cifra tamano="total">{String(esperando.length)}</Cifra>
                  <span className="pulso-detalle">
                    {esperando.length === 1 ? 'orden esperando' : 'órdenes esperando'}
                  </span>
                </div>
                {/*
                  EL TONO SALE DE LA MÁS VIEJA. Es el mismo umbral con el que el
                  tablero pinta la espera, y por la misma razón: quince minutos
                  es cuando alguien pregunta.
                */}
                <Estado forma="barra" tono={laMasVieja >= 15 ? 'aviso' : 'neutro'}>
                  <span>
                    {laMasVieja <= 0
                      ? 'La más vieja acaba de entrar.'
                      : `La más vieja lleva ${String(laMasVieja)} min.`}
                  </span>
                </Estado>
              </>
            )}
          </section>
        </Panel>

        {/* --- 3. La caja ---------------------------------------------- */}
        <Panel>
          <section className="pulso-panel">
            <header>
              <h2>La caja</h2>
              <Boton variante="fantasma" onClick={() => alIrA('cash')}>
                Abrir Caja
              </Boton>
            </header>

            {turno === null ? (
              <>
                <p className="pulso-vacio">Está cerrada.</p>
                {/*
                  SE PUEDE VENDER CON LA CAJA CERRADA (README 5.6) — bloquear la
                  venta por un trámite interno es cómo un POS pierde una venta
                  con la fila esperando. Pero el aviso es persistente, no un
                  toast que se va, hasta que alguien la abra.
                */}
                {huerfanas > 0 ? (
                  <Estado forma="barra" tono="aviso">
                    <span>
                      {huerfanas === 1
                        ? 'Hay 1 orden cobrada hoy sin caja abierta.'
                        : `Hay ${String(huerfanas)} órdenes cobradas hoy sin caja abierta.`}
                    </span>
                  </Estado>
                ) : null}
              </>
            ) : (
              <>
                <div className="pulso-esperando">
                  <Cifra tamano="total">{formatearColones(enElCajon)}</Cifra>
                  <span className="pulso-detalle">debería haber en el cajón</span>
                </div>
                <span className="pulso-detalle">
                  Abierta con {formatearColones(turno.apertura)}
                </span>
              </>
            )}
          </section>
        </Panel>

        {/* --- 4. Qué se está vendiendo -------------------------------- */}
        <Panel>
          <section className="pulso-panel">
            <header>
              <h2>Lo que sale hoy</h2>
              <Boton variante="fantasma" onClick={() => alIrA('reports')}>
                Ver reportes
              </Boton>
            </header>

            {productos.length === 0 ? (
              <p className="pulso-vacio">Todavía nada.</p>
            ) : (
              <ul className="pulso-top">
                {/* CINCO Y NO VEINTE: es un pulso, no un reporte. */}
                {productos.slice(0, 5).map((p) => (
                  <li key={p.id}>
                    <span className="pulso-que">{p.nombre}</span>
                    <span className="pulso-detalle">{String(p.cantidad)}</span>
                    <Cifra tamano="tenue">{formatearColones(p.total)}</Cifra>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </Panel>
      </div>

      {/* Lo que se hace todo el día está a un toque desde acá: el dashboard es
          la pantalla de entrada, y volver al mostrador no debería costar
          buscar en el menú. */}
      <div className="pulso-acciones">
        <Boton variante="acento" peso="principal" onClick={() => alIrA('take-order')}>
          Tomar una orden
        </Boton>
      </div>
    </div>
  );
}

const COMO_SE_PAGA: Record<string, string> = {
  cash: 'Efectivo',
  sinpe: 'SINPE',
  card: 'Tarjeta'
};
