import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import marca from './marca.png';
import {
  COMO_SE_DICE_EL_PASO,
  PISO_MS,
  TOPE_MS,
  esperaHastaIrse,
  loQueNoLlego,
  progresoDelArranque
} from './arranque.js';
import type { PasoDelArranque } from './arranque.js';

/**
 * LA CORTINA DE ARRANQUE.
 *
 * La forma es la del demo —el logo con su anillo, el nombre, la barra y la
 * versión en la esquina—, con los tokens de este proyecto. Es el mismo trato
 * que recibió el login (ver `login.css`).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LO QUE **NO** SE PORTÓ, Y POR QUÉ.
 *
 * - `framer-motion`. Una librería entera de animación por una entrada y un
 *   fundido (README 2). Lo de acá son cuatro `@keyframes`.
 * - El título con degradado y su barrido de brillo. DESIGN_RULES regla 5: los
 *   titulares no llevan degradado. Un nombre de marca que cambia de color
 *   mientras se lee es el efecto que delata una pantalla generada, y este
 *   proyecto tiene 18 reglas escritas para no caer ahí.
 * - Las partículas flotantes y el halo que respira. Misma razón, más una
 *   práctica: son ocho elementos animándose para tapar medio segundo.
 * - El acorde de bienvenida. Sintetizarlo es media pantalla de Web Audio, y
 *   sonar es una decisión del negocio y no del código: una cocina chica con un
 *   acorde cada vez que alguien reinicia la caja lo apaga en una semana. Si el
 *   dueño lo quiere, se agrega y se prueba con él delante.
 *
 * LO QUE SÍ CAMBIÓ DE FONDO: el demo mostraba la cortina tres segundos exactos
 * con un `setTimeout`. Acá se va cuando la app está lista, con un piso para que
 * no parpadee y un techo para que no pueda dejar la caja sin abrir. El porqué
 * de los tres pasos y de los dos límites está en `arranque.ts`.
 * ────────────────────────────────────────────────────────────────────────────
 */

/** Cuánto dura el fundido de salida. Se le pasa al CSS en vez de escribirlo dos
    veces, igual que el sacudón del login. */
const MS_SALIDA = 420;

export interface PropsCortina {
  /**
   * Que el proceso principal ya contestó. Lo sabe `App`, que es quien le
   * pregunta la versión; preguntar dos veces lo mismo para tener el dato acá
   * sería dos IPC por arranque para enterarse de lo mismo.
   */
  maquinaLista: boolean;
  /** La versión que se publica. Sin ella la esquina queda vacía, no en cero. */
  version?: string;
  /** La cortina ya terminó de irse: se puede desmontar. */
  alTerminar: () => void;
}

