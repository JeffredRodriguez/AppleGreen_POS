import { useEffect, useRef } from 'react';
import { Boton, Panel } from '@agk/ui-glass';
import type { ReactNode } from 'react';
import './dialogo.css';

/**
 * UNA PREGUNTA QUE TAPA LA ORDEN, NO LA VENTANA.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE VIVE ACA Y NO ADENTRO DE QUIEN PREGUNTA.
 *
 * El primero fue el reparto del cobro, escrito adentro de `PagoDeLaOrden`.
 * Cuando aparecieron el segundo, el tercero y el cuarto —sacar una línea,
 * vaciar la orden, el descuento— copiar ese modal cuatro veces era copiar
 * cuatro veces el velo, el Escape, el foco y el `role="dialog"`. Es la regla 1
 * del README 3: al segundo cliente se sube.
 *
 * ES UN MODAL Y NO LLEVA CRISTAL. El cristal es del cromo, lo dibuja el shell
 * y lo cuida `check-diseno`. Acá alcanzan el velo y un `<Panel nivel="elevada">`,
 * que es exactamente para lo que existe el nivel elevado.
 *
 * Y NO CUBRE LA VENTANA: cubre la columna de la orden. `position: fixed` en una
 * vista lo rechaza `check-shells` —posicionarse contra la ventana es cromo— y
 * buscándole la vuelta resultó mejor: la pregunta es de esta orden, no de la
 * aplicación, y el catálogo de al lado se sigue viendo mientras se contesta.
 * ────────────────────────────────────────────────────────────────────────────
 */
export interface DialogoProps {
  titulo: string;
  /** Una frase que diga algo concreto, o nada. DESIGN_RULES regla 7. */
  ayuda?: string;
  /** Ancho del panel. `ancho` es para el descuento, que lleva una grilla. */
  tamano?: 'normal' | 'ancho';
  children?: ReactNode;
  /** Los botones del pie. Van a la derecha, el que confirma al final. */
  acciones: ReactNode;
  alCerrar: () => void;
}

export function Dialogo({
  titulo,
  ayuda,
  tamano = 'normal',
  children,
  acciones,
  alCerrar
}: DialogoProps) {
  const caja = useRef<HTMLDivElement>(null);

  /*
   * ESCAPE CIERRA, y el foco entra al diálogo.
   *
   * Sin lo segundo, abrir la pregunta deja el foco en el botón que la abrió:
   * el Tab siguiente se va a pasear por la orden de atrás, que es justo lo que
   * un modal promete que no pasa.
   *
   * PERO SOLO SI NADIE ADENTRO LO PIDIO PRIMERO. Un hijo con `autoFocus` —el
   * botón de una confirmación, el campo del monto a mano— ya se enfocó cuando
   * este efecto corre, y robárselo para dárselo a una caja de 22rem apagaría
   * justo lo que ese `autoFocus` existe para prender: contestar con Enter, o
   * escribir sin tocar nada. Se comprueba con `contains` y no con una bandera
   * porque el hijo no tiene por qué avisar.
   */
  useEffect(() => {
    const alTeclear = (evento: KeyboardEvent): void => {
      if (evento.key === 'Escape') alCerrar();
    };
    window.addEventListener('keydown', alTeclear);
    if (caja.current !== null && !caja.current.contains(document.activeElement)) {
      caja.current.focus();
    }
    return () => window.removeEventListener('keydown', alTeclear);
  }, [alCerrar]);

  return (
    <div className="dialogo" role="dialog" aria-modal="true" aria-label={titulo}>
      {/* El velo cierra al tocarlo: en una pantalla táctil es el gesto de
          "salir de acá" que no obliga a buscar un botón. Es un <button> y no un
          div para que esté en el orden de tabulación y responda a Enter. */}
      <button type="button" className="dialogo-velo" aria-label="Cerrar" onClick={alCerrar} />

      <Panel nivel="elevada">
        <div className="dialogo-cuerpo" data-tamano={tamano} ref={caja} tabIndex={-1}>
          <h3>{titulo}</h3>
          {ayuda === undefined ? null : <p className="dialogo-ayuda">{ayuda}</p>}
          {children}
          <div className="dialogo-acciones">{acciones}</div>
        </div>
      </Panel>
    </div>
  );
}

/**
 * LA PREGUNTA DE UNA SOLA RESPUESTA: sí o no.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * CONFIRMAR TIENE UN PRECIO, Y ACA SE PAGA A PROPOSITO.
 *
 * Cada diálogo son dos toques en vez de uno, con gente esperando. Vale la pena
 * cuando deshacer cuesta más que confirmar, y sacar una línea de la orden es
 * ese caso: el error no se ve —la orden es una lista que se mira de reojo— y se
 * descubre en la cocina o en el vuelto.
 *
 * Por eso confirma con ENTER. El diálogo abre con el foco adentro, así que la
 * respuesta rápida es una tecla y no apuntarle a un botón chico. Quien va con
 * prisa paga un toque, no una pausa.
 * ────────────────────────────────────────────────────────────────────────────
 */
export interface ConfirmacionProps {
  titulo: string;
  ayuda?: string;
  /** El verbo, no "Aceptar": el botón dice qué va a pasar. */
  queHace: string;
  alConfirmar: () => void;
  alCerrar: () => void;
}

export function Confirmacion({
  titulo,
  ayuda,
  queHace,
  alConfirmar,
  alCerrar
}: ConfirmacionProps) {
  return (
    <Dialogo
      titulo={titulo}
      {...(ayuda === undefined ? {} : { ayuda })}
      alCerrar={alCerrar}
      acciones={
        <>
          <Boton variante="fantasma" onClick={alCerrar}>
            Cancelar
          </Boton>
          {/* `peligro` y no `acento`: el acento es UNO por pantalla y es
              Cobrar. Lo que se confirma acá saca algo de la orden. */}
          <Boton variante="peligro" autoFocus onClick={alConfirmar}>
            {queHace}
          </Boton>
        </>
      }
    />
  );
}
