import { useState } from 'react';
import { Boton } from '@agk/ui-glass';
import { CortinaDeArranque } from '../src/app/CortinaDeArranque';

/**
 * LA CORTINA DE ARRANQUE, EN UN MARCO.
 *
 * Dura lo que tarda la app en estar lista —en esta máquina, menos de un
 * segundo—, así que en la app de verdad no hay forma de mirarla con calma: se
 * fue antes de que uno llegue a verla. Acá se vuelve a poner sola en cuanto se
 * va, y así se puede mirar en las dos paletas y con los cuatro ejes.
 *
 * Adentro de un marco y no encima del banco: la cortina es `position: fixed`
 * porque ES la ventana de la app, y suelta acá taparía el mando con el que se
 * la está mirando. El marco la vuelve `absolute` (ver `banco.css`), que es la
 * única diferencia con la de verdad.
 *
 * El interruptor de abajo apaga el paso de "el proceso principal contestó" —lo
 * que pasaría con un main colgado— para poder mirar el otro camino: la barra se
 * queda en dos tercios, y a los cinco segundos la app abre igual con un aviso
 * en la consola. Es el caso que decide si esto es una cortina o una caja
 * registradora que no vende.
 */
export function CortinaEjemplo() {
  const [pase, setPase] = useState(0);
  const [contesta, setContesta] = useState(true);

  return (
    <>
      <div className="mando mando-abajo">
        <div className="mando-grupo">
          <span>El proceso principal</span>
          <div className="mando-opciones">
            <Boton
              variante={contesta ? 'acento' : 'normal'}
              onClick={() => {
                setContesta(true);
                setPase((p) => p + 1);
              }}
            >
              contesta
            </Boton>
            <Boton
              variante={contesta ? 'normal' : 'acento'}
              onClick={() => {
                setContesta(false);
                setPase((p) => p + 1);
              }}
            >
              colgado
            </Boton>
          </div>
        </div>
        <div className="mando-grupo">
          <span>Se vuelve a poner sola al irse</span>
          <div className="mando-opciones">
            <Boton variante="fantasma" onClick={() => setPase((p) => p + 1)}>
              otra vez
            </Boton>
          </div>
        </div>
      </div>

      <div className="banco-ventana">
        <CortinaDeArranque
          key={pase}
          maquinaLista={contesta}
          version="1.5.0"
          /* En la app esto la desmonta. Acá la vuelve a montar, que es lo que
             hace que se pueda mirar más de una vez sin recargar la página. */
          alTerminar={() => setPase((p) => p + 1)}
        />
      </div>
    </>
  );
}
