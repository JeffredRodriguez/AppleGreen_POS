import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Cristal } from '@agk/ui-glass';
import { IconoBorrar } from './iconos.js';
import marca from './marca.png';
import { LARGO_PIN, agregarDigito, borrarDigito, digitoDeTecla, estaCompleto } from './pin.js';

export interface PropsLogin {
  /**
   * Se llama con el PIN completo, y nada mas: el PIN YA dice quien es. Quien
   * lo resuelve es `auth-pin` (F1), que devuelve la persona y su rol.
   *
   * Esto obliga a que los PIN sean unicos entre empleados. No es un detalle de
   * pantalla: si dos personas comparten PIN, `applied_by` y `cancelled_by`
   * apuntan a la persona equivocada, y ese rastro es todo el control que tiene
   * el negocio (README 5.8). Se hace cumplir al darlos de alta, en Ajustes.
   */
  alEntrar: (pin: string) => void;
  /** El rechazo lo redacta quien llama; aca solo se muestra. */
  error?: string;
  ocupado?: boolean;
  /** Ya entro. Los puntos se ponen en verde mientras arranca la app: el acierto
      se confirma antes de que cambie la pantalla. */
  aceptado?: boolean;
  /**
   * Sin red el login toma el otro camino, el de `offlineAuth.ts`, que solo
   * funciona si esa persona ya entro alguna vez en esta PC (README 5.8). Se
   * dice al entrar y no despues: el shell va a aparecer con secciones de menos,
   * y enterarse recien ahi se lee como que la app se rompio.
   */
  hayRed?: boolean;
  /** Version de la app, del proceso main. Sin ella el pie no la menciona. */
  version?: string;
}

const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/** Cuanto dura el sacudon. Se le pasa al CSS en vez de escribirlo dos veces. */
const MS_SACUDON = 400;

/**
 * La pantalla de entrada. Todavia sin auth: es la forma, no el motor.
 *
 * Cuatro decisiones que no son de gusto:
 *
 * 1. No se elige usuario. El PIN es la identidad: menos toques por turno y, de
 *    paso, la pantalla no publica quien trabaja en el local.
 * 2. El teclado en pantalla existe porque el monitor del kiosko puede no tener
 *    teclado fisico. El fisico igual funciona, y contempla el numpad con
 *    NumLock apagado (ver pin.ts).
 * 3. El sexto digito envia solo. No hay boton de confirmar: seria un toque de
 *    mas en la accion que mas se repite en el dia.
 * 4. El renglon de estado tiene alto fijo. Si creciera con el error, empujaria
 *    el teclado hacia abajo y el dedo caeria en la tecla equivocada.
 *
 * Un solo <Cristal>: la tarjeta. Es toda la frontera de blur en reposo.
 */
