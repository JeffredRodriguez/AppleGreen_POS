import { useState } from 'react';
import type { ReactNode } from 'react';
import { Boton, Cifra, Estado, Panel } from '@agk/ui-glass';
import { MOTIVOS_DE_ANULACION, formatearColones, totalVendido } from '@agk/core';
import type { OrdenDelTablero, OrderStatus } from '@agk/core';
import { COMO_SE_DICE, armarElTablero, haceCuanto, siguientePaso, tonoDeLaEspera } from './tablero.js';

/**
 * EL TABLERO DE ÓRDENES.
 *
 * Lo que hace falta saber de un vistazo: cuál toca, hace cuánto que espera, y
 * cuánto se lleva vendido. Nada más — esta pantalla se mira de lejos, entre
 * dos cosas, no se estudia.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * NO ES UN KANBAN DE TRES COLUMNAS.
 *
 * Con treinta órdenes en el día, tres columnas dejan dos casi vacías y una
 * llena, y en un monitor de mostrador cada columna queda del ancho de un
 * dedo. Una sola lista ordenada —lo que hay que empezar arriba— muestra lo
 * mismo y se lee de reojo.
 *
 * ANULAR PIDE MOTIVO Y NO ADMITE TEXTO LIBRE. El motivo es lo que hace
 * contable una anulación (README 5.12): con texto libre, "se equivocó" y
 * "error" son dos cosas distintas en el reporte de fin de mes, y el dueño que
 * quiere saber cuánto se pierde por errores de cocina no lo puede contar.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Solo dibuja: recibe la lista y devuelve intenciones. Es la misma costura que
 * `ListaDeCatalogo` y `Mostrador`, y sirve para lo mismo — mirarla en el banco
 * sin levantar Electron.
 */

export interface TableroDeOrdenesProps {
  ordenes: readonly OrdenDelTablero[];
  /** El reloj de quien mira, ya corregido. Entra para poder congelarlo. */
  ahora: number;
  aviso?: string;
  alAvanzar: (orden: OrdenDelTablero, estado: OrderStatus) => void;
  alAnular: (orden: OrdenDelTablero, motivo: string) => void;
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
}

export function TableroDeOrdenes({
  ordenes,
  ahora,
  aviso = '',
  alAvanzar,
  alAnular,
  alReimprimir,
  detalle
}: TableroDeOrdenesProps) {
  const [anulando, setAnulando] = useState<string | null>(null);
  const [viendo, setViendo] = useState<string | null>(null);
  const { activas, anuladas } = armarElTablero(ordenes);

  return (
    <div className="ordenes">
      <header className="ordenes-encabezado">
        <h1>Órdenes</h1>
        <div className="ordenes-resumen">
          <span>
            {activas.length === 1 ? '1 en curso' : `${String(activas.length)} en curso`}
          </span>
          {/* Lo vendido no cuenta lo anulado (README 5.12). */}
          <Cifra tamano="total">{formatearColones(totalVendido(ordenes))}</Cifra>
        </div>
      </header>

      {aviso === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{aviso}</span>
        </Estado>
      )}

      {ordenes.length === 0 ? (
        <Panel>
          <p>Todavía no se cobró ninguna orden hoy.</p>
        </Panel>
      ) : null}

      {activas.map((orden) => (
        <Panel key={orden.id} nivel={orden.estado === 'pending' ? 'elevada' : 'panel'}>
          <div className="orden-fila">
            <div className="orden-fila-quien">
              {/* «Orden 42» y no «42» a secas: en una fila donde tambien hay
                  un monto y un reloj, un numero suelto no dice cual de los
                  tres es. */}
              <span className="orden-fila-numero">Orden {orden.numero}</span>
              <span className="orden-fila-cuando" data-tono={tonoDeLaEspera(orden, ahora)}>
                {haceCuanto(orden, ahora)}
              </span>
              {orden.cliente === null ? null : (
                <span className="orden-fila-cliente">{orden.cliente}</span>
              )}
              {/* PARA LLEVAR SE DICE, PARA COMER AQUÍ NO. Es lo que cambia lo
                  que hay que hacer al terminarla —empacar o emplatar— y decir
                  el caso normal en cada fila lo convierte en ruido que se deja
                  de leer, justo el día que una diga otra cosa. */}
              {orden.tipo === 'dine_in' ? null : (
                <span className="orden-fila-tipo">{COMO_SE_DICE[orden.tipo] ?? orden.tipo}</span>
              )}
            </div>

            <Estado
              forma="punto"
              tono={orden.estado === 'ready' ? 'ok' : 'neutro'}
              hueco={orden.estado === 'pending'}
            >
              <span>{COMO_SE_DICE[orden.estado] ?? orden.estado}</span>
            </Estado>

            <Cifra>{formatearColones(orden.total)}</Cifra>

            <div className="orden-fila-acciones">
              {(() => {
                const paso = siguientePaso(orden.estado);
                return paso === null ? null : (
                  <Boton variante="normal" onClick={() => alAvanzar(orden, paso.estado)}>
                    {paso.texto}
                  </Boton>
                );
              })()}
              {detalle === undefined ? null : (
                <Boton
                  variante="fantasma"
                  aria-expanded={viendo === orden.id}
                  onClick={() => setViendo(viendo === orden.id ? null : orden.id)}
                >
                  {viendo === orden.id ? 'Cerrar' : 'Ver'}
                </Boton>
              )}
              <Boton variante="fantasma" onClick={() => alReimprimir(orden)}>
                Reimprimir
              </Boton>
              <Boton
                variante="peligro"
                onClick={() => setAnulando(anulando === orden.id ? null : orden.id)}
              >
                Anular
              </Boton>
            </div>
          </div>

          {viendo === orden.id && detalle !== undefined ? (
            <div className="orden-detalle">{detalle(orden)}</div>
          ) : null}

          {anulando === orden.id ? (
            <div className="orden-anular">
              <span>¿Por qué se anula?</span>
              <div className="orden-anular-motivos">
                {MOTIVOS_DE_ANULACION.map((motivo) => (
                  <Boton
                    key={motivo}
                    variante="fantasma"
                    onClick={() => {
                      setAnulando(null);
                      alAnular(orden, motivo);
                    }}
                  >
                    {motivo}
                  </Boton>
                ))}
              </div>
            </div>
          ) : null}
        </Panel>
      ))}

      {anuladas.length === 0 ? null : (
        <section className="ordenes-anuladas">
          <h2>Anuladas hoy</h2>
          {anuladas.map((orden) => (
            <div className="orden-anulada" key={orden.id}>
              <span className="orden-fila-numero">Orden {orden.numero}</span>
              <span className="orden-fila-cliente">
                {orden.motivoDeAnulacion ?? 'sin motivo anotado'}
              </span>
              <Cifra tamano="tenue">{formatearColones(orden.total)}</Cifra>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