export function CortinaDeArranque({ maquinaLista, version, alTerminar }: PropsCortina) {
  const [hechos, setHechos] = useState<readonly PasoDelArranque[]>([]);
  const [saliendo, setSaliendo] = useState(false);
  const logo = useRef<HTMLImageElement>(null);
  /* El reloj arranca al MONTAR y no al importar el módulo: entre una cosa y la
     otra está el arranque de React, que es parte de lo que la cortina tapa. */
  const desde = useRef(Date.now());
  /**
   * Los pasos de AHORA, no los de la última pintada. El temporizador del techo
   * se arma una sola vez al montar, así que su cierre ve la lista vacía para
   * siempre — y avisaría que no llegó nada aunque hubiera llegado todo. Es el
   * mismo problema que el `pinVivo` del login, y se arregla igual.
   */
  const hechosVivos = useRef<readonly PasoDelArranque[]>(hechos);
  hechosVivos.current = hechos;

  const marcar = useCallback((paso: PasoDelArranque): void => {
    setHechos((puestos) => (puestos.includes(paso) ? puestos : [...puestos, paso]));
  }, []);

  /* LAS LETRAS. `fonts.ready` resuelve cuando el navegador terminó con las
     fuentes que la página pidió, y esta pantalla pide las dos: el nombre usa la
     de títulos y la versión la de texto. Se marca igual si falla — la app abre
     con Segoe UI, que es feo y no es motivo para no vender. */
  useEffect(() => {
    let vivo = true;
    const listo = (): void => {
      if (vivo) marcar('letras');
    };
    void document.fonts.ready.then(listo, listo);
    return () => {
      vivo = false;
    };
  }, [marcar]);

  /* LA MARCA. `decode()` sobre la imagen que ya está en el árbol, y no una
     copia con `new Image()`: lo que hay que esperar es que ESTE logo se pueda
     pintar, no que el archivo esté en la caché. Rechaza si el archivo no está,
     y ahí también se marca: un logo roto no puede dejar la caja cerrada. */
  useEffect(() => {
    const img = logo.current;
    if (img === null) return undefined;
    let vivo = true;
    const listo = (): void => {
      if (vivo) marcar('marca');
    };
    void img.decode().then(listo, listo);
    return () => {
      vivo = false;
    };
  }, [marcar]);

  /* LA MÁQUINA. Llega de arriba porque `App` ya se lo pregunta. */
  useEffect(() => {
    if (maquinaLista) marcar('maquina');
  }, [maquinaLista, marcar]);

  /* Cuando no falta nada, se espera lo que quede del piso y se va. */
  useEffect(() => {
    const espera = esperaHastaIrse(hechos, Date.now() - desde.current);
    if (espera === null) return undefined;
    const id = window.setTimeout(() => setSaliendo(true), espera);
    return () => window.clearTimeout(id);
  }, [hechos]);

  /* EL TECHO, armado al montar y una sola vez: pase lo que pase, a los cinco
     segundos la app abre. Lo que faltó queda en la consola, que es lo único que
     va a haber cuando alguien diga "a veces tarda". */
  useEffect(() => {
    const id = window.setTimeout(() => {
      const falto = loQueNoLlego(hechosVivos.current);
      if (falto.length > 0) {
        // Con dos puntos y no "sin esperar a": lo que sigue puede ser uno o
        // tres, y "a el proceso principal" es exactamente el detalle que hace
        // que un aviso se lea como escrito por una máquina.
        console.warn(
          '[arranque] abrió sin esperar. Faltaba: ' +
            falto.map((p) => COMO_SE_DICE_EL_PASO[p]).join(', ')
        );
      }
      setSaliendo(true);
    }, TOPE_MS);
    return () => window.clearTimeout(id);
  }, []);

  /* El desmontaje va por reloj y no por `animationend`: ese evento no llega
     nunca si la animación no corre, y la cortina se quedaría puesta para
     siempre. La misma decisión que el sacudón del login, con más en juego. */
  useEffect(() => {
    if (!saliendo) return undefined;
    const id = window.setTimeout(alTerminar, MS_SALIDA);
    return () => window.clearTimeout(id);
  }, [saliendo, alTerminar]);

  /**
   * MIENTRAS LA CORTINA ESTÁ PUESTA, EL TECLADO ES SUYO.
   *
   * El login escucha `keydown` en `window` y envía solo al sexto dígito. Sin
   * esto, seis teclas tocadas durante el arranque —alguien que llega, apoya la
   * mano, empieza a teclear su PIN antes de ver la pantalla— son un intento de
   * login a ciegas: el PIN se arma detrás de la cortina y se manda sin que
   * nadie haya visto un solo punto.
   *
   * En captura y sobre `window`: la fase de captura corre antes que los
   * escuchas normales del mismo objetivo, así que `stopPropagation` frena al
   * del login sin que el login tenga que enterarse de que existe una cortina.
   */
  useEffect(() => {
    const tragar = (evento: KeyboardEvent): void => evento.stopPropagation();
    window.addEventListener('keydown', tragar, true);
    return () => window.removeEventListener('keydown', tragar, true);
  }, []);

  const progreso = progresoDelArranque(hechos);

  return (
    <div
      className="arranque"
      data-saliendo={saliendo ? 'si' : 'no'}
      style={
        {
          '--arranque-salida': `${MS_SALIDA}ms`,
          '--arranque-piso': `${PISO_MS}ms`,
          '--arranque-hecho': `${Math.round(progreso * 100)}%`
        } as CSSProperties
      }
    >
      <div className="arranque-escena">
        {/* El anillo gira mientras la cortina está puesta y no cuenta nada: lo
            que cuenta es la barra. Es la única pieza decorativa que sobrevivió
            del demo, porque un logo quieto sobre una pantalla vacía se lee como
            una app colgada. */}
        <span className="arranque-anillo" aria-hidden="true" />
        <img
          ref={logo}
          className="arranque-logo"
          src={marca}
          /* Vacío a propósito: el nombre está escrito debajo, y un `alt` lo
             haría sonar dos veces seguidas. Igual que en el shell. */
          alt=""
          draggable={false}
        />
      </div>

      <div className="arranque-nombre">
        <span className="arranque-titulo">Apple Green</span>
        {/* Qué app es, no un subtítulo de relleno (regla 7): la misma marca
            tiene un panel administrativo, y son dos programas distintos. */}
        <span className="arranque-que-es">Punto de venta · Bagaces</span>
      </div>

      {/* La barra avanza por pasos terminados, no por reloj. Ver `arranque.ts`. */}
      <div
        className="arranque-barra"
        role="progressbar"
        aria-label="Abriendo la caja"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progreso * 100)}
      >
        <span className="arranque-barra-hecho" />
      </div>

      <span className="arranque-version">{version === undefined ? '' : `v${version}`}</span>
    </div>
  );
}
