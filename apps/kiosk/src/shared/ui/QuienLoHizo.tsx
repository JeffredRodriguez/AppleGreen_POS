import { Boton } from '@agk/ui-glass';
import { Dialogo } from './Dialogo.js';
import type { Empleado } from '@agk/core';
import './quien.css';

/**
 * ¿QUIÉN LA MOVIÓ? — un toque y listo.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUÉ SE PREGUNTA, SI HAY UNA SESIÓN ABIERTA.
 *
 * Justamente por eso. En el mostrador hay **una sesión abierta y varias
 * manos**: la caja queda logueada todo el día y la orden la prepara quien esté
 * libre. Un `changed_by` sacado de la sesión diría siempre el mismo nombre, y
 * un historial que no distingue a nadie no prueba nada — ocupa lugar fingiendo
 * que sí.
 *
 * NO HAY UN BOTÓN DE "ACEPTAR". Elegir a la persona ES confirmar. Es lo que
 * hace que la pregunta no moleste: un toque, no dos, en un gesto que se repite
 * decenas de veces por día.
 *
 * Y NADIE VIENE MARCADO COMO "VOS". El demo ponía primero a quien tenía la
 * sesión, porque era la respuesta más probable. Acá no, y es la misma razón por
 * la que este diálogo existe: si la lista empuja hacia una respuesta, la
 * respuesta vuelve a ser siempre la misma y volvemos al historial que no
 * distingue a nadie. Van en orden alfabético, que no opina.
 * ────────────────────────────────────────────────────────────────────────────
 */
export interface QuienLoHizoProps {
  /**
   * LA PREGUNTA. Casi siempre es la misma, y por eso tiene valor por omisión —
   * pero el cobro de una cuenta pregunta otra cosa ("¿quién las entregó?") con
   * exactamente la misma lista, y dos copias de este diálogo es cómo una de las
   * dos se queda sin arreglar.
   */
  pregunta?: string;
  /** Qué se va a hacer, para que la pregunta tenga contexto. */
  titulo: string;
  empleados: readonly Empleado[];
  /**
   * Qué dice el botón que NO contesta. "Cancelar" cuando se puede no hacer
   * nada; "Todavía no" cuando la pregunta admite esa respuesta y significa algo
   * distinto de arrepentirse.
   */
  textoDeCierre?: string;
  alElegir: (empleadoId: string) => void;
  alCerrar: () => void;
}

export function QuienLoHizo({
  pregunta = '¿Quién la movió?',
  titulo,
  empleados,
  textoDeCierre = 'Cancelar',
  alElegir,
  alCerrar
}: QuienLoHizoProps) {
  /*
   * Solo quien trabaja hoy. Un empleado dado de baja no puede figurar como
   * autor de algo de esta tarde —lo rechazan la escritura local y el RPC—, así
   * que ofrecerlo sería ofrecer un botón que da error.
   */
  const trabajando = empleados
    .filter((e) => e.activo && !e.eliminado)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es-CR'));

  return (
    <Dialogo
      titulo={pregunta}
      ayuda={titulo}
      alCerrar={alCerrar}
      acciones={
        <Boton variante="fantasma" onClick={alCerrar}>
          {textoDeCierre}
        </Boton>
      }
    >
      {trabajando.length === 0 ? (
        /* Sin nadie a quién atribuirlo no se inventa un autor: el cambio no se
           hace, y se dice por qué. Pasa con la réplica a medio bajar. */
        <p className="quien-vacio">
          Todavía no bajó la lista de empleados. Esperá a que sincronice.
        </p>
      ) : (
        <div className="quien-lista">
          {trabajando.map((empleado) => (
            <button
              key={empleado.id}
              type="button"
              className="quien"
              onClick={() => alElegir(empleado.id)}
            >
              <span className="quien-inicial" aria-hidden="true">
                {inicial(empleado.nombre)}
              </span>
              <span className="quien-nombre">{empleado.nombre}</span>
            </button>
          ))}
        </div>
      )}
    </Dialogo>
  );
}

/**
 * La inicial, para poder apuntar sin leer.
 *
 * No hay fotos de dónde sacar un avatar, y una silueta genérica repetida no
 * distingue a nadie — que es lo único que este cuadrito tiene que hacer.
 */
function inicial(nombre: string): string {
  return (nombre.trim()[0] ?? '?').toUpperCase();
}
