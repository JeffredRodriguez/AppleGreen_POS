import type { ReactNode } from 'react';
import type { Columna } from './tablero.js';

/**
 * UNA COLUMNA DEL TABLERO. Solo muestra y recibe.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LA COLUMNA HACE SCROLL POR DENTRO, Y ESO ES LO QUE HACE POSIBLE EL KANBAN.
 *
 * Sin eso, un sábado a las ocho la columna de pendientes mide dos pantallas de
 * alto: el tablero entero crece con ella, las otras cuatro quedan arriba de una
 * franja vacía enorme, y para ver lo que está listo hay que desplazar la
 * página. Con el scroll adentro, el tablero mide siempre lo mismo y cada
 * columna se recorre sola.
 *
 * LAS DOS QUE SOLO ACUMULAN NACEN CERRADAS. Entregadas y anuladas a media tarde
 * tienen cuarenta tarjetas que ya no piden nada; abiertas se llevarían dos
 * quintos del ancho para tapar las tres que sí. Cerrada muestra el número, que
 * es lo único que se mira de ellas sin ir a buscar algo puntual.
 *
 * PERO SIGUE RECIBIENDO CERRADA. Arrastrar hasta acá es la forma natural de
 * entregar una orden, y una zona que se ve pero no recibe enseña a desconfiar
 * del gesto entero.
 * ────────────────────────────────────────────────────────────────────────────
 */
export interface ColumnaDelTableroProps {
  columna: Columna;
  /** Las columnas que nacen cerradas se abren con su encabezado. */
  abierta: boolean;
  alAbrirColumna: () => void;
  /** Hay una tarjeta arrastrándose encima. */
  encima: boolean;
  /** Se está arrastrando algo, en cualquier parte del tablero. */
  arrastrando: boolean;
  /**
   * Si esta columna acepta que le suelten una tarjeta. La de anuladas no:
   * anular pide un motivo tipificado y devuelve el efectivo del cajón, y un
   * gesto de un dedo que puede hacerse sin querer no es la puerta para eso.
   *
   * Entra como prop en vez de mirarse el estado adentro porque lo que decide
   * quién recibe es el tablero —es él quien registra las zonas—, y tenerlo en
   * dos lugares es cómo una columna termina diciendo «Soltá acá» sin escuchar.
   */
  recibe: boolean;
  registrar: (nodo: HTMLElement | null) => void;
  children: ReactNode;
}

export function ColumnaDelTablero({
  columna,
  abierta,
  alAbrirColumna,
  encima,
  arrastrando,
  recibe,
  registrar,
  children
}: ColumnaDelTableroProps) {
  const cuantas = columna.ordenes.length;

  return (
    <section
      ref={registrar}
      className="tablero-columna"
      data-estado={columna.estado}
      data-encima={encima ? 'si' : 'no'}
      data-abierta={abierta ? 'si' : 'no'}
      aria-label={columna.titulo}
    >
      {/*
        El encabezado es un botón solo cuando abre algo. En las tres columnas
        que siempre están abiertas sería un control que no hace nada, y un
        control que no hace nada se toca una vez y después no se cree ninguno.
      */}
      {columna.guardada ? (
        <button
          type="button"
          className="tablero-columna-cabeza"
          aria-expanded={abierta}
          onClick={alAbrirColumna}
        >
          <h2>{columna.titulo}</h2>
          <span className="tablero-columna-cuantas">{cuantas}</span>
        </button>
      ) : (
        <div className="tablero-columna-cabeza">
          <h2>{columna.titulo}</h2>
          <span className="tablero-columna-cuantas">{cuantas}</span>
        </div>
      )}

      {abierta ? (
        <div className="tablero-columna-lista">
          {cuantas === 0 ? (
            <p className="tablero-columna-vacia">
              {encima && recibe ? 'Soltá acá' : 'Nada por ahora'}
            </p>
          ) : (
            children
          )}
        </div>
      ) : (
        /* Cerrada dice qué se está tapando y, durante un arrastre, que igual
           recibe. Sin la segunda mitad, la zona de soltar sería invisible justo
           en el momento en que hace falta verla. */
        <p className="tablero-columna-guardada">
          {arrastrando && recibe
            ? 'Soltá acá'
            : cuantas === 0
              ? 'Ninguna todavía'
              : cuantas === 1
                ? 'Tocá para ver la única'
                : `Tocá para ver las ${String(cuantas)}`}
        </p>
      )}
    </section>
  );
}