export function Login({
  alEntrar,
  error,
  ocupado = false,
  aceptado = false,
  hayRed = true,
  version
}: PropsLogin) {
  const [pin, setPin] = useState('');
  /**
   * El PIN de verdad, no el de la ultima pintada.
   *
   * Dos teclas que caen en el mismo tick comparten el `pin` del mismo cierre:
   * la segunda calcula sobre el valor viejo y pisa a la primera. El digito se
   * pierde sin un solo error y el PIN correcto falla. En un teclado numerico
   * que se usa a ciegas eso pasa, y termina en una llamada al soporte.
   */
  const pinVivo = useRef('');
  const ponerPin = (valor: string) => {
    pinVivo.current = valor;
    setPin(valor);
  };

  const bloqueado = ocupado || aceptado;
  /**
   * El error solo vale mientras el PIN rechazado siga en pantalla. Como
   * cualquier tecla despues de un PIN completo empieza uno nuevo, "completo" es
   * exactamente "todavia se ve el que fallo": en cuanto tocan una tecla el
   * cartel se va, sin temporizador que cancelar ni aviso al padre.
   */
  const mostrarError = !bloqueado && error !== undefined && error.length > 0 && estaCompleto(pin);

  const escribir = (tecla: string) => {
    if (bloqueado) return;
    const base = estaCompleto(pinVivo.current) ? '' : pinVivo.current;
    const siguiente = agregarDigito(base, tecla);
    ponerPin(siguiente);
    // El envio va aca y no en un efecto: en un efecto, StrictMode lo dispara
    // dos veces en desarrollo y serian dos sesiones a la vez contra `auth-pin`,
    // donde la segunda invalida el token de un solo uso de la primera.
    if (estaCompleto(siguiente)) alEntrar(siguiente);
  };

  // Sin lista de dependencias: se vuelve a enganchar en cada render, que es la
  // forma mas corta de que el manejador vea el estado de ahora.
  useEffect(() => {
    const alTeclear = (evento: KeyboardEvent) => {
      // Los atajos del sistema no son digitos: Ctrl+R para recargar no puede
      // meter una 'R' —ni nada— en el PIN.
      if (evento.ctrlKey || evento.altKey || evento.metaKey) return;
      if (bloqueado) return;

      const digito = digitoDeTecla(evento.key, evento.code);
      if (digito !== null) escribir(digito);
      else if (evento.key === 'Backspace') ponerPin(borrarDigito(pinVivo.current));
      else if (evento.key === 'Escape') ponerPin('');
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  });

  // El sacudon se dispara al PASAR a error, no mientras hay error: si dependiera
  // de que el texto cambie, el mismo PIN equivocado dos veces sacudiria una sola.
  const [sacudiendo, setSacudiendo] = useState(false);
  const errorPrevio = useRef(false);
  useEffect(() => {
    if (mostrarError && !errorPrevio.current) setSacudiendo(true);
    errorPrevio.current = mostrarError;
  });

  // Se apaga por reloj y no con `animationend`. Ese evento no llega nunca si la
  // animacion no corre —con `prefers-reduced-motion` no hay ninguna—, y entonces
  // la bandera quedaria encendida para siempre y el segundo error no sacudiria.
  useEffect(() => {
    if (!sacudiendo) return undefined;
    const id = window.setTimeout(() => setSacudiendo(false), MS_SACUDON);
    return () => window.clearTimeout(id);
  }, [sacudiendo]);

  const estado = aceptado ? 'ok' : mostrarError ? 'error' : ocupado ? 'ocupado' : 'normal';
  const texto = aceptado
    ? hayRed
      ? 'Listo, entrando'
      : 'Sin internet · entrando'
    : mostrarError
      ? error
      : ocupado
        ? 'Verificando…'
        : `${LARGO_PIN} dígitos`;

  return (
    <div className="login">
      {/* El sacudon vive en su propia capa para no pelear con nada de la
          tarjeta, y se apaga solo al terminar la animacion. */}
      <div
        className="login-sacudon"
        data-sacudir={sacudiendo ? 'si' : 'no'}
        style={{ '--login-sacudon': `${MS_SACUDON}ms` } as CSSProperties}
      >
        <Cristal como="section" className="login-tarjeta">
          <img className="login-logo" src={marca} alt="Apple Green" draggable={false} />

          <h1 className="login-titulo">Ingresá tu PIN</h1>

          {/* Dibujados, no un <input>: un campo enfocado en un monitor tactil de
              Windows levanta el teclado del sistema encima de la pantalla, y el
              teclado ya esta en la pantalla. Muestran CUANTOS digitos van, sin
              revelar ninguno — el PIN no se ve nunca, ni enmascarado. */}
          <div className="login-puntos" data-estado={estado} aria-hidden="true">
            {Array.from({ length: LARGO_PIN }, (_, i) => (
              <span
                key={i}
                className="login-punto"
                data-lleno={i < pin.length ? 'si' : 'no'}
                data-activo={i === pin.length && !bloqueado ? 'si' : 'no'}
              />
            ))}
          </div>

          {/* Alto fijo: si creciera con el texto, el error empujaria el teclado
              hacia abajo y el dedo caeria en la tecla equivocada. */}
          <p className="login-estado" data-estado={estado} role="status">
            {texto}
          </p>

          <div className="login-teclado">
            {TECLAS.map((t) => (
              <button
                key={t}
                type="button"
                className="login-tecla"
                disabled={bloqueado}
                onClick={() => escribir(t)}
              >
                {t}
              </button>
            ))}
            <span aria-hidden="true" />
            <button
              type="button"
              className="login-tecla"
              disabled={bloqueado}
              onClick={() => escribir('0')}
            >
              0
            </button>
            <button
              type="button"
              className="login-tecla"
              data-forma="borrar"
              disabled={bloqueado || pin.length === 0}
              aria-label="Borrar último dígito"
              onClick={() => ponerPin(borrarDigito(pinVivo.current))}
            >
              <span className="login-icono" aria-hidden="true">
                <IconoBorrar />
              </span>
            </button>
          </div>

          <span className="login-pie">
            Apple Green · Bagaces{version === undefined ? '' : ` · v${version}`}
          </span>
        </Cristal>
      </div>
    </div>
  );
}
