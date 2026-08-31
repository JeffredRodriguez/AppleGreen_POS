import { useState } from 'react';
import { Boton } from '@agk/ui-glass';
import { Login } from '../src/app/Login';

/**
 * El Login con un rechazo de mentira.
 *
 * La pantalla no valida nada —eso es de `auth-pin`, en F1—, asi que la unica
 * forma de VER el estado de error es que alguien lo decida desde afuera. Ese
 * alguien, hoy, es este archivo.
 */

/** Cada PIN es una persona: es justo lo que hace `auth-pin`. Que sean unicos
    no es cosmetico — de eso depende que el rastro apunte a quien fue. */
const GENTE_DE_MENTIRA: Record<string, string> = {
  '123456': 'Jafet Duarte',
  '654321': 'María Solís'
};

export function LoginEjemplo() {
  // Cadena vacia y no undefined: con exactOptionalPropertyTypes, pasar
  // undefined a una prop opcional no compila, y aca 'sin error' y 'error
  // vacio' significan lo mismo.
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aceptado, setAceptado] = useState(false);
  const [hayRed, setHayRed] = useState(true);
  const [dentro, setDentro] = useState<string | null>(null);

  const alEntrar = (pin: string) => {
    setOcupado(true);
    // Una espera para poder mirar el estado 'ocupado', que en la app de verdad
    // lo va a marcar la llamada a la edge function.
    window.setTimeout(() => {
      setOcupado(false);
      const quien = GENTE_DE_MENTIRA[pin];
      if (quien === undefined) {
        setError('PIN incorrecto. Probá de nuevo.');
        return;
      }
      // Primero el verde y despues la app: el acierto se confirma antes de que
      // cambie la pantalla, igual que en el demo.
      setError('');
      setAceptado(true);
      window.setTimeout(() => setDentro(quien), 700);
    }, 450);
  };

  return (
    <>
      <div className="mando mando-abajo">
        <div className="mando-grupo">
          <span>Red</span>
          <div className="mando-opciones">
            <Boton variante={hayRed ? 'acento' : 'normal'} onClick={() => setHayRed(true)}>
              hay
            </Boton>
            <Boton variante={hayRed ? 'normal' : 'acento'} onClick={() => setHayRed(false)}>
              sin red
            </Boton>
          </div>
        </div>
        <div className="mando-grupo">
          <span>Entran 123456 y 654321</span>
          <div className="mando-opciones">
            <Boton
              variante="fantasma"
              onClick={() => { setDentro(null); setError(''); setAceptado(false); }}
            >
              reiniciar
            </Boton>
          </div>
        </div>
      </div>

      {dentro === null ? (
        <Login
          alEntrar={alEntrar}
          error={error}
          ocupado={ocupado}
          aceptado={aceptado}
          hayRed={hayRed}
          version="1.5.0"
        />
      ) : (
        <p className="aviso" role="status">
          Entró {dentro}. El PIN dijo quién es; acá arrancaría la app.
        </p>
      )}
    </>
  );
}
