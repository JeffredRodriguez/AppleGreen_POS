import { useState } from 'react';
import { Boton, Cifra, Estado, Panel } from '@agk/ui-glass';
import { formatearColones, loQueFaltaElegir, unitPriceWithVariants } from '@agk/core';
import type { GrupoConVariantes, Producto, Variante } from '@agk/core';
import { urlDeFoto } from '../../shared/datos/index.js';
import type { VarianteElegida } from './carrito.js';

/**
 * ELEGIR EL TAMAÑO Y LOS AGREGADOS.
 *
 * Solo aparece cuando el producto TIENE preguntas que hacer. Un café sin
 * variantes se sigue agregando de un toque, que es lo que hace rápido al
 * mostrador; abrir esta pantalla para todo sería cobrarle a los cien productos
 * simples el costo de los cinco que tienen tamaño.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * SE ELIGE MIRANDO EL PRECIO, NO LEYENDO UNA LISTA.
 *
 * Las opciones son tarjetas: el nombre arriba y lo que suma abajo, en el color
 * del dinero. Tocar "Grande" mueve el número grande de arriba en el momento —
 * sin eso, quien atiende tiene que sumar de cabeza para decirle el precio al
 * cliente que está enfrente, y ese es exactamente el tipo de cuenta mental que
 * hace que una pantalla se sienta inusable.
 *
 * La elegida se marca con el borde de acento y su superficie: se ve de reojo
 * cuál está puesta sin tener que leer las cuatro.
 *
 * El precio nunca baja de cero: una variante "sin queso −200" sobre un producto
 * de ₡150 no puede convertir la línea en un pago al cliente. El piso lo pone
 * `unitPriceWithVariants`, el mismo que usa el RPC.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Lo que se lleva al carrito NO es el id de la variante: es su nombre y su
 * delta CONGELADOS. El catálogo puede renombrar "Grande" o cambiarle el precio
 * mañana, y esta orden tiene que seguir diciendo lo que se vendió hoy.
 */

export interface EleccionDeVariantesProps {
  producto: Producto;
  grupos: readonly GrupoConVariantes[];
  alAgregar: (variantes: VarianteElegida[]) => void;
  alCancelar: () => void;
}

const congelar = (v: Variante): VarianteElegida => ({
  groupId: v.grupoId,
  variantId: v.id,
  name: v.nombre,
  priceDelta: v.delta
});

export function EleccionDeVariantes({
  producto,
  grupos,
  alAgregar,
  alCancelar
}: EleccionDeVariantesProps) {
  const [elegidas, setElegidas] = useState<VarianteElegida[]>([]);
  const [aviso, setAviso] = useState('');
  const [sinBajar, setSinBajar] = useState(false);

  const precio = unitPriceWithVariants({
    unitPrice: producto.precio,
    variantDeltas: elegidas.map((e) => e.priceDelta),
    qty: 1
  });

  const falta = loQueFaltaElegir(grupos, elegidas);
  const foto = producto.foto === null || sinBajar ? null : urlDeFoto(producto.foto);

  const tocar = (grupo: GrupoConVariantes, variante: Variante): void => {
    setAviso('');
    setElegidas((antes) => {
      const yaEsta = antes.some((e) => e.variantId === variante.id);
      if (yaEsta) return antes.filter((e) => e.variantId !== variante.id);

      const delGrupo = antes.filter((e) => e.groupId === grupo.grupo.id);
      // En un grupo de una sola —el tamaño— elegir otra REEMPLAZA. Pedir que
      // desmarque la anterior sería un toque de más en el gesto que más se
      // repite.
      if (grupo.grupo.max === 1) {
        return [...antes.filter((e) => e.groupId !== grupo.grupo.id), congelar(variante)];
      }
      if (delGrupo.length >= grupo.grupo.max) {
        setAviso(
          `En ${grupo.grupo.nombre.toLocaleLowerCase('es')} se eligen hasta ${String(
            grupo.grupo.max
          )}.`
        );
        return antes;
      }
      return [...antes, congelar(variante)];
    });
  };

  return (
    <div className="eleccion">
      <header className="eleccion-encabezado">
        {foto === null ? (
          <span className="eleccion-foto eleccion-foto-hueca" aria-hidden="true" />
        ) : (
          <img
            className="eleccion-foto"
            src={foto}
            alt=""
            onError={() => setSinBajar(true)}
          />
        )}
        <div className="eleccion-quien">
          <h2>{producto.nombre}</h2>
          <span className="eleccion-base">
            {producto.precio === precio
              ? 'precio de lista'
              : `${formatearColones(producto.precio)} + lo elegido`}
          </span>
        </div>
        {/* El número que se le dice al cliente. Se mueve al tocar. */}
        <Cifra tamano="total">{formatearColones(precio)}</Cifra>
      </header>

      {aviso === '' ? null : (
        <Estado forma="barra" tono="aviso">
          <span>{aviso}</span>
        </Estado>
      )}

      <div className="eleccion-grupos">
        {grupos.map((g) => (
          <Panel key={g.grupo.id}>
            <section className="eleccion-grupo">
              <h3>
                {g.grupo.nombre}
                <span className="eleccion-regla">
                  {g.grupo.min > 0
                    ? 'hay que elegir'
                    : g.grupo.max === 1
                      ? 'opcional'
                      : `opcional · hasta ${String(g.grupo.max)}`}
                </span>
              </h3>

              <div className="eleccion-opciones">
                {g.variantes.map((v) => {
                  const puesta = elegidas.some((e) => e.variantId === v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      className="opcion"
                      data-puesta={puesta ? 'si' : 'no'}
                      aria-pressed={puesta}
                      onClick={() => tocar(g, v)}
                    >
                      <span className="opcion-nombre">{v.nombre}</span>
                      <span className="opcion-delta">
                        {v.delta === 0
                          ? 'sin costo'
                          : `${v.delta > 0 ? '+' : '−'}${formatearColones(Math.abs(v.delta))}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </Panel>
        ))}
      </div>

      <div className="eleccion-acciones">
        {falta === null ? null : <span className="eleccion-falta">{falta}</span>}
        <Boton variante="fantasma" onClick={alCancelar}>
          Cancelar
        </Boton>
        {/* NO es `acento`: esta elección se dibuja al lado de la orden, que ya
            tiene el suyo en "Cobrar". Un acento por pantalla, o no hay ninguno
            (DESIGN_RULES). El peso la deja igual de visible sin competir. */}
        <Boton
          variante="normal"
          peso="principal"
          disabled={falta !== null}
          onClick={() => alAgregar(elegidas)}
        >
          Agregar {formatearColones(precio)}
        </Boton>
      </div>
    </div>
  );
}
