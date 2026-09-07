import { nombreDelEmpleado, pasoDelHistorialSchema } from '@agk/core';
import type { Empleado, PasoDelHistorial } from '@agk/core';
import { useConsulta } from '../../shared/datos/index.js';
import { COMO_SE_DICE } from './tablero.js';

/**
 * POR DÓNDE PASÓ UNA ORDEN: el historial de auditoría.
 *
 * Qué estados tuvo, a qué hora y quién la movió. Es lo que hace que el rastro
 * del README 5.8 —"el control no es el permiso, es el rastro"— sea algo que
 * alguien puede mirar y no una columna que nadie lee nunca.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * SE PIDE POR ORDEN, Y SOLO CUANDO SE ABRE.
 *
 * Es información que sirve cuando algo salió mal, no mientras todo va bien.
 * Traerla con el tablero serían cientos de filas por el IPC en cada
 * repintado —el tablero se repinta solo cada treinta segundos, para que las
 * esperas avancen— y para algo que casi nadie abre.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * LA HORA ES LA LOCAL, sin el día. Todo lo que hay en esta lista pasó hoy, y
 * repetir la fecha en cada renglón es ruido; la fecha ya la dice la pantalla,
 * que muestra el día de negocio.
 */

/* La misma forma que usa Caja para sus movimientos: en una app se lee una sola
   hora, no dos maneras de escribirla. */
const HORA = new Intl.DateTimeFormat('es-CR', { hour: '2-digit', minute: '2-digit' });

export interface HistorialDeLaOrdenProps {
  ordenId: string;
  /**
   * De acá sale el nombre de quien movió cada paso. La consulta trae el id: la
   * tabla de empleados tiene `pin_hash` adentro y un `join` cómodo es
   * exactamente el camino que no se abre (ver `consultas.ts`).
   */
  empleados: readonly Empleado[];
}

export function HistorialDeLaOrden({ ordenId, empleados }: HistorialDeLaOrdenProps) {
  const filas = useConsulta('historialDeLaOrden', pasoDelHistorialSchema, [ordenId]);

  if (filas.estado === 'cargando') return <p className="orden-detalle-vacio">Abriendo…</p>;
  if (filas.estado === 'sin-datos') {
    return <p className="orden-detalle-vacio">{filas.motivo}</p>;
  }

  /*
   * SIN RASTRO SE DICE, no se esconde. Una orden sin ni un renglón es una que
   * todavía no subió —`create_order` escribe el primer paso del lado del
   * servidor— o una réplica a medio bajar. Un bloque vacío se lee como "no
   * pasó nada", que es distinto de "todavía no lo sabemos".
   */
  if (filas.filas.length === 0) {
    return <p className="orden-detalle-vacio">Su recorrido todavía no bajó del servidor.</p>;
  }

  return <Recorrido pasos={filas.filas} empleados={empleados} />;
}

/** El dibujo, sin la consulta: es lo que se puede mirar en el banco. */
export function Recorrido({
  pasos,
  empleados
}: {
  pasos: readonly PasoDelHistorial[];
  empleados: readonly Empleado[];
}) {
  return (
    <ol className="orden-recorrido">
      {pasos.map((paso) => (
        <li key={paso.id} className="orden-recorrido-paso">
          <span className="orden-recorrido-punto" aria-hidden="true" />
          <span className="orden-recorrido-que">
            {COMO_SE_DICE[paso.estado] ?? paso.estado}
          </span>
          <span className="orden-recorrido-cuando">{aQueHora(paso.cuando)}</span>
          {/*
            SIN NOMBRE DICE "alguien", no un blanco. Pasa cuando el empleado se
            dio de baja o su fila no bajó todavía; el paso ocurrió igual, y
            borrar el renglón sería perder justo lo que esto existe para decir.
            La palabra la pone `nombreDelEmpleado`, que es la misma que usan la
            caja y el arqueo.
          */}
          <span className="orden-recorrido-quien">
            {nombreDelEmpleado(empleados, paso.porQuien)}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Una fecha rota se dice con un guion. Un "Invalid Date" en pantalla es peor. */
function aQueHora(iso: string): string {
  const cuando = new Date(iso);
  return Number.isNaN(cuando.getTime()) ? '—' : HORA.format(cuando);
}
