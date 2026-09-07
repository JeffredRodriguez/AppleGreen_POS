import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as EventoDePuntero, RefObject } from 'react';
import type { OrderStatus } from '@agk/core';

/**
 * ARRASTRAR UNA TARJETA DE UNA COLUMNA A OTRA.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * A MANO Y SIN LIBRERÍA, Y NO POR ORGULLO.
 *
 * El demo lo hacía con `framer-motion`, que acá no entra: `DESIGN_RULES` no
 * admite librerías de animación, y el tablero es una vista —`check-shells`
 * rechaza `position: fixed` adentro de una, que es como casi todas las
 * librerías de drag & drop sacan la tarjeta del flujo—.
 *
 * Lo que quedaba era escribir lo mínimo, que resultó ser esto: los eventos de
 * puntero, un umbral, y cuatro comparaciones contra el rectángulo de cada
 * columna. Los eventos de PUNTERO y no los de ratón ni los de arrastre nativo:
 * el mostrador es una pantalla táctil, y `dragstart` no existe con el dedo.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * SE ARRASTRA UN FANTASMA, NO LA TARJETA.
 *
 * La tarjeta vive adentro de una columna que hace scroll por dentro, así que
 * moverla la recortaría contra el borde de su propia columna en cuanto empiece
 * a salir — justo el gesto que hay que ver. El fantasma se dibuja en la raíz
 * del tablero, que no recorta nada, y la tarjeta original se queda en su lugar
 * apagada: quien mira ve de dónde salió y a dónde va.
 *
 * Y por eso las coordenadas son RELATIVAS AL TABLERO y no a la ventana: es lo
 * que permite `position: absolute` en vez de `fixed`.
 */

/** Cuánto hay que mover el dedo para que esto sea un arrastre y no un toque. */
const UMBRAL = 8;

export interface Agarrada {
  ordenId: string;
  /** Dónde dibujar el fantasma, en coordenadas del tablero. */
  x: number;
  y: number;
  ancho: number;
  /** La columna que está debajo del dedo, si hay alguna. */
  encima: OrderStatus | null;
}

export interface Arrastre {
  /** Lo que está en la mano. `null` mientras no se pasó el umbral. */
  agarrada: Agarrada | null;
  /** `ref` para la zona de soltar. Se le pasa a cada columna. */
  registrar: (estado: OrderStatus) => (nodo: HTMLElement | null) => void;
  /** Se engancha al `onPointerDown` de la tarjeta. */
  agarrar: (ordenId: string, evento: EventoDePuntero<HTMLElement>) => void;
}

