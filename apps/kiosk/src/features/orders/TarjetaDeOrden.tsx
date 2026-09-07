import { useState } from 'react';
import type { PointerEvent as EventoDePuntero, ReactNode } from 'react';
import { Boton, Cifra } from '@agk/ui-glass';
import { MOTIVOS_DE_ANULACION, formatearColones } from '@agk/core';
import type { OrdenDelTablero, OrderStatus } from '@agk/core';
import { COMO_SE_DICE, haceCuanto, siguientePaso, tonoDeLaEspera } from './tablero.js';

/**
 * UNA ORDEN EN EL TABLERO.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * DOS CAMINOS PARA LO MISMO, A PROPÓSITO.
 *
 * El botón la manda al estado siguiente —que es el 90 % de los movimientos— y
 * arrastrarla la lleva a cualquier columna. Quien no sepa arrastrar nunca se
 * entera de que existe; quien ya lo tenga en el dedo no tiene que buscar el
 * botón. Los dos preguntan quién la movió: es el mismo rastro, y un camino que
 * no preguntara sería el que todo el mundo usa para saltarse la pregunta.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * LO DE ADELANTE ES LO QUE SE MIRA DE LEJOS: el número, la espera y el total.
 * Todo lo demás —qué lleva, por dónde pasó, reimprimir, anular— vive detrás de
 * "Ver". Una tarjeta con seis botones convierte una columna en un formulario, y
 * este tablero se mira entre dos cosas, no se estudia.
 */
export interface TarjetaDeOrdenProps {
  orden: OrdenDelTablero;
  /** El reloj de quien mira, ya corregido. Entra para poder congelarlo. */
  ahora: number;
  abierta: boolean;
  /** Está en la mano: se apaga, para que se vea de dónde salió. */
  agarrada: boolean;
  alAbrir: () => void;
  alAvanzar: (estado: OrderStatus) => void;
  alAnular: (motivo: string) => void;
  alReimprimir: () => void;
  /** Qué lleva la orden. Ausente = no se ofrece (el banco, sin réplica). */
  detalle?: ReactNode;
  /** Por dónde pasó y quién la movió. Ausente = no se ofrece. */
  historial?: ReactNode;
  alAgarrar: (evento: EventoDePuntero<HTMLElement>) => void;
}

export function TarjetaDeOrden({
  orden,
  ahora,
  abierta,
  agarrada,
  alAbrir,
  alAvanzar,
  alAnular,
  alReimprimir,
  detalle,
  historial,
  alAgarrar
}: TarjetaDeOrdenProps) {
  const [anulando, setAnulando] = useState(false);
  const paso = siguientePaso(orden.estado);

  return (
    <article
      className="orden-tarjeta"
      data-agarrada={agarrada ? 'si' : 'no'}
      data-estado={orden.estado}
      onPointerDown={alAgarrar}
    >
      <div className="orden-tarjeta-cabeza">
        {/* «Orden 42» y no «42» a secas: en una tarjeta donde también hay un
            monto y un reloj, un número suelto no dice cuál de los tres es. */}
        <span className="orden-tarjeta-numero">Orden {orden.numero}</span>
        <Cifra>{formatearColones(orden.total)}</Cifra>
      </div>

      <div className="orden-tarjeta-datos">
        <span className="orden-tarjeta-cuando" data-tono={tonoDeLaEspera(orden, ahora)}>
          {haceCuanto(orden, ahora)}
        </span>
        {orden.cliente === null ? null : (
          <span className="orden-tarjeta-cliente">{orden.cliente}</span>
        )}
        {/* PARA LLEVAR SE DICE, PARA COMER AQUÍ NO. Es lo que cambia qué hay
            que hacer al terminarla —empacar o emplatar— y decir el caso normal
            en cada tarjeta lo convierte en ruido que se deja de leer, justo el
            día que una diga otra cosa. */}
        {orden.tipo === 'dine_in' ? null : (
          <span className="orden-tarjeta-tipo">{COMO_SE_DICE[orden.tipo] ?? orden.tipo}</span>
        )}
      </div>

      {/* El motivo de la anulada es lo único que esa columna tiene para decir:
          va adelante, no detrás de "Ver". */}
      {orden.estado === 'cancelled' ? (
        <p className="orden-tarjeta-motivo">
          {orden.motivoDeAnulacion ?? 'sin motivo anotado'}
        </p>
      ) : null}

      <div className="orden-tarjeta-acciones">
        {paso === null ? null : (
          <Boton variante="normal" onClick={() => alAvanzar(paso.estado)}>
            {paso.texto}
          </Boton>
        )}
        {detalle === undefined && historial === undefined ? null : (
          <Boton variante="fantasma" aria-expanded={abierta} onClick={alAbrir}>
            {abierta ? 'Cerrar' : 'Ver'}
          </Boton>
        )}
      </div>

      {abierta ? (
        <div className="orden-tarjeta-fondo">
          {detalle}
          {historial}

          <div className="orden-tarjeta-mas">
            <Boton variante="fantasma" onClick={alReimprimir}>
              Reimprimir
            </Boton>
            {/* Una orden ya anulada no se vuelve a anular: `cancelled` no va a
                ningún lado (README 5.20), y el botón daría siempre el mismo
                error. */}
            {orden.estado === 'cancelled' ? null : (
              <Boton variante="peligro" onClick={() => setAnulando(!anulando)}>
                Anular
              </Boton>
            )}
          </div>

          {/* ANULAR PIDE MOTIVO Y NO ADMITE TEXTO LIBRE. El motivo es lo que
              hace contable una anulación (README 5.12): con texto libre, "se
              equivocó" y "error" son dos cosas distintas en el reporte de fin
              de mes, y el dueño que quiere saber cuánto se pierde por errores
              de cocina no lo puede contar. */}
          {anulando ? (
            <div className="orden-anular">
              <span>¿Por qué se anula?</span>
              <div className="orden-anular-motivos">
                {MOTIVOS_DE_ANULACION.map((motivo) => (
                  <Boton
                    key={motivo}
                    variante="fantasma"
                    onClick={() => {
                      setAnulando(false);
                      alAnular(motivo);
                    }}
                  >
                    {motivo}
                  </Boton>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
