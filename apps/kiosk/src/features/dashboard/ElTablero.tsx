import { Panel } from '@agk/ui-glass';
import {
  filaDeCuentaSchema,
  filaDeDiaSchema,
  filaDeMovimientoSchema,
  filaDeOrdenSchema,
  filaDePagoSchema,
  filaDeProductoVendidoSchema,
  filaDeSumaSchema,
  filaDeTurnoSchema,
  loQueDeberiaHaber
} from '@agk/core';
import type { DiaDelReporte, OrdenDelTablero, PagoDelReporte, ProductoDelReporte, TurnoDeCaja } from '@agk/core';
import { useConsulta } from '../../shared/datos/index.js';
import { Tablero } from './Tablero.js';
import './pulso.css';

/**
 * EL PULSO DEL DÍA, ENCHUFADO.
 *
 * Siete consultas, y todas del MISMO día de negocio. Es la pantalla que junta
 * lo que las otras cuatro cuentan por separado: las ventas de Reportes, la cola
 * de Órdenes y el cajón de Caja.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * NO REPITE NINGUNA CUENTA: reusa las consultas que ya existen.
 *
 * Escribir un `SELECT` propio "para el dashboard" es cómo el número de arriba
 * termina diciendo algo distinto del de la pantalla que abre el botón de al
 * lado — con dos `where` que se parecen y no son iguales. Acá el total de hoy
 * sale de `ventasPorDia` con el rango de un día, que es literalmente lo que
 * Reportes pide cuando alguien toca "Hoy".
 * ────────────────────────────────────────────────────────────────────────────
 */

export interface ElTableroProps {
  /** El día de negocio de hoy, con el reloj CORREGIDO (README 5.5). */
  dia: string;
  /** Ya corregido con el offset: es contra esto que se mide la espera. */
  ahora: number;
  alIrA: (donde: 'orders' | 'cash' | 'reports' | 'take-order') => void;
}

export function ElTablero({ dia, ahora, alIrA }: ElTableroProps) {
  const soloHoy = [dia, dia];

  const hoy = useConsulta('ventasPorDia', filaDeDiaSchema, soloHoy);
  const pagos = useConsulta('pagosPorMetodo', filaDePagoSchema, soloHoy);
  const productos = useConsulta('productosVendidos', filaDeProductoVendidoSchema, soloHoy);
  const ordenes = useConsulta('ordenesDelDia', filaDeOrdenSchema, [dia]);
  const turnos = useConsulta('turnoAbierto', filaDeTurnoSchema);
  const huerfanas = useConsulta('huerfanasDelDia', filaDeCuentaSchema, [dia]);

  if (hoy.estado === 'sin-datos') {
    return (
      <div className="pulso">
        <h1>Hoy</h1>
        <Panel>
          <p>{hoy.motivo}</p>
        </Panel>
      </div>
    );
  }

  const comun = {
    dia,
    ahora,
    alIrA,
    hoy: hoy.estado === 'listo' ? hoy.filas : ([] as readonly DiaDelReporte[]),
    pagos: pagos.estado === 'listo' ? pagos.filas : ([] as readonly PagoDelReporte[]),
    productos:
      productos.estado === 'listo' ? productos.filas : ([] as readonly ProductoDelReporte[]),
    ordenes: ordenes.estado === 'listo' ? ordenes.filas : ([] as readonly OrdenDelTablero[]),
    huerfanas: huerfanas.estado === 'listo' ? (huerfanas.filas[0] ?? 0) : 0
  };

  const turno = turnos.estado === 'listo' ? (turnos.filas[0] ?? null) : null;

  /*
   * Sin turno abierto no hay cajón que contar, y las dos consultas que lo
   * cuentan llevan su id como parámetro. Con el turno adentro de su propio
   * componente —montado solo cuando hay uno— los hooks son incondicionales;
   * es la misma costura que `LaCaja`.
   */
  if (turno === null) return <Tablero {...comun} turno={null} enElCajon={0} />;
  return <ConLaCajaAbierta {...comun} turno={turno} />;
}

function ConLaCajaAbierta({
  turno,
  dia,
  ...resto
}: Omit<Parameters<typeof Tablero>[0], 'turno' | 'enElCajon'> & { turno: TurnoDeCaja }) {
  const movimientos = useConsulta('movimientosDelTurno', filaDeMovimientoSchema, [turno.id]);
  /* Con el día como segundo parámetro: la consulta suma también las huérfanas,
     que son las que `open_shift` adopta del lado del servidor (README 5.6). */
  const efectivo = useConsulta('efectivoDelTurno', filaDeSumaSchema, [turno.id, dia]);

  const enElCajon = loQueDeberiaHaber(
    turno.apertura,
    efectivo.estado === 'listo' ? (efectivo.filas[0] ?? 0) : 0,
    movimientos.estado === 'listo'
      ? movimientos.filas.reduce((suma, m) => suma + m.monto, 0)
      : 0
  );

  return <Tablero {...resto} dia={dia} turno={turno} enElCajon={enElCajon} />;
}
