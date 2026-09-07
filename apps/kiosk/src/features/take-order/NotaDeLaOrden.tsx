import { useState } from 'react';
import { Boton } from '@agk/ui-glass';
import { Dialogo } from '../../shared/ui/index.js';
import { IconoNota } from './iconos.js';
import type { Carrito } from './carrito.js';

/**
 * LA NOTA DE TODA LA ORDEN, al lado del descuento.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * YA HABIA UNA NOTA, Y ERA OTRA COSA.
 *
 * Cada línea del carrito tiene la suya —"sin azúcar" pertenece a ese café y se
 * imprime debajo de ese café— y eso sigue igual. Lo que faltaba era dónde
 * escribir lo que aplica al pedido ENTERO: "para las 3pm", "el cliente espera
 * afuera", "sin cebolla en nada".
 *
 * Sin un sitio propio, eso terminaba metido en la nota de una línea cualquiera
 * —normalmente la primera— y en la cocina se lee como si fuera de ese plato
 * nada más. Es el peor lugar posible para una instrucción que aplica a todo.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * MISMA FORMA QUE EL DESCUENTO, a propósito: atajo chico pegado al total,
 * diálogo al tocarlo. Son los dos únicos controles del carrito que no son ni
 * un producto ni el cobro, se usan en una de cada muchas órdenes, y con la
 * misma forma se leen como lo que son: dos cosas opcionales que van juntas.
 * Si uno fuera un botón de ancho completo y el otro una etiqueta, el ojo leería
 * que uno importa más.
 */
export interface NotaDeLaOrdenProps {
  carrito: Carrito;
  /** Se guarda tal cual; el recorte lo hace `notaDeLaOrden` al armar la orden. */
  alEscribir: (nota: string) => void;
}

export function NotaDeLaOrden({ carrito, alEscribir }: NotaDeLaOrdenProps) {
  const [abierto, setAbierto] = useState(false);
  /* SE EDITA UNA COPIA Y SE GUARDA AL ACEPTAR. Es la diferencia con el nombre
     del cliente, que se guarda tecla por tecla porque vive en el carrito a la
     vista. Acá el diálogo tapa la orden: sin "Cancelar" que de verdad cancele,
     abrirlo por error y salir dejaría la nota a medio escribir puesta. */
  const [texto, setTexto] = useState('');

  /* CON LA ORDEN VACÍA NO SE DIBUJA, igual que el descuento: una nota sobre
     una orden que todavía no tiene nada no aplica a nada. */
  if (carrito.lineas.length === 0) return null;

  const puesta = (carrito.nota ?? '').trim();

  const abrir = (): void => {
    setTexto(carrito.nota ?? '');
    setAbierto(true);
  };

  /* EL ATAJO SE DIBUJA SIEMPRE, también con el diálogo abierto. Sacarlo del
     árbol mientras se pregunta correría una fila la orden que está debajo del
     velo, y al cerrar todo volvería a saltar. Es la misma razón que en
     `Descuento`, y la razón por la que los dos viven en la misma fila. */
  const atajo = (
    <button
      type="button"
      className="carrito-atajo"
      /* PUESTA SE VE DISTINTA. Un atajo que dice siempre lo mismo tenga o no
         tenga nota obliga a abrir el diálogo para saber si hay una — y una
         nota que nadie sabe que está es una nota que no llega a la cocina. */
      data-tiene={puesta === '' ? 'no' : 'si'}
      aria-expanded={abierto}
      onClick={abrir}
    >
      <span className="carrito-atajo-icono" aria-hidden="true">
        <IconoNota />
      </span>
      {/* Con nota puesta se muestra ELLA y no la palabra "Nota": lo que hace
          falta saber de un vistazo es qué dice, no que exista. */}
      {puesta === '' ? 'Nota' : puesta}
    </button>
  );

  if (!abierto) return atajo;

  const cerrar = (): void => setAbierto(false);
  const limpio = texto.trim();

  return (
    <>
      {atajo}
      <Dialogo
        titulo="Una nota para toda la orden"
        ayuda="Sale impresa arriba del pedido, antes de los productos. Para algo de un solo producto, usá la nota de su línea."
        alCerrar={cerrar}
        acciones={
          <>
            <Boton variante="fantasma" onClick={cerrar}>
              Cancelar
            </Boton>
            {/* BORRARLA ES UN BOTÓN, no dejar el campo vacío y aceptar.
                Vaciar un campo y confirmar se parece demasiado a haberlo
                dejado sin querer; y sin este botón, la única forma de quitar
                una nota puesta sería vaciarla a mano tecla por tecla. */}
            {puesta === '' ? null : (
              <Boton
                variante="fantasma"
                onClick={() => {
                  alEscribir('');
                  cerrar();
                }}
              >
                Quitarla
              </Boton>
            )}
            <Boton
              variante="acento"
              disabled={limpio === puesta}
              onClick={() => {
                alEscribir(texto);
                cerrar();
              }}
            >
              {limpio === '' ? 'Escribí la nota' : 'Guardar'}
            </Boton>
          </>
        }
      >
        {/* UN <textarea> Y NO UN <Campo>. "Sin cebolla, sin tomate y la carne
            bien cocida" no entra en una línea, y un campo de una sola línea
            que se desplaza al escribir esconde el principio de lo que uno
            acaba de escribir. */}
        <textarea
          className="orden-nota-texto"
          value={texto}
          maxLength={200}
          rows={3}
          autoFocus
          placeholder="Para las 3pm, sin cebolla en nada, el cliente espera afuera…"
          aria-label="Nota para toda la orden"
          onChange={(evento) => setTexto(evento.target.value)}
          onKeyDown={(evento) => {
            /* ENTER GUARDA, Shift+Enter hace renglón. En una caja de tres
               líneas lo que se escribe casi siempre es una frase; obligar a ir
               al botón con el dedo cada vez, por un salto de línea que casi
               nadie necesita, es el gesto más repetido pagando por el más
               raro. */
            if (evento.key === 'Enter' && !evento.shiftKey) {
              evento.preventDefault();
              alEscribir(texto);
              cerrar();
            }
          }}
        />
      </Dialogo>
    </>
  );
}
