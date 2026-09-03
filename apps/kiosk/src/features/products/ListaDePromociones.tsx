import { Boton, Estado, Panel } from '@agk/ui-glass';
import { estaVigente } from '@agk/core';
import type { Categoria, Producto, Promocion } from '@agk/core';
import { comoSeLlaman, explicarLaRegla, explicarLaVigencia } from './promociones.js';

/**
 * LAS PROMOCIONES CONFIGURADAS.
 *
 * Cada renglón se lee como una frase —"Lleve 2, pague 1 en Batido verde · los
 * martes"— porque eso es lo que el dueño necesita revisar de un vistazo: no
 * qué campos tiene la promo, sino qué va a hacerle a la cuenta.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * "ENCENDIDA" Y "APLICANDO AHORA" SON DOS COSAS DISTINTAS, Y SE DICEN LAS DOS.
 *
 * Una promo puede estar activa y no estar corriendo —es martes y ella es de los
 * jueves— y esa diferencia es la única causa real de "configuré el 2x1 y no
 * funciona". Sin las dos etiquetas, la única forma de descubrirlo es armar un
 * carrito de prueba.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * NO HAY BOTON DE BORRAR. `promotions` no tiene `deleted_at` y ninguna tabla de
 * `public` tiene policy de DELETE; además, las filas de `order_discounts` que
 * esta promo generó la referencian, y esas son ventas. Una promo que ya
 * descontó plata no puede desaparecer: se apaga.
 */

export interface ListaDePromocionesProps {
  promociones: readonly Promocion[];
  productos: readonly Producto[];
  categorias: readonly Categoria[];
  /** Con el reloj CORREGIDO: es lo que decide si una promo está corriendo. */
  ahora: Date;
  aviso?: string;
  alEditar: (promocion: Promocion) => void;
  alPrender: (id: string, activa: boolean) => void;
  alCrear: () => void;
  alVolver: () => void;
}

export function ListaDePromociones({
  promociones,
  productos,
  categorias,
  ahora,
  aviso = '',
  alEditar,
  alPrender,
  alCrear,
  alVolver
}: ListaDePromocionesProps) {
  const como = comoSeLlaman(productos, categorias);

  return (
    <div className="productos">
      <div className="productos-encabezado">
        <h1>Promociones</h1>
        <div className="productos-acciones">
          <Boton variante="fantasma" onClick={alVolver}>
            Volver al catálogo
          </Boton>
          <Boton variante="acento" onClick={alCrear}>
            Nueva promoción
          </Boton>
        </div>
      </div>

      {aviso === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{aviso}</span>
        </Estado>
      )}

      <Panel>
        {promociones.length === 0 ? (
          <p className="promo-vacio">
            No hay ninguna promoción. Las que se configuren acá se aplican solas al tomar la
            orden, sin internet.
          </p>
        ) : (
          <ul className="promo-lista">
            {promociones.map((p) => {
              const corriendo = estaVigente(comoLaVeElMotor(p), ahora);
              return (
                <li key={p.id}>
                  <div className="promo-fila-que">
                    <span className="promo-fila-nombre">{p.nombre}</span>
                    <span className="promo-fila-frase">{explicarLaRegla(p.regla, como)}</span>
                    <span className="promo-fila-cuando">{explicarLaVigencia(p)}</span>
                  </div>

                  <div className="promo-fila-estado">
                    {!p.activa ? (
                      <Estado forma="punto" tono="neutro" hueco>
                        apagada
                      </Estado>
                    ) : corriendo ? (
                      <Estado forma="punto" tono="ok">
                        aplicando
                      </Estado>
                    ) : (
                      /* Encendida pero fuera de su día u hora. Es la causa
                         número uno de "configuré el 2x1 y no funciona". */
                      <Estado forma="punto" tono="aviso">
                        espera su turno
                      </Estado>
                    )}
                  </div>

                  <Boton variante="fantasma" onClick={() => alEditar(p)}>
                    Editar
                  </Boton>
                  <Boton
                    variante={p.activa ? 'normal' : 'fantasma'}
                    onClick={() => alPrender(p.id, !p.activa)}
                  >
                    {p.activa ? 'Apagar' : 'Prender'}
                  </Boton>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

/**
 * La promo de la pantalla, en la forma que come el evaluador.
 *
 * Son la misma promo con dos nombres —`Promocion` es como se edita, `Promotion`
 * como se evalúa— y esta traducción existe para que la etiqueta "aplicando" la
 * decida `estaVigente`, la MISMA función que corre al cobrar. Escribir acá una
 * segunda versión de "¿está vigente?" es como la lista termina diciendo que una
 * promo corre y el carrito no la aplica.
 */
const comoLaVeElMotor = (p: Promocion): Parameters<typeof estaVigente>[0] => ({
  id: p.id,
  name: p.nombre,
  active: p.activa,
  priority: p.orden,
  stackable: p.apilable,
  rule: p.regla,
  ...(p.desde === undefined ? {} : { startsAt: p.desde }),
  ...(p.hasta === undefined ? {} : { endsAt: p.hasta }),
  ...(p.dias.length === 0 ? {} : { daysOfWeek: p.dias }),
  ...(p.horaDesde === undefined ? {} : { startTime: p.horaDesde }),
  ...(p.horaHasta === undefined ? {} : { endTime: p.horaHasta })
});
