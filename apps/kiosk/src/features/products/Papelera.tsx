import { Boton, Cifra, Estado, Panel } from '@agk/ui-glass';
import { formatearColones } from '@agk/core';
import type { Categoria, Producto } from '@agk/core';
import { loEliminado } from './catalogo.js';

/**
 * LA PAPELERA: lo que se eliminó, y sigue estando.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE ES UNA PANTALLA Y NO UNA CASILLA.
 *
 * Antes era un interruptor al lado del buscador: "Ver lo eliminado" prendía
 * filas tachadas EN MEDIO del catálogo. Son dos trabajos distintos —en el
 * catálogo se busca algo para venderlo o corregirlo; acá se busca algo para
 * traerlo de vuelta— y mezclados el primero paga el precio: la lista del día a
 * día carga con filas que nadie va a tocar, y la casilla ocupaba el renglón de
 * los filtros que sí se usan todos los días.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * NADA DE ESTO SE FUE DE LA BASE. El borrado del catálogo es suave —
 * `deleted_at`, README 5.12— y esta pantalla es la prueba: restaurar es un
 * clic, y por eso "Eliminar" no lleva el rojo de peligro en ningún lado.
 */

export interface PapeleraProps {
  categorias: readonly Categoria[];
  productos: readonly Producto[];
  aviso?: string;
  alHacer: (operacion: unknown) => void;
  alVolver: () => void;
}

export function Papelera({ categorias, productos, aviso = '', alHacer, alVolver }: PapeleraProps) {
  const { categorias: borradas, productos: borrados } = loEliminado(categorias, productos);
  const vacia = borradas.length === 0 && borrados.length === 0;

  return (
    <div className="productos">
      <div className="productos-encabezado">
        <h1>Eliminados</h1>
        <div className="productos-acciones">
          <Boton variante="normal" onClick={alVolver}>
            Volver al catálogo
          </Boton>
        </div>
      </div>

      {aviso === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{aviso}</span>
        </Estado>
      )}

      {vacia ? (
        <Panel>
          <p className="grupo-vacio">
            No hay nada eliminado. Lo que se elimine del catálogo aparece acá y se puede
            devolver con un clic.
          </p>
        </Panel>
      ) : null}

      {borradas.length === 0 ? null : (
        <section className="grupo">
          <header className="grupo-encabezado">
            <div className="grupo-titulo">
              <h2>Categorías</h2>
              <span className="grupo-cuenta">
                {borradas.length === 1 ? '1 eliminada' : `${String(borradas.length)} eliminadas`}
              </span>
            </div>
          </header>
          <Panel>
            <ul className="lista">
              {borradas.map((categoria) => (
                <li className="fila fila-papelera" key={categoria.id}>
                  <span className="fila-nombre">{categoria.nombre}</span>
                  {/* Cuántos productos vuelven con ella. Es el número que
                      decide si restaurarla es lo que se quería hacer. */}
                  <span className="fila-donde">
                    {cuantosAdentro(productos, categoria.id)} adentro
                  </span>
                  <div className="fila-acciones">
                    <Boton
                      variante="normal"
                      onClick={() => alHacer({ nombre: 'restaurarCategoria', id: categoria.id })}
                    >
                      Restaurar
                    </Boton>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        </section>
      )}

      {borrados.length === 0 ? null : (
        <section className="grupo">
          <header className="grupo-encabezado">
            <div className="grupo-titulo">
              <h2>Productos</h2>
              <span className="grupo-cuenta">
                {borrados.length === 1 ? '1 eliminado' : `${String(borrados.length)} eliminados`}
              </span>
            </div>
          </header>
          <Panel>
            <ul className="lista">
              {borrados.map(({ producto, categoria, huerfano }) => (
                <li className="fila fila-papelera" key={producto.id}>
                  <span className="fila-nombre">{producto.nombre}</span>
                  {/* DONDE VUELVE, y el aviso cuando volver no alcanza: si su
                      categoría también está eliminada, restaurar el producto no
                      lo devuelve al menú, y sin decirlo parece que el botón no
                      hizo nada. */}
                  <span className="fila-donde" data-huerfano={huerfano ? 'si' : 'no'}>
                    {huerfano ? `${categoria}, que también está eliminada` : categoria}
                  </span>
                  <Cifra>{formatearColones(producto.precio)}</Cifra>
                  <div className="fila-acciones">
                    <Boton
                      variante="normal"
                      onClick={() => alHacer({ nombre: 'restaurarProducto', id: producto.id })}
                    >
                      Restaurar
                    </Boton>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        </section>
      )}
    </div>
  );
}

/** Los productos que vuelven con la categoría: los suyos que no están borrados. */
const cuantosAdentro = (productos: readonly Producto[], categoriaId: string): number =>
  productos.filter((p) => p.categoriaId === categoriaId && !p.eliminado).length;
