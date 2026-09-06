import { useEffect, useRef, useState } from 'react';
import { Boton, Cifra, Panel } from '@agk/ui-glass';
import { formatearColones } from '@agk/core';
import type { Colones } from '@agk/core';

/**
 * LO QUE QUEDA EN PANTALLA DESPUÉS DE COBRAR.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ES UNA PANTALLA, NO UN RENGLÓN.
 *
 * Antes esto era una línea de texto en la cabecera de la orden, y estaba mal por
 * una razón concreta: el carrito se vacía en el mismo instante, así que lo que
 * queda a la vista es un mostrador en blanco con una frase chiquita arriba. El
 * número de orden —lo único que hay que decir en voz alta— competía por atención
 * con un catálogo entero.
 *
 * Acá ocupa la pantalla, se lee de lejos, y se va sola.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * EL VUELTO MANDA CUANDO HAY VUELTO. Es lo único de esta pantalla que hay que
 * hacer AHORA: contar plata y entregarla. El número de orden se dice después y
 * además queda impreso. Sin vuelto, el número pasa a ser lo grande.
 *
 * Y SE VA SOLA, pero con una barra que muestra cuánto falta. Un temporizador sin
 * barra hace que la pantalla desaparezca mientras alguien la lee — y quien lo
 * sufre no puede saber por qué. Con la barra, se ve venir; y si estorba, el
 * botón la salta.
 */

export interface CobradaProps {
  /** `K1-042`, ya armado. Puede faltar si la orden se reintentó. */
  numero: string | undefined;
  /** El nombre con el que se llama la orden, si lo dieron. */
  cliente: string | undefined;
  vuelto: Colones;
  /**
   * QUE PASO, en dos palabras.
   *
   * Cobrar no es lo unico que termina una orden: tambien se abre una cuenta, y
   * tambien se le suma una ronda a una que ya estaba. Las tres terminan en
   * esta pantalla, y decir "Cobrado" sobre las otras dos es decir que entro
   * plata que no entro — en una app de dinero eso no es redaccion.
   */
  hecho?: string;
  /** Cuántos segundos antes de volver al mostrador. */
  segundos?: number;
  alSeguir: () => void;
}

export function Cobrada({
  numero,
  cliente,
  vuelto,
  hecho = 'Cobrado',
  segundos = 12,
  alSeguir
}: CobradaProps) {
  const [restante, setRestante] = useState(segundos * 1000);

  /*
   * `alSeguir` EN UNA REFERENCIA, y no en las dependencias del efecto.
   *
   * El padre la recrea en cada render, y el padre re-renderiza solo —cada vez
   * que el catálogo o las promos bajan algo del sync—. Con la función en las
   * dependencias, cada uno de esos renders volvería a montar el reloj y la
   * cuenta no llegaría nunca a cero: la pantalla se quedaría puesta para
   * siempre en una PC con sync activo, que son todas.
   */
  const seguir = useRef(alSeguir);
  seguir.current = alSeguir;

  /*
   * EL RELOJ CORRE CON `Date.now()` Y NO SUMANDO INTERVALOS.
   *
   * Un `setInterval` que resta 100 ms por vuelta se atrasa cada vez que la
   * pestaña pierde el foco o el proceso se ocupa — y en una PC de mostrador eso
   * pasa. Midiendo contra el instante de arranque, la barra dice la verdad
   * aunque el intervalo llegue tarde.
   */
  useEffect(() => {
    const hasta = Date.now() + segundos * 1000;
    const tic = window.setInterval(() => {
      const falta = hasta - Date.now();
      setRestante(falta);
      if (falta <= 0) {
        window.clearInterval(tic);
        seguir.current();
      }
    }, 100);
    return () => window.clearInterval(tic);
  }, [segundos]);

  const queda = Math.max(0, Math.ceil(restante / 1000));
  const porcentaje = Math.max(0, Math.min(100, (restante / (segundos * 1000)) * 100));

  return (
    <div className="cobrada">
      <Panel nivel="elevada">
        <section className="cobrada-cuerpo">
          <span className="cobrada-hecho">{hecho}</span>

          {vuelto > 0 ? (
            <>
              <div className="cobrada-vuelto">
                <span className="cobrada-etiqueta">Entregá de vuelto</span>
                <Cifra tamano="total">{formatearColones(vuelto)}</Cifra>
              </div>
              <p className="cobrada-orden">
                {numero === undefined ? 'La orden' : `Orden ${numero}`}
                {cliente === undefined ? '' : ` · a nombre de ${cliente}`}
              </p>
            </>
          ) : (
            <>
              <div className="cobrada-vuelto">
                <span className="cobrada-etiqueta">
                  {numero === undefined ? 'Orden cobrada' : 'Orden'}
                </span>
                <Cifra tamano="total">{numero ?? '—'}</Cifra>
              </div>
              {cliente === undefined ? (
                <p className="cobrada-orden">Sin nombre: se llama por el número.</p>
              ) : (
                <p className="cobrada-orden">A nombre de {cliente}</p>
              )}
            </>
          )}

          <Boton variante="acento" peso="principal" ancho="completo" onClick={alSeguir}>
            Cobrar otra orden
          </Boton>

          <div className="cobrada-cuenta">
            {/* `aria-hidden`: el lector de pantalla no necesita una barra que se
                encoge, y anunciar los segundos cada décima sería insoportable.
                El texto de al lado ya lo dice, y en segundos enteros. */}
            <span
              className="cobrada-barra"
              style={{ width: `${String(porcentaje)}%` }}
              aria-hidden="true"
            />
            <span className="cobrada-falta">
              Vuelve al mostrador en {String(queda)} s
            </span>
          </div>
        </section>
      </Panel>
    </div>
  );
}
