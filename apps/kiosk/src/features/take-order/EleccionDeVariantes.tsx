import { useState } from 'react';
import { Boton, Cifra, Estado, Panel } from '@agk/ui-glass';
import { formatearColones, loQueFaltaElegir, unitPriceWithVariants } from '@agk/core';
import type { GrupoConVariantes, Producto, Variante } from '@agk/core';
import type { VarianteElegida } from './carrito.js';

/**
 * ELEGIR EL TAMAÑO Y LOS AGREGADOS.
 *
 * Solo aparece cuando el producto TIENE preguntas que hacer. Un café sin
 * variantes se sigue agregando de un toque, que es lo que hace rapido al
 * mostrador; abrir esta pantalla para todo seria cobrarle a los cien productos
 * simples el costo de los cinco que tienen tamaño.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL PRECIO SE VE MIENTRAS SE ELIGE, Y ES LO IMPORTANTE.
 *
 * Los deltas se suman a la vista: tocar "Grande" mueve el numero de arriba en
 * el momento. Sin eso, quien atiende tiene que sumar de cabeza para poder
 * decirle el precio al cliente que esta enfrente — y ese es exactamente el
 * tipo de cuenta mental que hace que una pantalla se sienta inusable.
 *
 * El precio nunca baja de cero: una variante "sin queso −200" sobre un
 * producto de ₡150 no puede convertir la linea en un pago al cliente. El piso
 * lo pone `unitPriceWithVariants`, el mismo que usa el RPC.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Lo que se lleva al carrito NO es el id de la variante: es su nombre y su
 * delta CONGELADOS. El catalogo puede renombrar "Grande" o cambiarle el precio
 * mañana, y esta orden tiene que seguir diciendo lo que se vendio hoy.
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

  const precio = unitPriceWithVariants({
    unitPrice: producto.precio,
    variantDeltas: elegidas.map((e) => e.priceDelta),
    qty: 1
  });

  const falta = loQueFaltaElegir(grupos, elegidas);

  const tocar = (grupo: GrupoConVariantes, variante: Variante): void => {
    setAviso('');
    setElegidas((antes) => {
      const yaEsta = antes.some((e) => e.variantId === variante.id);
      if (yaEsta) return antes.filter((e) => e.variantId !== variante.id);

      const delGrupo = antes.filter((e) => e.groupId === grupo.grupo.id);
      // En un grupo de una sola —el tamaño— elegir otra REEMPLAZA. Pedir que
      // desmarque la anterior seria un toque de mas en el gesto que mas se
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
        <h2>{producto.nombre}</h2>
        <Cifra tamano="total">{formatearColones(precio)}</Cifra>
      </header>

      {aviso === '' ? null : (
        <Estado forma="barra" tono="aviso">
          <span>{aviso}</span>
        </Estado>
      )}

      <Panel>
        <div className="eleccion-grupos">
          {grupos.map((g) => (
            <section className="eleccion-grupo" key={g.grupo.id}>
              <h3>
                {g.grupo.nombre}
                <span className="eleccion-regla">
                  {g.grupo.min > 0
                    ? 'hay que elegir'
                    : g.grupo.max === 1
                      ? 'opcional'
                      : `hasta ${String(g.grupo.max)}`}
                </span>
              </h3>
              <div className="eleccion-opciones">
                {g.variantes.map((v) => {
                  const puesta = elegidas.some((e) => e.variantId === v.id);
                  return (
                    <Boton
                      key={v.id}
                      variante={puesta ? 'normal' : 'fantasma'}
                      aria-pressed={puesta}
                      onClick={() => tocar(g, v)}
                    >
                      {v.nombre}
                      {v.delta === 0
                        ? ''
                        : ` ${v.delta > 0 ? '+' : '−'}${formatearColones(Math.abs(v.delta))}`}
                    </Boton>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </Panel>

      <div className="eleccion-acciones">
        {falta === null ? null : <span className="eleccion-falta">{falta}</span>}
        <Boton variante="fantasma" onClick={alCancelar}>
          Cancelar
        </Boton>
        {/* NO es `acento`: esta eleccion se dibuja al lado de la orden, que ya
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