export function usarArrastre(
  raiz: RefObject<HTMLElement | null>,
  alSoltar: (ordenId: string, estado: OrderStatus) => void
): Arrastre {
  const [agarrada, setAgarrada] = useState<Agarrada | null>(null);

  /*
   * El gesto en curso vive en un `ref` y no en el estado: se lee y se escribe
   * en cada `pointermove`, y un estado ahí sería un render por cada píxel para
   * datos que solo mira el propio manejador.
   */
  const gesto = useRef<{
    ordenId: string;
    /** Dónde se agarró la tarjeta, dentro de ella misma. */
    dx: number;
    dy: number;
    ancho: number;
    /** El rectángulo del tablero, para pasar de la ventana a él. */
    raiz: DOMRect;
    columnas: [OrderStatus, DOMRect][];
    /** Todavía no pasó el umbral: puede terminar siendo un toque. */
    dudando: boolean;
    desdeX: number;
    desdeY: number;
  } | null>(null);

  const nodos = useRef(new Map<OrderStatus, HTMLElement>());

  /*
   * Las callbacks de `ref` se cachean por estado. Sin esto, cada render
   * devolvería una función distinta y React desregistraría y volvería a
   * registrar las cinco columnas en cada pasada.
   */
  const callbacks = useRef(new Map<OrderStatus, (nodo: HTMLElement | null) => void>());

  const registrar = useCallback((estado: OrderStatus) => {
    const guardada = callbacks.current.get(estado);
    if (guardada !== undefined) return guardada;

    const callback = (nodo: HTMLElement | null): void => {
      if (nodo === null) nodos.current.delete(estado);
      else nodos.current.set(estado, nodo);
    };
    callbacks.current.set(estado, callback);
    return callback;
  }, []);

  const agarrar = useCallback(
    (ordenId: string, evento: EventoDePuntero<HTMLElement>): void => {
      /*
       * UN BOTÓN DE LA TARJETA NO ARRASTRA. "Empezar", "Ver", "Anular" viven
       * adentro de la tarjeta, y sin esto el primer píxel de temblor del dedo
       * convertiría el toque en un gesto y el botón no se apretaría nunca.
       */
      if ((evento.target as HTMLElement).closest('button, a, input, textarea') !== null) return;
      // Solo el botón principal: el secundario abre el menú del sistema.
      if (evento.button !== 0) return;

      const tarjeta = evento.currentTarget;
      const caja = tarjeta.getBoundingClientRect();
      const marco = raiz.current?.getBoundingClientRect();
      if (marco === undefined) return;

      /*
       * SE MIDEN LAS COLUMNAS UNA SOLA VEZ, acá. `getBoundingClientRect`
       * obliga al navegador a recalcular el layout, y hacerlo sesenta veces
       * por segundo por cada columna traba justo el gesto que tiene que
       * sentirse suave. El tablero no cambia de forma con una tarjeta en la
       * mano.
       */
      gesto.current = {
        ordenId,
        dx: evento.clientX - caja.left,
        dy: evento.clientY - caja.top,
        ancho: caja.width,
        raiz: marco,
        columnas: [...nodos.current].map(([estado, nodo]) => [
          estado,
          nodo.getBoundingClientRect()
        ]),
        dudando: true,
        desdeX: evento.clientX,
        desdeY: evento.clientY
      };

      /*
       * La captura hace que los eventos sigan llegando aunque el dedo salga de
       * la tarjeta — que es lo que pasa siempre, porque la tarjeta se queda
       * quieta y el dedo se va a otra columna.
       */
      tarjeta.setPointerCapture(evento.pointerId);
    },
    [raiz]
  );

  /*
   * Los manejadores del movimiento van en la ventana y no en la tarjeta: con
   * la captura puesta alcanzaría la tarjeta, pero soltar fuera de la ventana
   * —o que el navegador cancele el puntero— dejaría el fantasma pegado al
   * dedo para siempre. En la ventana, cualquier final del gesto lo apaga.
   */
  useEffect(() => {
    /*
     * LAS MEDIDAS ENTRAN POR PARÁMETRO, no se leen de `gesto.current`.
     *
     * Costó un bug entero: al soltar, la primera versión limpiaba
     * `gesto.current` y DESPUÉS preguntaba sobre qué columna había caído. Para
     * entonces ya no había medidas, así que la respuesta era siempre `null` —
     * la tarjeta se arrastraba bien, se veía el fantasma, y al soltarla no
     * pasaba nada. Con las cajas como argumento, el orden de las líneas no
     * puede volver a romperlo.
     */
    const donde = (
      columnas: readonly [OrderStatus, DOMRect][],
      x: number,
      y: number
    ): OrderStatus | null => {
      for (const [estado, caja] of columnas) {
        if (x >= caja.left && x <= caja.right && y >= caja.top && y <= caja.bottom) return estado;
      }
      return null;
    };

    const alMover = (evento: PointerEvent): void => {
      const activo = gesto.current;
      if (activo === null) return;

      if (activo.dudando) {
        const corrido =
          Math.abs(evento.clientX - activo.desdeX) + Math.abs(evento.clientY - activo.desdeY);
        if (corrido < UMBRAL) return;
        activo.dudando = false;
      }

      // Con el gesto ya declarado, el navegador no tiene que seguir intentando
      // desplazar la columna con el mismo dedo.
      evento.preventDefault();
      setAgarrada({
        ordenId: activo.ordenId,
        x: evento.clientX - activo.raiz.left - activo.dx,
        y: evento.clientY - activo.raiz.top - activo.dy,
        ancho: activo.ancho,
        encima: donde(activo.columnas, evento.clientX, evento.clientY)
      });
    };

    const alSoltarlo = (evento: PointerEvent): void => {
      const activo = gesto.current;
      gesto.current = null;
      setAgarrada(null);
      // Nunca llegó a ser un arrastre: fue un toque, y el clic ya se encargó.
      if (activo === null || activo.dudando) return;

      const destino = donde(activo.columnas, evento.clientX, evento.clientY);
      // Soltada en el aire vuelve sola a su columna. No queda tirada en el
      // medio del tablero ni se mueve a donde nadie pidió.
      if (destino !== null) alSoltar(activo.ordenId, destino);
    };

    const alCancelar = (): void => {
      gesto.current = null;
      setAgarrada(null);
    };

    const alTeclear = (evento: KeyboardEvent): void => {
      if (evento.key === 'Escape') alCancelar();
    };

    window.addEventListener('pointermove', alMover, { passive: false });
    window.addEventListener('pointerup', alSoltarlo);
    window.addEventListener('pointercancel', alCancelar);
    window.addEventListener('keydown', alTeclear);
    return () => {
      window.removeEventListener('pointermove', alMover);
      window.removeEventListener('pointerup', alSoltarlo);
      window.removeEventListener('pointercancel', alCancelar);
      window.removeEventListener('keydown', alTeclear);
    };
  }, [alSoltar]);

  return { agarrada, registrar, agarrar };
}
