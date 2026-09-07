import { useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Cifra, Estado, Panel } from '@agk/ui-glass';
import { canTransition, formatearColones, totalVendido } from '@agk/core';
import type { Empleado, OrdenDelTablero, OrderStatus } from '@agk/core';
import { COMO_SE_DICE, armarElTablero } from './tablero.js';
import { ColumnaDelTablero } from './ColumnaDelTablero.js';
import { QuienLoHizo } from './QuienLoHizo.js';
import { TarjetaDeOrden } from './TarjetaDeOrden.js';
import { usarArrastre } from './usarArrastre.js';

/**
 * EL TABLERO DE ÓRDENES.
 *
 * Cinco columnas —pendiente, en preparación, lista, entregada, anulada—, la
 * tarjeta se mueve con el botón o con el dedo, y las dos formas preguntan quién
 * la movió.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ERA UNA LISTA, Y EL ARGUMENTO PARA QUE LO FUERA SIGUE SIENDO CIERTO.
 *
 * Decía: con treinta órdenes en el día, tres columnas dejan dos casi vacías y
 * una llena, y en un monitor de mostrador cada columna queda del ancho de un
 * dedo. Eso pasa igual hoy — lo que cambió es que ahora hay con qué. Las
 * columnas hacen scroll por dentro, así que la llena no estira el tablero; y
 * las dos que solo acumulan nacen cerradas, así que el ancho se reparte entre
 * las tres que piden algo. El porqué completo está en `tablero.ts`.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * A LA COLUMNA DE ANULADAS NO SE ARRASTRA, y es la única que no recibe.
 *
 * Anular pide un motivo tipificado (README 5.12) y devuelve el efectivo del
 * cajón: es la operación más cara del tablero. Un gesto de un dedo que puede
 * hacerse sin querer no es la puerta para eso. Se anula desde adentro de la
 * tarjeta, que además es donde está lo que hace falta ver antes de decidirlo.
 *
 * Solo dibuja: recibe listas y devuelve intenciones. Es la misma costura que
 * `ListaDeCatalogo` y `Mostrador`, y sirve para lo mismo — mirarla en el banco
 * sin levantar Electron.
 */

/** Lo que espera saber quién lo hizo antes de escribirse. */
interface Pendiente {
  orden: OrdenDelTablero;
  estado: OrderStatus;
  motivo?: string;
}

export interface TableroDeOrdenesProps {
  ordenes: readonly OrdenDelTablero[];
  /** A quién se le puede atribuir un cambio. Sin esta lista no se puede mover nada. */
  empleados: readonly Empleado[];
  /** El reloj de quien mira, ya corregido. Entra para poder congelarlo. */
  ahora: number;
  aviso?: string;
  /**
   * UN SOLO CAMBIO PARA LOS DOS CAMINOS. Avanzar y anular son la misma
   * escritura con distinto destino —el motivo solo viaja cuando se anula—, y
   * partirla en dos props hacía que el autor tuviera que enchufarse dos veces.
   */
  alCambiar: (
    orden: OrdenDelTablero,
    estado: OrderStatus,
    porQuien: string,
    motivo?: string
  ) => void;
  alReimprimir: (orden: OrdenDelTablero) => void;
  /**
   * QUÉ LLEVA LA ORDEN, cuando se puede leer. Entra como función y no como
   * datos porque el ticket es una consulta APARTE —una por orden— y este
   * componente no habla con la réplica: recibe listas y dibuja.
   *
   * Sin ella no aparece el botón. Es lo que deja mirar el tablero en el banco
   * sin inventar un ticket de mentira.
   */
  detalle?: (orden: OrdenDelTablero) => ReactNode;
  /**
   * POR DÓNDE PASÓ Y QUIÉN LA MOVIÓ. Otra consulta por orden, y por eso entra
   * igual que el ticket: **a pedido**. Traer el recorrido de las treinta
   * órdenes del día para pintar cinco columnas serían cientos de filas por el
   * IPC cada vez que alguien mueve una tarjeta, para algo que casi nadie abre.
   */
  historial?: (orden: OrdenDelTablero) => ReactNode;
}

