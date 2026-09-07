import { useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Cifra, Estado, Panel } from '@agk/ui-glass';
import { canTransition, formatearColones, totalVendido } from '@agk/core';
import type { Empleado, OrdenDelTablero, OrderStatus } from '@agk/core';
import {
  COMO_SE_DICE,
  armarElTablero,
  cuentaCobrada,
  rondasDeLaCuenta,
  vieneDeUnaCuenta
} from './tablero.js';
import { ColumnaDelTablero } from './ColumnaDelTablero.js';
import { DetalleDeLaOrden } from './DetalleDeLaOrden.js';
import { MotivoDeAnulacion } from './MotivoDeAnulacion.js';
import { QuienLoHizo } from './QuienLoHizo.js';
import { TarjetaDeOrden } from './TarjetaDeOrden.js';
import { usarArrastre } from './usarArrastre.js';

/**
 * EL TABLERO DE ÓRDENES.
 *
 * Cinco columnas en cuatro huecos: pendiente, en preparación y lista se llevan
 * uno cada una, y entregada y anulada comparten el cuarto, una encima de la
 * otra. Son las dos que solo acumulan; darles una franja entera a cada una era
 * gastar la mitad del tablero en lo que ya está resuelto.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ERA UNA LISTA, Y EL ARGUMENTO PARA QUE LO FUERA SIGUE SIENDO CIERTO.
 *
 * Decía: con treinta órdenes en el día, tres columnas dejan dos casi vacías y
 * una llena, y en un monitor de mostrador cada columna queda del ancho de un
 * dedo. Eso pasa igual hoy — lo que cambió es que ahora hay con qué. Las
 * columnas hacen scroll por dentro, así que la llena no estira el tablero; y
 * las dos que solo acumulan comparten un hueco. El porqué está en `tablero.ts`.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * SE MUEVE A CUALQUIER COLUMNA, EN CUALQUIER DIRECCIÓN. Los cuatro estados
 * vivos son de cocina, no de dinero: pasar de "lista" a "en preparación" no
 * cobra ni devuelve nada, y quien tocó "Empezar" en la tarjeta equivocada tiene
 * que poder devolverla. Antes la única salida era anularla — contar una pérdida
 * por un toque de más.
 *
 * A LA COLUMNA DE ANULADAS NO SE ARRASTRA, y es la única que no recibe. Anular
 * pide motivo tipificado (README 5.12) y devuelve el efectivo del cajón: un
 * gesto de un dedo que puede hacerse sin querer no es la puerta para eso.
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
   * Sin ella no aparece el bloque. Es lo que deja mirar el tablero en el banco
   * sin inventar un ticket de mentira.
   */
  detalle?: (orden: OrdenDelTablero) => ReactNode;
  /**
   * POR DÓNDE PASÓ Y QUIÉN LA MOVIÓ. Otra consulta por orden, y por eso entra
   * igual que el ticket: **a pedido**. Traer el recorrido de las treinta
   * órdenes del día para pintar el tablero serían cientos de filas por el IPC
   * cada vez que alguien mueve una tarjeta, para algo que casi nadie abre.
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
  /*
   * LOS TRES DIÁLOGOS VIVEN ACÁ, no adentro de la tarjeta. Una tarjeta está
   * dentro de una columna con `overflow`, así que un diálogo abierto desde ahí
   * quedaría recortado contra el borde de su propia columna.
   */
  const [viendo, setViendo] = useState<OrdenDelTablero | null>(null);
  const [anulando, setAnulando] = useState<OrdenDelTablero | null>(null);
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const [abiertas, setAbiertas] = useState<readonly OrderStatus[]>([]);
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

  const alternar = (estado: OrderStatus): void =>
    setAbiertas((puestas) =>
      puestas.includes(estado) ? puestas.filter((e) => e !== estado) : [...puestas, estado]
    );

  /** La etiqueta de cuenta de una tarjeta, o nada si es una orden suelta. */
  const suCuenta = (orden: OrdenDelTablero): { rondas: number; cobrada: boolean } | undefined =>
    vieneDeUnaCuenta(ordenes, orden)
      ? {
          rondas: rondasDeLaCuenta(ordenes, orden.cuenta).length,
          cobrada: cuentaCobrada(ordenes, orden.cuenta)
        }
      : undefined;

  const dibujarColumna = (columna: (typeof columnas)[number]): ReactNode => (
    <ColumnaDelTablero
      key={columna.estado}
      columna={columna}
      abierta={estaAbierta(columna.estado, columna.guardada)}
      alAbrirColumna={() => alternar(columna.estado)}
      encima={agarrada?.encima === columna.estado}
      arrastrando={agarrada !== null}
      /* La de anuladas ni se registra ni dice «Soltá acá». Ver arriba. */
      recibe={columna.estado !== 'cancelled'}
      registrar={columna.estado === 'cancelled' ? () => undefined : registrar(columna.estado)}
    >
      {columna.ordenes.map((orden) => {
        const cuenta = suCuenta(orden);
        return (
          <TarjetaDeOrden
            key={orden.id}
            orden={orden}
            ahora={ahora}
            agarrada={agarrada?.ordenId === orden.id}
            {...(cuenta === undefined ? {} : { cuenta })}
            alAvanzar={(estado) => preguntarQuien(orden, estado)}
            alVer={() => setViendo(orden)}
            alAnular={() => setAnulando(orden)}
            alAgarrar={(evento) => agarrar(orden.id, evento)}
          />
        );
      })}
    </ColumnaDelTablero>
  );

  const deTrabajo = columnas.filter((c) => !c.guardada);
  const guardadas = columnas.filter((c) => c.guardada);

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
        {deTrabajo.map(dibujarColumna)}

        {/* EL CUARTO HUECO, con las dos que solo acumulan, una encima de la
            otra. A media tarde tienen cuarenta tarjetas que ya no piden nada:
            una franja entera para cada una sería medio tablero gastado en lo
            que ya está resuelto. */}
        <div className="tablero-guardadas">{guardadas.map(dibujarColumna)}</div>

        {/*
          EL FANTASMA. La tarjeta de verdad se queda en su columna, apagada, y
          lo que sigue al dedo es esta copia — dibujada en la raíz del tablero,
          que no recorta, y no adentro de una columna que sí (`overflow`).
          Posicionada contra el tablero y no contra la ventana: `position:
          fixed` en una vista lo rechaza `check-shells`.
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

      {viendo === null ? null : (
        <DetalleDeLaOrden
          orden={viendo}
          {...(detalle === undefined ? {} : { ticket: detalle(viendo) })}
          {...(historial === undefined ? {} : { historial: historial(viendo) })}
          alReimprimir={() => alReimprimir(viendo)}
          alAnular={() => {
            setAnulando(viendo);
            setViendo(null);
          }}
          alCerrar={() => setViendo(null)}
        />
      )}

      {anulando === null ? null : (
        <MotivoDeAnulacion
          orden={anulando}
          alCerrar={() => setAnulando(null)}
          alElegir={(motivo) => {
            const orden = anulando;
            setAnulando(null);
            preguntarQuien(orden, 'cancelled', motivo);
          }}
        />
      )}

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
