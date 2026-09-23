import { useState } from 'react';
import { Panel } from '@agk/ui-glass';
import {
  businessDayOf,
  filaDeDescuentoSchema,
  filaDeDiaSchema,
  empleadoSchema,
  filaDeEmpleadoVendedorSchema,
  filaDePagoSchema,
  filaDeProductoVendidoSchema,
  turnoDeCajaSchema,
  rangoAnterior,
  rangoDe,
  resumirElReporte
} from '@agk/core';
import type { Rango, Recorte, TurnoDeCaja } from '@agk/core';
import { useConsulta } from '../../shared/datos/index.js';
import { Reportes } from './Reportes.js';
import './reportes.css';

/**
 * LOS REPORTES, ENCHUFADOS.
 *
 * La mitad que habla con la réplica. Cinco consultas con el mismo par de
 * parámetros —el rango— y ninguna trae filas de detalle: las cinco
 * agregaciones las hace SQLite. Traer las órdenes del mes para sumarlas acá
 * serían miles de filas por el IPC cada vez que alguien mueve el rango.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * SE LEE DE LA RÉPLICA, ASÍ QUE EL REPORTE FUNCIONA SIN INTERNET.
 *
 * Es la misma decisión que toda la app (README 6) y acá tiene una consecuencia
 * que conviene saber: lo que se cuenta es lo que ESTA PC tiene. Si una venta
 * se quedó en el buzón, aparece igual —se escribió local antes que nada— y si
 * otra PC vendió algo que todavía no bajó, no aparece. Con una sola PC, que es
 * el caso, las dos cosas son la misma.
 * ────────────────────────────────────────────────────────────────────────────
 */

export interface LosReportesProps {
  /** El día de negocio de hoy, con el reloj CORREGIDO (README 5.5). */
  dia: string;
}

export function LosReportes({ dia }: LosReportesProps) {
  /*
   * ARRANCA EN "HOY" y no en el mes: es la pregunta que se hace todos los días
   * —"¿cómo vamos?"— y la que menos filas mueve. El mes se pide cuando se
   * quiere el mes.
   */
  const [elegido, setElegido] = useState<{ rango: Rango; recorte: Recorte | null }>(() => ({
    rango: rangoDe('hoy', dia),
    recorte: 'hoy'
  }));

  const parametros = [elegido.rango.desde, elegido.rango.hasta];

  const dias = useConsulta('ventasPorDia', filaDeDiaSchema, parametros);

  /*
   * LOS MISMOS DIAS, PERO LOS DE ANTES.
   *
   * Es la MISMA consulta con otro par de parametros, y el puente las distingue
   * por eso: la firma de una suscripcion es el nombre MAS los valores. Dos
   * suscripciones a `ventasPorDia` con rangos distintos conviven sin pisarse.
   *
   * Cuesta una agregacion mas en SQLite —unas pocas filas, nunca detalle— y
   * paga lo unico que convierte un total en una respuesta: si vamos mejor o
   * peor que antes.
   */
  const antes = rangoAnterior(elegido.rango) ?? elegido.rango;
  const diasAntes = useConsulta('ventasPorDia', filaDeDiaSchema, [antes.desde, antes.hasta]);
  const pagos = useConsulta('pagosPorMetodo', filaDePagoSchema, parametros);
  const productos = useConsulta('productosVendidos', filaDeProductoVendidoSchema, parametros);
  const vendedores = useConsulta('ventasPorEmpleado', filaDeEmpleadoVendedorSchema, parametros);
  const descuentos = useConsulta('descuentosPorMotivo', filaDeDescuentoSchema, parametros);
  const empleados = useConsulta('empleados', empleadoSchema);
  /*
   * LOS TURNOS NO SE FILTRAN EN SQL, y no es pereza: `cash_shifts` no tiene
   * columna de día de negocio —tiene `opened_at`, un instante— y calcularlo
   * necesita la zona horaria del negocio y el corte de las 5 am, que SQLite no
   * conoce (README 5.5). Se traen los últimos cierres y se filtran acá con
   * `businessDayOf`, la MISMA función que usó el servidor para adjudicarlos.
   */
  const turnos = useConsulta('turnosCerrados', turnoDeCajaSchema);

  if (dias.estado === 'sin-datos') {
    return (
      <div className="reportes">
        <h1>Reportes</h1>
        <Panel>
          <p>{dias.motivo}</p>
        </Panel>
      </div>
    );
  }

  return (
    <Reportes
      hoy={dia}
      rango={elegido.rango}
      recorte={elegido.recorte}
      cargando={dias.estado === 'cargando'}
      dias={dias.estado === 'listo' ? dias.filas : []}
      totalAnterior={
        diasAntes.estado === 'listo' ? resumirElReporte(diasAntes.filas).total : 0
      }
      pagos={pagos.estado === 'listo' ? pagos.filas : []}
      productos={productos.estado === 'listo' ? productos.filas : []}
      vendedores={vendedores.estado === 'listo' ? vendedores.filas : []}
      descuentos={descuentos.estado === 'listo' ? descuentos.filas : []}
      empleados={empleados.estado === 'listo' ? empleados.filas : []}
      turnos={
        turnos.estado === 'listo' ? delDia(turnos.filas, elegido.rango.desde) : []
      }
      alCambiarRango={(rango, recorte) => setElegido({ rango, recorte })}
    />
  );
}

/**
 * Los turnos cuyo día de negocio es el que se está mirando.
 *
 * Se compara contra `opened_at` porque es el instante que usó `open_shift` para
 * adjudicar las huérfanas: un turno abierto a las 11 de la noche del martes
 * pertenece al martes, y sus ventas también.
 */
const delDia = (turnos: readonly TurnoDeCaja[], dia: string): TurnoDeCaja[] =>
  turnos.filter((t) => {
    const abierto = new Date(t.abiertoEn);
    return !Number.isNaN(abierto.getTime()) && businessDayOf(abierto) === dia;
  });
