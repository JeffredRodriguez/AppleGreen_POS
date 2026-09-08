import type { PointerEvent as EventoDePuntero } from 'react';
import { Boton, Cifra } from '@agk/ui-glass';
import { formatearColones } from '@agk/core';
import type { OrdenDelTablero, OrderStatus } from '@agk/core';
import { COMO_SE_DICE, haceCuanto, siguientePaso, sinPagar, tonoDeLaEspera } from './tablero.js';

/**
 * UNA ORDEN EN EL TABLERO.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LA TARJETA NO SE ABRE: ABRE UN DIÁLOGO.
 *
 * La primera versión desplegaba el ticket y el recorrido ADENTRO de la tarjeta,
 * y en una columna que mide un cuarto del tablero eso se veía mal de tres
 * formas a la vez: el ticket —48 columnas de monoespaciada— aparecía con su
 * propia barra de desplazamiento horizontal, el recorrido cortaba los nombres
 * en «Ja…», y los botones de abajo quedaban fuera de la vista, así que **anular
 * no se podía**.
 *
 * La tarjeta se queda con lo que se mira de lejos —el número, la espera, el
 * total— y todo lo demás se abre en un diálogo, que tiene el ancho de la
 * pantalla y no el de la columna. Los diálogos los dibuja el tablero y no esta
 * tarjeta: adentro de una columna con `overflow` quedarían recortados contra su
 * propio borde.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * DOS CAMINOS PARA MOVERLA, a propósito. El botón la manda al paso siguiente
 * del camino normal —el 90 % de los movimientos— y arrastrarla la lleva a
 * cualquier columna, incluso hacia atrás. Los dos preguntan quién la movió.
 */
export interface TarjetaDeOrdenProps {
  orden: OrdenDelTablero;
  /** El reloj de quien mira, ya corregido. Entra para poder congelarlo. */
  ahora: number;
  /** Está en la mano: se apaga, para que se vea de dónde salió. */
  agarrada: boolean;
  /**
   * SU CUENTA, cuando viaja con otras órdenes. Ausente = es una orden suelta y
   * no hay nada que agrupar.
   */
  cuenta?: { rondas: number; cobrada: boolean };
  alAvanzar: (estado: OrderStatus) => void;
  alVer: () => void;
  alAnular: () => void;
  alAgarrar: (evento: EventoDePuntero<HTMLElement>) => void;
}

export function TarjetaDeOrden({
  orden,
  ahora,
  agarrada,
  cuenta,
  alAvanzar,
  alVer,
  alAnular,
  alAgarrar
}: TarjetaDeOrdenProps) {
  const paso = siguientePaso(orden.estado);
  const anulada = orden.estado === 'cancelled';
  /*
   * LA FILA QUE SE OLVIDA: la cuenta ya se cobró y esta ronda sigue sin salir.
   * El cliente pagó y se fue; su comida está en el tablero sin nada que la
   * distinga de las que todavía no se cobraron.
   */
  const faltaEntregar =
    cuenta !== undefined && cuenta.cobrada && orden.estado !== 'delivered' && !anulada;
  /*
   * LA OTRA MITAD DE LO MISMO: esta todavía no se cobró. Las dos no pueden
   * pasar juntas —una cuenta cobrada no debe nada—, así que la tarjeta dice una
   * o la otra, nunca las dos.
   */
  const deben = sinPagar(orden);

  return (
    <article
      className="orden-tarjeta"
      data-agarrada={agarrada ? 'si' : 'no'}
      data-estado={orden.estado}
      data-falta-entregar={faltaEntregar ? 'si' : 'no'}
      onPointerDown={alAgarrar}
    >
      <div className="orden-tarjeta-cabeza">
        {/* «Orden 42» y no «42» a secas: en una tarjeta donde también hay un
            monto y un reloj, un número suelto no dice cuál de los tres es. */}
        <span className="orden-tarjeta-numero">Orden {orden.numero}</span>
        <div className="orden-tarjeta-plata">
          {/* SIN PAGAR VA PEGADO AL MONTO, no en otro renglón: es lo que ese
              número quiere decir. Una orden normal nace pagada —se cobra en el
              mostrador y recién ahí se escribe—, así que ₡12 300 en una tarjeta
              es plata que ya entró; en una cuenta abierta, no. Sin esta
              etiqueta las dos se ven igual. */}
          {deben ? <span className="orden-tarjeta-deuda">Sin pagar</span> : null}
          <Cifra>{formatearColones(orden.total)}</Cifra>
        </div>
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

      {/* UNA SOLA ETIQUETA DE CUENTA, no dos. Cuando falta entregar lo dice; el
          resto del tiempo dice de cuántas es, que es lo que hace falta para
          reconocer las hermanas repartidas entre las columnas. */}
      {cuenta === undefined ? null : (
        <span className="orden-tarjeta-cuenta" data-urgente={faltaEntregar ? 'si' : 'no'}>
          {faltaEntregar
            ? 'Cuenta cobrada · falta entregar'
            : `Cuenta de ${String(cuenta.rondas)} órdenes`}
        </span>
      )}

      {/* El motivo de la anulada es lo único que esa columna tiene para decir:
          va adelante, no detrás de "Ver". */}
      {anulada ? (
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
        <Boton variante="fantasma" onClick={alVer}>
          Ver
        </Boton>
        {/* ANULAR ESTÁ EN LA TARJETA, no escondido detrás de "Ver". Es la salida
            de un error y los errores se descubren mirando el tablero, no
            abriendo la orden. Va en fantasma y no en rojo: cinco botones de
            peligro en una columna hacen que el tablero se lea como una alarma.
            El rojo aparece en el diálogo, que es donde se decide.

            Una orden ya anulada no se vuelve a anular: `cancelled` no va a
            ningún lado (README 5.20). */}
        {anulada ? null : (
          <Boton variante="fantasma" onClick={alAnular}>
            Anular
          </Boton>
        )}
      </div>
    </article>
  );
}
