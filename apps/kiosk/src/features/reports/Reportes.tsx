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

  return (
    <div className="reportes">
      <div className="reportes-encabezado">
        <h1>Reportes</h1>
        <span className="reportes-cuando">{comoSeLeeElRango(rango)}</span>
      </div>

      <ElegirRango hoy={hoy} rango={rango} recorte={recorte} alCambiar={alCambiarRango} />

      {cargando ? (
        <Panel>
          <p className="reportes-vacio">Contando…</p>
        </Panel>
      ) : resumen.ordenes === 0 && resumen.anuladas === 0 ? (
        <Panel>
          <p className="reportes-vacio">No hubo ventas en ese rango.</p>
        </Panel>
      ) : (
        <>
          {/* --- Lo que se vendió ----------------------------------------- */}
          <div className="reportes-cifras">
            <Tarjeta que="Se vendió" cuanto={formatearColones(resumen.total)} grande />
            <Tarjeta que="Órdenes" cuanto={String(resumen.ordenes)} />
            <Tarjeta que="Promedio por orden" cuanto={formatearColones(resumen.promedio)} />
            <Tarjeta que="Se descontó" cuanto={formatearColones(resumen.descuentos)} />
            {/* Las anuladas solo si las hubo: un cero permanente es un renglón
                que deja de mirarse, y este es de los que hay que mirar. */}
            {resumen.anuladas === 0 ? null : (
              <Tarjeta que="Anuladas" cuanto={String(resumen.anuladas)} aviso />
            )}
            {/* LO VENDIDO QUE TODAVIA NO ENTRÓ. Sin este renglón, "Se vendió"
                y lo cobrado de al lado no dan igual y la diferencia se lee
                como plata faltante. Igual que las anuladas, solo aparece si
                la hay. */}
            {resumen.cuentas === 0 ? null : (
              <Tarjeta
                que="En cuentas sin cobrar"
                cuanto={formatearColones(resumen.cuentas)}
                aviso
              />
            )}
          </div>

          <div className="reportes-columnas">
            <div className="reportes-columna">
              <ComoPagaron
                pagos={pagos}
                turnos={unSoloDia ? turnos : []}
                dia={rango.desde}
                unSoloDia={unSoloDia}
              />
              <LoQueSeRegalo descuentos={descuentos} />
              <QuienCobro vendedores={vendedores} empleados={empleados} />
            </div>

            <div className="reportes-columna">
              <LoQueMasSeVendio productos={productos} />
              {/* Un solo día no es una serie: la tabla diaria sobra. */}
              {serie.length > 1 ? <DiaPorDia serie={serie} /> : null}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ==========================================================================
   EL RANGO.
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
  const [desde, setDesde] = useState(rango.desde);
  const [hasta, setHasta] = useState(rango.hasta);

  const aMano: Rango = { desde, hasta };
  const sirve = esRangoValido(aMano);

  return (
    <div className="reportes-rango">
      <div className="reportes-recortes">
        {RECORTES.map((r) => (
          <Boton
            key={r}
            variante={recorte === r ? 'normal' : 'fantasma'}
            aria-pressed={recorte === r}
            onClick={() => {
              const nuevo = rangoDe(r, hoy);
              setDesde(nuevo.desde);
              setHasta(nuevo.hasta);
              alCambiar(nuevo, r);
            }}
          >
            {COMO_SE_DICE_EL_RECORTE[r]}
          </Boton>
        ))}
      </div>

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
        <Boton
          variante="normal"
          disabled={!sirve}
          onClick={() => alCambiar(aMano, null)}
        >
          {/* Lo que está mal se dice EN el botón: uno apagado sin motivo es un
              callejón sin salida. */}
          {sirve ? `Ver ${String(cuantosDias(aMano))} día${cuantosDias(aMano) === 1 ? '' : 's'}` : 'El desde va antes del hasta'}
        </Boton>
      </div>
    </div>
  );
}

/* ==========================================================================
   LOS PANELES.
   ========================================================================== */

function Tarjeta({
  que,
  cuanto,
  grande = false,
  aviso = false
}: {
  que: string;
  cuanto: string;
  grande?: boolean;
  aviso?: boolean;
}) {
  return (
    <div className="reportes-tarjeta" data-aviso={aviso ? 'si' : 'no'}>
      <span className="reportes-tarjeta-que">{que}</span>
      <Cifra tamano={grande ? 'total' : 'normal'}>{cuanto}</Cifra>
    </div>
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

  return (
    <Panel>
      <section className="reportes-lista">
        <h2>Cómo pagaron</h2>
        {pagos.length === 0 ? (
          <p className="reportes-vacio">Nadie pagó nada todavía.</p>
        ) : (
          <ul>
            {pagos.map((p) => (
              <li key={p.metodo}>
                <span className="reportes-que">{COMO_SE_PAGA[p.metodo]}</span>
                <span className="reportes-detalle">
                  {p.cuantos === 1 ? '1 pago' : `${String(p.cuantos)} pagos`}
                  {p.anulado === 0 ? '' : ` · ${formatearColones(p.anulado)} anulado`}
                </span>
                <Cifra>{formatearColones(p.total)}</Cifra>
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
  return (
    <Panel>
      <section className="reportes-lista">
        <h2>Quién cobró</h2>
        {vendedores.length === 0 ? (
          <p className="reportes-vacio">Nadie cobró nada.</p>
        ) : (
          <ul>
            {vendedores.map((v) => (
              <li key={v.id}>
                <span className="reportes-que">{nombreDelEmpleado(empleados, v.id)}</span>
                <span className="reportes-detalle">
                  {v.ordenes === 1 ? '1 orden' : `${String(v.ordenes)} órdenes`}
                </span>
                <Cifra>{formatearColones(v.total)}</Cifra>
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
          <ul className="reportes-top">
            {productos.map((p) => (
              <li key={p.id}>
                <span className="reportes-que">{p.nombre}</span>
                <span className="reportes-detalle">{String(p.cantidad)}</span>
                <Cifra>{formatearColones(p.total)}</Cifra>
                {/*
                  LA BARRA ES LA COMPARACIÓN, y por eso va contra el primero y
                  no contra el total: lo que se lee de un top es cuánto le saca
                  el primero al segundo. Contra el total, veinte productos
                  parejos dan veinte barras de 5% y no se distingue ninguna.
                */}
                <span
                  className="reportes-barra"
                  style={{ width: `${String(mayor === 0 ? 0 : Math.round((p.total / mayor) * 100))}%` }}
                  aria-hidden="true"
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </Panel>
  );
}

function DiaPorDia({ serie }: { serie: readonly DiaDelReporte[] }) {
  const mayor = serie.reduce((m, d) => Math.max(m, d.total), 0);

  return (
    <Panel>
      <section className="reportes-lista">
        <h2>Día por día</h2>
        <ul className="reportes-top">
          {serie.map((d) => (
            <li key={d.dia} data-vacio={d.ordenes === 0 ? 'si' : 'no'}>
              <span className="reportes-que">{comoSeLeeElDia(d.dia)}</span>
              <span className="reportes-detalle">
                {d.ordenes === 0 ? 'sin ventas' : `${String(d.ordenes)}`}
              </span>
              <Cifra>{formatearColones(d.total)}</Cifra>
              <span
                className="reportes-barra"
                style={{ width: `${String(mayor === 0 ? 0 : Math.round((d.total / mayor) * 100))}%` }}
                aria-hidden="true"
              />
            </li>
          ))}
        </ul>
        {/* Un día sin ventas aparece igual: si faltara, la comparación con el
            renglón de al lado quedaría contra un día que no es el anterior. */}
      </section>
    </Panel>
  );
}