export function TableroDeOrdenes({
  ordenes,
  empleados,
  ahora,
  aviso = '',
  alCambiar,
  alReimprimir,
  detalle,
  historial
}: TableroDeOrdenesProps) {
  const raiz = useRef<HTMLDivElement>(null);
  const [viendo, setViendo] = useState<string | null>(null);
  const [abiertas, setAbiertas] = useState<readonly OrderStatus[]>([]);
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  /** Lo que este componente puede decir solo, sin ir a escribir para enterarse. */
  const [queja, setQueja] = useState('');

  const columnas = armarElTablero(ordenes);
  const enCurso = columnas
    .filter((c) => !c.guardada)
    .reduce((suma, c) => suma + c.ordenes.length, 0);

  /**
   * El paso previo a escribir: se guarda la intención y se pregunta el autor.
   *
   * LA PUERTA SE COMPRUEBA ACÁ TAMBIÉN. `canTransition` es la tabla del README
   * 5.20, la misma que corren la escritura local y el RPC. Preguntarlo antes de
   * abrir el diálogo evita el peor camino posible: elegir a la persona, cerrar,
   * y recién ahí ver un error que ya se sabía de antemano.
   */
  const preguntarQuien = useCallback(
    (orden: OrdenDelTablero, estado: OrderStatus, motivo?: string): void => {
      setQueja('');
      if (orden.estado === estado) return;
      if (!canTransition(orden.estado, estado, 'employee')) {
        setQueja(
          `Una orden ${COMO_SE_DICE[orden.estado]?.toLowerCase() ?? orden.estado} no puede pasar a ${
            COMO_SE_DICE[estado]?.toLowerCase() ?? estado
          }.`
        );
        return;
      }
      setPendiente(motivo === undefined ? { orden, estado } : { orden, estado, motivo });
    },
    []
  );

  const alSoltar = useCallback(
    (ordenId: string, estado: OrderStatus): void => {
      const orden = ordenes.find((o) => o.id === ordenId);
      if (orden === undefined) return;
      preguntarQuien(orden, estado);
    },
    [ordenes, preguntarQuien]
  );

  const { agarrada, registrar, agarrar } = usarArrastre(raiz, alSoltar);

  const estaAbierta = (estado: OrderStatus, guardada: boolean): boolean =>
    !guardada || abiertas.includes(estado);

  return (
    <div className="ordenes">
      <header className="ordenes-encabezado">
        <h1>Órdenes</h1>
        <div className="ordenes-resumen">
          <span>{enCurso === 1 ? '1 en curso' : `${String(enCurso)} en curso`}</span>
          {/* Lo vendido no cuenta lo anulado (README 5.12). Lo entregado sí:
              se entregó porque se vendió. */}
          <Cifra tamano="total">{formatearColones(totalVendido(ordenes))}</Cifra>
        </div>
      </header>

      {aviso === '' && queja === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{aviso === '' ? queja : aviso}</span>
        </Estado>
      )}

      {ordenes.length === 0 ? (
        <Panel>
          <p>Todavía no se cobró ninguna orden hoy.</p>
        </Panel>
      ) : null}

      <div className="tablero" ref={raiz} data-arrastrando={agarrada === null ? 'no' : 'si'}>
        {columnas.map((columna) => (
          <ColumnaDelTablero
            key={columna.estado}
            columna={columna}
            abierta={estaAbierta(columna.estado, columna.guardada)}
            alAbrirColumna={() =>
              setAbiertas((puestas) =>
                puestas.includes(columna.estado)
                  ? puestas.filter((e) => e !== columna.estado)
                  : [...puestas, columna.estado]
              )
            }
            encima={agarrada?.encima === columna.estado}
            arrastrando={agarrada !== null}
            /* La de anuladas ni se registra ni dice «Soltá acá». Ver arriba. */
            recibe={columna.estado !== 'cancelled'}
            registrar={
              columna.estado === 'cancelled' ? () => undefined : registrar(columna.estado)
            }
          >
            {columna.ordenes.map((orden) => (
              <TarjetaDeOrden
                key={orden.id}
                orden={orden}
                ahora={ahora}
                abierta={viendo === orden.id}
                agarrada={agarrada?.ordenId === orden.id}
                alAbrir={() => setViendo(viendo === orden.id ? null : orden.id)}
                alAvanzar={(estado) => preguntarQuien(orden, estado)}
                alAnular={(motivo) => preguntarQuien(orden, 'cancelled', motivo)}
                alReimprimir={() => alReimprimir(orden)}
                alAgarrar={(evento) => agarrar(orden.id, evento)}
                {...(detalle === undefined ? {} : { detalle: detalle(orden) })}
                {...(historial === undefined ? {} : { historial: historial(orden) })}
              />
            ))}
          </ColumnaDelTablero>
        ))}

        {/*
          EL FANTASMA. La tarjeta de verdad se queda en su columna, apagada, y
          lo que sigue al dedo es esta copia — dibujada en la raíz del tablero,
          que no recorta, y no adentro de una columna que sí (`overflow`).
          Posicionada contra el tablero y no contra la ventana: `position:
          fixed` en una vista lo rechaza `check-shells`, y contra el tablero
          resultó además lo correcto.
        */}
        {agarrada === null ? null : (
          <div
            className="tablero-fantasma"
            style={{ left: agarrada.x, top: agarrada.y, width: agarrada.ancho }}
            aria-hidden="true"
          >
            <span className="orden-tarjeta-numero">
              Orden {ordenes.find((o) => o.id === agarrada.ordenId)?.numero ?? ''}
            </span>
          </div>
        )}
      </div>

      {pendiente === null ? null : (
        <QuienLoHizo
          titulo={`Orden ${pendiente.orden.numero} → ${
            COMO_SE_DICE[pendiente.estado] ?? pendiente.estado
          }${pendiente.motivo === undefined ? '' : ` · ${pendiente.motivo}`}`}
          empleados={empleados}
          alCerrar={() => setPendiente(null)}
          alElegir={(porQuien) => {
            setPendiente(null);
            alCambiar(pendiente.orden, pendiente.estado, porQuien, pendiente.motivo);
          }}
        />
      )}
    </div>
  );
}
