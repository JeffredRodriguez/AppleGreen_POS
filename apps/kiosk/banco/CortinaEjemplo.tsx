import { useState } from 'react';
import { Boton } from '@agk/ui-glass';
import { CortinaDeArranque } from '../src/app/CortinaDeArranque';

/**
 * LA CORTINA DE ARRANQUE, EN UN MARCO.
 *
 * Dura lo que tarda la app en estar lista —en esta máquina, menos de un
 * segundo—, así que en la app de verdad no hay forma de mirarla con calma: se
 * fue antes de que uno llegue a verla. Acá se vuelve a poner con un botón.
 *
 * SE VUELVE A PONER CON UN BOTÓN Y NO SOLA, aunque sola sería más cómodo: la
 * cortina hace sonar la campanada al montarse, y una que se reinicia cada
 * segundo y medio convierte el banco en una alarma.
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
  const [puesta, setPuesta] = useState(true);
  const [contesta, setContesta] = useState(true);

  const otraVez = (): void => {
    setPase((p) => p + 1);
    setPuesta(true);
  };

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
                otraVez();
              }}
            >
              contesta
            </Boton>
            <Boton
              variante={contesta ? 'normal' : 'acento'}
              onClick={() => {
                setContesta(false);
                otraVez();
              }}
            >
              colgado
            </Boton>
          </div>
        </div>
        <div className="mando-grupo">
          <span>Dura lo que tarda: hay que volver a ponerla</span>
          <div className="mando-opciones">
            <Boton variante="normal" onClick={otraVez}>
              otra vez
            </Boton>
          </div>
        </div>
      </div>

      <div className="banco-ventana">
        {puesta ? (
          <CortinaDeArranque
            key={pase}
            maquinaLista={contesta}
            version="1.5.0"
            /* En la app esto la desmonta y aparece el login. Acá deja el marco
               vacío, que es lo mismo: la cortina cumplió. */
            alTerminar={() => setPuesta(false)}
          />
        ) : (
          <p className="banco-ventana-vacia">
            Se fue: acá ya estaría el login. Tocá «otra vez» para verla de nuevo.
          </p>
        )}
      </div>
    </>
  );
}
