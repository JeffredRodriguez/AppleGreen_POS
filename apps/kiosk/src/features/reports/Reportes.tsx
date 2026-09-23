import { useState } from 'react';
import { Boton, Campo, Cifra, Panel } from '@agk/ui-glass';
import {
  COMO_SE_DICE_EL_RECORTE,
  RECORTES,
  comoSeLeeElDia,
  comoSeLeeElRango,
  cuantosDias,
  efectivoDeLosPagos,
  esRangoValido,
  formatearColones,
  nombreDelEmpleado,
  rangoDe,
  resumirElReporte,
  serieCompleta
} from '@agk/core';
import type {
  DescuentoDelReporte,
  DiaDelReporte,
  Empleado,
  EmpleadoDelReporte,
  PagoDelReporte,
  ProductoDelReporte,
  Rango,
  Recorte,
  TurnoDeCaja
} from '@agk/core';
import { columnas, compararConAntes, participacion } from './comparar.js';
import type { LaComparacion } from './comparar.js';

/**
 * REPORTES: lo que pasó, por rango de día de negocio.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * TODO SE CUENTA POR `business_day`, NUNCA POR FECHA DE CALENDARIO.
 *
 * Una venta de las 00:30 del miércoles pertenece al martes, porque el negocio
 * cerró después de medianoche (README 5.5). Un reporte que la ponga en el
 * miércoles no se ve roto: se ve como un martes flojo seguido de un miércoles
 * bueno — y no cuadra con el arqueo del turno que la cobró.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * TRES COSAS ORDENAN ESTA PANTALLA, Y EN ESTE ORDEN:
 *
 *   1. UN SOLO NÚMERO MANDA. Lo que se vendió, grande, con al lado lo mismo
 *      del período anterior. Un total sin contra qué leerse no contesta nada;
 *      seis tarjetas del mismo tamaño no tienen primera.
 *   2. LO DEMÁS EXPLICA DE DÓNDE SALIÓ. Órdenes, promedio y descuentos son
 *      renglones de esa cifra, no cifras aparte.
 *   3. EL PERÍODO TIENE FORMA. Día por día se dibuja, y cada día se puede
 *      tocar para verlo solo — que es lo que alguien hace cuando ve un pico.
 *
 * LAS ANULADAS APARECEN DOS VECES, CON DOS REGLAS DISTINTAS, y las dos son
 * correctas: lo que se VENDIÓ no las cuenta, lo que se COBRÓ sí. La plata de
 * una orden anulada entró de verdad al cajón; lo que la saca es la devolución
 * que anotó la caja. Es la única forma de que este reporte y el arqueo del
 * mismo día se puedan comparar sin que nadie tenga que explicar la diferencia.
 *
 * No sabe de IPC: recibe listas. La misma costura que `Mostrador` y `Caja`.
 */

export interface ReportesProps {
  /** El día de negocio de hoy, con el reloj CORREGIDO (README 5.5). */
  hoy: string;
  rango: Rango;
  recorte: Recorte | null;
  dias: readonly DiaDelReporte[];
  /**
   * Lo vendido en los mismos días de antes, ya sumado.
   *
   * Llega calculado y no se deduce acá: son otras filas, de otro rango, y esta
   * pantalla no consulta nada.
   */
  totalAnterior: number;
  pagos: readonly PagoDelReporte[];
  productos: readonly ProductoDelReporte[];
  vendedores: readonly EmpleadoDelReporte[];
  descuentos: readonly DescuentoDelReporte[];
  empleados: readonly Empleado[];
  /** Los turnos cerrados, para poder comparar el efectivo contra el arqueo. */
  turnos: readonly TurnoDeCaja[];
  cargando: boolean;
  alCambiarRango: (rango: Rango, recorte: Recorte | null) => void;
}

