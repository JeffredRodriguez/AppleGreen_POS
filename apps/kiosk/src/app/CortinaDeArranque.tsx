import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import marca from './marca.png';
import { sonarLaCampanada } from './campanada.js';
import {
  COMO_SE_DICE_EL_PASO,
  TOPE_MS,
  esperaHastaIrse,
  loQueNoLlego,
  progresoDelArranque
} from './arranque.js';
import type { PasoDelArranque } from './arranque.js';

/**
 * LA CORTINA DE ARRANQUE — la splash del demo, entera.
 *
 * Las ocho partículas que suben, la onda de encendido, los dos anillos girando
 * al revés uno del otro, el halo que respira, el logo que entra desenfocado y
 * después flota, el nombre con el brillo que lo barre, la barra, la versión en
 * la esquina y la campanada. Mismos tiempos, mismos tamaños, mismas curvas.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * TRES DIFERENCIAS. DOS NO SE VEN Y LA TERCERA ES EL PEDIDO.
 *
 * 1. NO ENTRA `framer-motion`. El demo animaba desde JavaScript y por eso la
 *    necesitaba; acá lo hace la hoja de estilos, con `@keyframes`. La lista de
 *    dependencias del README 2 no se paga por una intro, y el resultado en
 *    pantalla es el mismo.
 * 2. NI UN COLOR LITERAL. Los verdes del demo son tokens de este proyecto, así
 *    que la cortina cambia con la paleta en vez de quedarse verde cuando
 *    alguien elige carbón.
 * 3. CUÁNTO DURA. El demo la mostraba tres segundos exactos con un
 *    `setTimeout`: tres segundos aunque la app estuviera lista al medio
 *    segundo, y pocos el día que algo tardara. Acá se va cuando la app está
 *    lista de verdad, y la barra dice cuánto de eso ya pasó. El porqué de los
 *    tres pasos y de los dos límites está en `arranque.ts`.
 * ────────────────────────────────────────────────────────────────────────────
 */

/**
 * LAS PARTÍCULAS DEL DEMO, con sus números.
 *
 * La posición es relativa al centro de la pantalla, en porcentaje. Están
 * escritas y no sorteadas a propósito: el demo las dejó deterministas para que
 * el patrón sea el mismo en cada arranque. Un `Math.random()` acá haría que dos
 * capturas del mismo momento no se parezcan, y que un problema de dibujo
 * aparezca y desaparezca sin que se pueda repetir.
 */
const PARTICULAS = [
  { x: -32, y: -18, tam: 4, demora: 0.1, dura: 3.2 },
  { x: 30, y: -26, tam: 3, demora: 0.6, dura: 3.8 },
  { x: 40, y: 10, tam: 5, demora: 0.3, dura: 3.4 },
  { x: -40, y: 16, tam: 3, demora: 0.9, dura: 4.0 },
  { x: -14, y: 30, tam: 4, demora: 0.2, dura: 3.6 },
  { x: 18, y: 32, tam: 3, demora: 0.7, dura: 3.9 },
  { x: 8, y: -34, tam: 3, demora: 0.45, dura: 3.5 },
  { x: -24, y: -2, tam: 2, demora: 1.0, dura: 4.2 }
] as const;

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

  /* LA CAMPANADA, una sola vez y sin esperarla. Dura más que la cortina y su
     cola sigue sonando sobre el login, como en el demo. Lo que no puede pasar
     es lo contrario —que el sonido demore la apertura de la caja—, y por eso no
     es uno de los pasos que la cortina espera. */
  useEffect(() => {
    void sonarLaCampanada();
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
          '--arranque-hecho': `${Math.round(progreso * 100)}%`
        } as CSSProperties
      }
    >
      {/* Las partículas van en la raíz y no en la escena: en el demo suben por
          toda la pantalla, no alrededor del logo. */}
      {PARTICULAS.map((p, i) => (
        <span
          key={i}
          className="arranque-particula"
          aria-hidden="true"
          style={
            {
              '--x': `${String(p.x)}%`,
              '--y': `${String(p.y)}%`,
              '--tam': `${String(p.tam)}px`,
              '--demora': `${String(p.demora)}s`,
              '--dura': `${String(p.dura)}s`
            } as CSSProperties
          }
        />
      ))}

      <div className="arranque-escena">
        {/* La onda de encendido, una sola vez. */}
        <span className="arranque-onda" aria-hidden="true" />
        {/* Los dos anillos, girando al revés uno del otro. */}
        <span className="arranque-anillo" aria-hidden="true" />
        <span className="arranque-anillo arranque-anillo-2" aria-hidden="true" />
        {/* El halo que respira, detrás del logo. */}
        <span className="arranque-halo" aria-hidden="true" />

        {/* El envoltorio hace la entrada y la imagen el desenfoque y la
            flotación: la curva de la entrada se pasa del valor final —de ahí el
            rebote— y aplicada al desenfoque daría `blur()` negativo. */}
        <div className="arranque-logo-entra">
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