export function Reportes({
  hoy,
  rango,
  recorte,
  dias,
  totalAnterior,
  pagos,
  productos,
  vendedores,
  descuentos,
  empleados,
  turnos,
  cargando,
  alCambiarRango
}: ReportesProps) {
  const resumen = resumirElReporte(dias);
  const serie = serieCompleta(rango, dias, (dia) => ({
    dia,
    ordenes: 0,
    anuladas: 0,
    total: 0,
    descuentos: 0,
    cuentas: 0
  }));
  const unSoloDia = rango.desde === rango.hasta;
  const hayAlgo = resumen.ordenes > 0 || resumen.anuladas > 0;

  return (
    /*
     * MIENTRAS CUENTA NO SE BORRA NADA, SE APAGA.
     *
     * Cambiar de rango vaciaba la pantalla entera y la volvía a llenar, o sea
     * un parpadeo blanco cada vez que alguien toca un botón — y tocar los
     * botones es todo lo que se hace acá. Con los números de antes apagados,
     * lo que se ve es que están por cambiar.
     */
    <div className="reportes" data-cargando={cargando ? 'si' : 'no'}>
      <div className="reportes-encabezado">
        <h1>Reportes</h1>
        <span className="reportes-cuando">{comoSeLeeElRango(rango)}</span>
        {cargando ? <span className="reportes-contando">Contando…</span> : null}
      </div>

      <ElegirRango hoy={hoy} rango={rango} recorte={recorte} alCambiar={alCambiarRango} />

      {hayAlgo ? (
        <>
          <ElTotal
            resumen={resumen}
            comparacion={compararConAntes(resumen.total, totalAnterior, rango)}
          />

          <div className="reportes-columnas">
            <div className="reportes-columna">
              {/* Un solo día no tiene forma: la serie sobra. */}
              {serie.length > 1 ? (
                <LaForma
                  serie={serie}
                  alElegirDia={(dia) => alCambiarRango({ desde: dia, hasta: dia }, null)}
                />
              ) : null}
              <ComoPagaron
                pagos={pagos}
                turnos={unSoloDia ? turnos : []}
                dia={rango.desde}
                unSoloDia={unSoloDia}
              />
              <LoQueSeRegalo descuentos={descuentos} />
            </div>

            <div className="reportes-columna">
              <LoQueMasSeVendio productos={productos} />
              <QuienCobro vendedores={vendedores} empleados={empleados} />
            </div>
          </div>
        </>
      ) : cargando ? (
        <Panel>
          <p className="reportes-vacio">Contando…</p>
        </Panel>
      ) : (
        <Panel>
          <div className="reportes-sinNada">
            <p className="reportes-vacio">No hubo ventas {comoSeLeeElRango(rango)}.</p>
            {/* Un vacío sin salida es un callejón: casi siempre lo que se
                quería era un rango más ancho, y ese botón lo abre. */}
            {recorte === 'mes' ? null : (
              <Boton variante="normal" onClick={() => alCambiarRango(rangoDe('mes', hoy), 'mes')}>
                Ver este mes
              </Boton>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}

/* ==========================================================================
   EL RANGO.

   Cuatro botones y nada más a la vista. Los dos campos de fecha estaban
   siempre puestos —con su botón al lado— para algo que se usa una vez cada
   tanto, y empujaban los números hacia abajo en la pantalla que existe para
   mostrarlos.
   ========================================================================== */

function ElegirRango({
  hoy,
  rango,
  recorte,
  alCambiar
}: {
  hoy: string;
  rango: Rango;
  recorte: Recorte | null;
  alCambiar: (rango: Rango, recorte: Recorte | null) => void;
}) {
  /* Abierto de entrada si el rango que se está viendo es uno escrito a mano:
     si no, el control que lo produjo quedaría escondido. */
  const [aMano, setAMano] = useState(recorte === null);

  return (
    <div className="reportes-rango">
      <div className="reportes-recortes" role="group" aria-label="Qué período">
        {RECORTES.map((r) => (
          <Boton
            key={r}
            variante={recorte === r ? 'normal' : 'fantasma'}
            aria-pressed={recorte === r}
            onClick={() => {
              setAMano(false);
              alCambiar(rangoDe(r, hoy), r);
            }}
          >
            {COMO_SE_DICE_EL_RECORTE[r]}
          </Boton>
        ))}

        <Boton
          variante={aMano ? 'normal' : 'fantasma'}
          aria-pressed={aMano}
          aria-expanded={aMano}
          onClick={() => setAMano((abierto) => !abierto)}
        >
          Otras fechas
        </Boton>
      </div>

      {/*
        SE VUELVE A SEMBRAR CON EL RANGO QUE SE ESTÁ VIENDO.
        Tocar una columna del día por día cambia el rango desde afuera; sin la
        llave, los dos campos seguirían mostrando las fechas viejas y el botón
        de al lado diría una cantidad de días que no es la de la pantalla.
      */}
      {aMano ? <FechasAMano key={`${rango.desde}:${rango.hasta}`} hoy={hoy} rango={rango} alVer={alCambiar} /> : null}
    </div>
  );
}

function FechasAMano({
  hoy,
  rango,
  alVer
}: {
  hoy: string;
  rango: Rango;
  alVer: (rango: Rango, recorte: Recorte | null) => void;
}) {
  const [desde, setDesde] = useState(rango.desde);
  const [hasta, setHasta] = useState(rango.hasta);

  const escrito: Rango = { desde, hasta };
  const sirve = esRangoValido(escrito);
  const cuantos = cuantosDias(escrito);

  return (
    <div className="reportes-aMano">
      <Campo
        etiqueta="Desde"
        type="date"
        value={desde}
        max={hoy}
        onChange={(e) => setDesde(e.target.value)}
      />
      <Campo
        etiqueta="Hasta"
        type="date"
        value={hasta}
        max={hoy}
        onChange={(e) => setHasta(e.target.value)}
      />
      <Boton variante="acento" disabled={!sirve} onClick={() => alVer(escrito, null)}>
        {/* Lo que está mal se dice EN el botón: uno apagado sin motivo es un
            callejón sin salida. */}
        {sirve ? `Ver ${String(cuantos)} día${cuantos === 1 ? '' : 's'}` : 'El desde va antes del hasta'}
      </Boton>
    </div>
  );
}

/* ==========================================================================
   LA CIFRA QUE MANDA.
   ========================================================================== */

function ElTotal({
  resumen,
  comparacion
}: {
  resumen: ReturnType<typeof resumirElReporte>;
  comparacion: LaComparacion;
}) {
  return (
    <Panel>
      <div className="reportes-total">
        <div className="reportes-total-cifra">
          <span className="reportes-etiqueta">Se vendió</span>
          <Cifra tamano="total">{formatearColones(resumen.total)}</Cifra>
          <span className="reportes-detalle">
            {resumen.ordenes === 1 ? '1 orden' : `${String(resumen.ordenes)} órdenes`} ·{' '}
            {formatearColones(resumen.promedio)} por orden
          </span>
        </div>

        {/*
          CONTRA QUÉ. Es la mitad que faltaba: "₡763 300" no dice si el mes va
          bien, y al lado de los mismos días de antes sí.
        */}
        <div className="reportes-contra" data-como={comparacion.como}>
          <span className="reportes-contra-cambio">
            {comparacion.cambio === null
              ? 'Sin comparación'
              : `${comparacion.cambio > 0 ? '+' : ''}${String(comparacion.cambio)}%`}
          </span>
          <span className="reportes-detalle">{comparacion.frase}</span>
        </div>
      </div>

      {/* Los de abajo son renglones de la cifra de arriba, no cifras aparte:
          por eso van chicos, en línea y adentro del mismo panel. Los dos
          últimos solo si los hubo — un cero permanente es un renglón que deja
          de mirarse, y estos dos son de los que hay que mirar. */}
      <div className="reportes-datos">
        <Dato que="Se descontó" cuanto={formatearColones(resumen.descuentos)} />
        {resumen.anuladas === 0 ? null : (
          <Dato que="Anuladas" cuanto={String(resumen.anuladas)} aviso />
        )}
        {resumen.cuentas === 0 ? null : (
          <Dato
            que="En cuentas sin cobrar"
            cuanto={formatearColones(resumen.cuentas)}
            aviso
          />
        )}
      </div>
    </Panel>
  );
}

function Dato({ que, cuanto, aviso = false }: { que: string; cuanto: string; aviso?: boolean }) {
  return (
    <div className="reportes-dato" data-aviso={aviso ? 'si' : 'no'}>
      <span className="reportes-etiqueta">{que}</span>
      <Cifra>{cuanto}</Cifra>
    </div>
  );
}

/* ==========================================================================
   LA FORMA DEL PERÍODO.
   ========================================================================== */

function LaForma({
  serie,
  alElegirDia
}: {
  serie: readonly DiaDelReporte[];
  alElegirDia: (dia: string) => void;
}) {
  const cols = columnas(serie);
  const mejor = cols.find((c) => c.mejor);
  /* Con treinta y un días no entra una etiqueta bajo cada columna. Se quedan
     las tres que se buscan: dónde empieza, dónde termina y cuál fue el pico. */
  const pocos = cols.length <= 10;

  return (
    <Panel>
      <section className="reportes-lista">
        <div className="reportes-lista-titulo">
          <h2>Día por día</h2>
          {mejor === undefined ? null : (
            <span className="reportes-detalle">
              El mejor fue el {comoSeLeeElDia(mejor.dia)} con {formatearColones(mejor.total)}
            </span>
          )}
        </div>

        <div className="reportes-forma" data-pocos={pocos ? 'si' : 'no'}>
          {cols.map((c, i) => (
            /* CADA COLUMNA ES UN BOTÓN, y ahí está la mitad útil: ver un pico
               y querer saber qué pasó ese día es la reacción natural, y hasta
               ahora había que ir a escribir la fecha dos veces a mano. */
            <button
              key={c.dia}
              type="button"
              className="reportes-dia"
              data-mejor={c.mejor ? 'si' : 'no'}
              data-vacio={c.total === 0 ? 'si' : 'no'}
              onClick={() => alElegirDia(c.dia)}
              title={`${c.comoSeLee} · ${formatearColones(c.total)}`}
              aria-label={`Ver el ${comoSeLeeElDia(c.dia)} solo. ${c.comoSeLee}, ${formatearColones(c.total)}`}
            >
              <span
                className="reportes-dia-barra"
                style={{ height: `${String(c.alto)}%` }}
                aria-hidden="true"
              />
              <span className="reportes-dia-numero" aria-hidden="true">
                {pocos || i === 0 || i === cols.length - 1 || c.mejor ? c.numero : ''}
              </span>
              <span className="reportes-dia-semana" aria-hidden="true">
                {pocos ? c.semana : ''}
              </span>
            </button>
          ))}
        </div>
        <p className="reportes-nota">Tocá un día para verlo solo.</p>
      </section>
    </Panel>
  );
}

/* ==========================================================================
   LOS PANELES.
   ========================================================================== */

/**
 * LA BARRA CON SU CARRIL.
 *
 * Antes era una línea de 3 px pegada al borde de abajo del renglón, sin nada
 * detrás: se leía como un subrayado o como el borde de la fila siguiente, no
 * como una proporción. Con el carril puesto, lo que se ve es cuánto de todo es
 * eso — que es lo único que una barra tiene que decir.
 */
function Barra({ porcentaje }: { porcentaje: number }) {
  return (
    <span className="reportes-carril" aria-hidden="true">
      <span className="reportes-barra" style={{ width: `${String(porcentaje)}%` }} />
    </span>
  );
}

function ComoPagaron({
  pagos,
  turnos,
  dia,
  unSoloDia
}: {
  pagos: readonly PagoDelReporte[];
  turnos: readonly TurnoDeCaja[];
  dia: string;
  unSoloDia: boolean;
}) {
  const enEfectivo = efectivoDeLosPagos(pagos);
  const anulado = pagos.reduce((s, p) => s + p.anulado, 0);
  const cobrado = pagos.reduce((s, p) => s + p.total, 0);

  return (
    <Panel>
      <section className="reportes-lista">
        <h2>Cómo pagaron</h2>
        {pagos.length === 0 ? (
          <p className="reportes-vacio">Nadie pagó nada todavía.</p>
        ) : (
          <ul className="reportes-conBarra">
            {pagos.map((p) => (
              <li key={p.metodo}>
                <span className="reportes-que">{COMO_SE_PAGA[p.metodo]}</span>
                <span className="reportes-detalle">
                  {/* EL PORCENTAJE ES EL DATO, no el adorno: decide si hay que
                      ir al banco o si el cajón está de más. */}
                  {String(participacion(p.total, cobrado))}% ·{' '}
                  {p.cuantos === 1 ? '1 pago' : `${String(p.cuantos)} pagos`}
                  {p.anulado === 0 ? '' : ` · ${formatearColones(p.anulado)} anulado`}
                </span>
                <Cifra>{formatearColones(p.total)}</Cifra>
                <Barra porcentaje={participacion(p.total, cobrado)} />
              </li>
            ))}
          </ul>
        )}

        {anulado === 0 ? null : (
          <p className="reportes-nota">
            El total incluye lo que después se anuló: esa plata entró al cajón de verdad, y lo
            que la saca es la devolución que anotó la caja.
          </p>
        )}

        {unSoloDia ? <ContraElArqueo turnos={turnos} dia={dia} enEfectivo={enEfectivo} /> : null}
      </section>
    </Panel>
  );
}

/**
 * EL CRITERIO DE SALIDA DE F5, EN PANTALLA.
 *
 * > el arqueo de caja cuadra con el reporte de ventas del mismo día de negocio
 *
 * `close_shift` cuenta el efectivo del turno con las órdenes que EXISTEN en el
 * servidor; esta pantalla lo cuenta con las que hay en la réplica. Cuando los
 * dos números coinciden, no falta ninguna venta. Cuando NO coinciden, la
 * diferencia dice exactamente cuánto se quedó sin subir — que es el dato que
 * hoy no existía en ninguna parte y había que deducir mirando el buzón.
 *
 * Solo se muestra para un día: un turno pertenece a un día de negocio, y sumar
 * turnos de una semana contra las ventas de esa semana compara dos recortes que
 * no son el mismo (README 5.6).
 */
function ContraElArqueo({
  turnos,
  dia,
  enEfectivo
}: {
  turnos: readonly TurnoDeCaja[];
  dia: string;
  enEfectivo: number;
}) {
  const delDia = turnos.filter((t) => t.ventasEnEfectivo !== null);
  if (delDia.length === 0) return null;

  const enLaCaja = delDia.reduce((s, t) => s + (t.ventasEnEfectivo ?? 0), 0);
  const diferencia = enEfectivo - enLaCaja;

  return (
    <div className="reportes-arqueo" data-cuadra={diferencia === 0 ? 'si' : 'no'}>
      <span className="reportes-que">
        {delDia.length === 1 ? 'La caja de ese día' : `Las ${String(delDia.length)} cajas de ese día`}
      </span>
      <span className="reportes-detalle">
        {diferencia === 0
          ? 'cuadra con este reporte'
          : `${formatearColones(Math.abs(diferencia))} de diferencia con este reporte`}
      </span>
      <Cifra tamano="tenue">{formatearColones(enLaCaja)}</Cifra>
      <span className="reportes-arqueo-dia">{comoSeLeeElDia(dia)}</span>
    </div>
  );
}

const COMO_SE_PAGA: Record<string, string> = {
  cash: 'Efectivo',
  sinpe: 'SINPE',
  card: 'Tarjeta'
};

const COMO_SE_REGALA: Record<string, string> = {
  '2x1': '2x1',
  promo: 'Promoción',
  cortesia: 'Cortesía',
  ajuste: 'Ajuste'
};

function LoQueSeRegalo({ descuentos }: { descuentos: readonly DescuentoDelReporte[] }) {
  return (
    <Panel>
      <section className="reportes-lista">
        <h2>Lo que se descontó</h2>
        {descuentos.length === 0 ? (
          <p className="reportes-vacio">No se descontó nada.</p>
        ) : (
          <ul>
            {descuentos.map((d) => (
              <li key={d.motivo}>
                <span className="reportes-que">{COMO_SE_REGALA[d.motivo] ?? d.motivo}</span>
                <span className="reportes-detalle">
                  {d.cuantos === 1 ? '1 vez' : `${String(d.cuantos)} veces`}
                </span>
                <Cifra>−{formatearColones(d.total)}</Cifra>
              </li>
            ))}
          </ul>
        )}
        {/* Es la pregunta que el motivo tipificado existe para contestar
            (README 5.16): con texto libre, "se equivocó" y "error" serían dos
            renglones y no habría respuesta. */}
      </section>
    </Panel>
  );
}

function QuienCobro({
  vendedores,
  empleados
}: {
  vendedores: readonly EmpleadoDelReporte[];
  empleados: readonly Empleado[];
}) {
  const todo = vendedores.reduce((s, v) => s + v.total, 0);

  return (
    <Panel>
      <section className="reportes-lista">
        <h2>Quién cobró</h2>
        {vendedores.length === 0 ? (
          <p className="reportes-vacio">Nadie cobró nada.</p>
        ) : (
          <ul className="reportes-conBarra">
            {vendedores.map((v) => (
              <li key={v.id}>
                <span className="reportes-que">{nombreDelEmpleado(empleados, v.id)}</span>
                <span className="reportes-detalle">
                  {String(participacion(v.total, todo))}% ·{' '}
                  {v.ordenes === 1 ? '1 orden' : `${String(v.ordenes)} órdenes`}
                </span>
                <Cifra>{formatearColones(v.total)}</Cifra>
                <Barra porcentaje={participacion(v.total, todo)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </Panel>
  );
}

function LoQueMasSeVendio({ productos }: { productos: readonly ProductoDelReporte[] }) {
  const mayor = productos[0]?.total ?? 0;

  return (
    <Panel>
      <section className="reportes-lista">
        <h2>Lo que más se vendió</h2>
        {productos.length === 0 ? (
          <p className="reportes-vacio">No se vendió ningún producto.</p>
        ) : (
          <ul className="reportes-conBarra">
            {productos.map((p) => (
              <li key={p.id}>
                <span className="reportes-que">{p.nombre}</span>
                <span className="reportes-detalle">
                  {p.cantidad === 1 ? '1 vendido' : `${String(p.cantidad)} vendidos`}
                </span>
                <Cifra>{formatearColones(p.total)}</Cifra>
                {/*
                  LA BARRA VA CONTRA EL PRIMERO y no contra el total: lo que se
                  lee de un top es cuánto le saca el primero al segundo. Contra
                  el total, veinte productos parejos dan veinte barras de 5% y
                  no se distingue ninguna.
                */}
                <Barra porcentaje={participacion(p.total, mayor)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </Panel>
  );
}
