import { useState } from 'react';
import { Boton, Campo, Cifra, Estado, Panel } from '@agk/ui-glass';
import {
  categoriaSchema,
  comoLaComeElMotor,
  comoSeEdita,
  promocionDelMotorSchema,
  formatearColones,
  productoSchema,
  uuidV7
} from '@agk/core';
import type { Categoria, Producto, Promocion } from '@agk/core';
import { escribir, useConsulta, urlDeFoto } from '../../shared/datos/index.js';
import { EditorDeCategoria } from './EditorDeCategoria.js';
import { EditorDeProducto } from './EditorDeProducto.js';
import { EditorDePromocion } from './EditorDePromocion.js';
import { ListaDePromociones } from './ListaDePromociones.js';
import { promocionNueva } from './promociones.js';
import {
  agrupar,
  buscar,
  cuantosEnElMenu,
  hayCatalogo,
  huerfanos,
  siguienteOrden
} from './catalogo.js';
// La hoja de la rebanada la trae la rebanada. Ver el comentario de main.tsx.
import './productos.css';

/**
 * EL CATALOGO: lo que el negocio vende.
 *
 * Es la primera pantalla con datos de verdad, y por eso es la primera que usa
 * la capa reactiva sobre IPC del README 5.2. Lee de la REPLICA LOCAL —nunca de
 * la red— asi que funciona igual sin internet, que es la salida de F3.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ESTA PANTALLA LA USA EL DUEÑO UNA VEZ Y EL EMPLEADO TODOS LOS DIAS.
 *
 * El dueño carga el menu al principio: crear, poner precio, poner foto. Eso
 * pasa una vez y puede tomar su tiempo.
 *
 * El empleado hace UNA sola cosa: apagar lo que se acabo. Por eso "Hay" y "Se
 * acabó" es un boton en la fila —un clic, sin abrir nada— y no una casilla
 * adentro del formulario. Es lo que mas se toca y es lo que esta mas a mano.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Va partido en dos: `Productos` habla con el proceso principal y
 * `ListaDeCatalogo` solo dibuja. Es lo que permite mirarla en el banco con
 * datos de muestra —en los dos shells y las dos variantes de cristal— sin
 * levantar Electron ni tocar la base. La misma costura que ya tiene Ajustes
 * con `Comparacion`.
 */

type Editando =
  | { que: 'nada' }
  | { que: 'producto'; producto: Producto; esNuevo: boolean }
  | { que: 'categoria'; categoria: Categoria; esNueva: boolean }
  /*
   * LAS PROMOS VIVEN ADENTRO DE PRODUCTOS y no son una octava vista.
   *
   * `navigation.ts` es uno de los dos archivos compartidos entre los tres devs
   * y se acuerda por PR (README 9): una vista mas no se agrega para una
   * pantalla que el dueño abre una vez al mes. Y ademas pertenece acá: una
   * promo es una regla SOBRE el catalogo, y se configura eligiendo productos y
   * categorias que estan a un clic de distancia.
   */
  | { que: 'promociones' }
  | { que: 'promocion'; promocion: Promocion; esNueva: boolean };

export interface ProductosProps {
  /** El reloj CORREGIDO: decide qué promo está corriendo ahora (README 5.5). */
  ahora: () => Date;
}

export function Productos({ ahora }: ProductosProps) {
  const categorias = useConsulta('categorias', categoriaSchema);
  const productos = useConsulta('productos', productoSchema);
  const promociones = useConsulta('promociones', promocionDelMotorSchema);

  const [editando, setEditando] = useState<Editando>({ que: 'nada' });
  const [aviso, setAviso] = useState('');

  if (categorias.estado === 'cargando' || productos.estado === 'cargando') {
    return (
      <div className="productos">
        <h1>Productos</h1>
        <Panel>
          <p>Abriendo el catálogo…</p>
        </Panel>
      </div>
    );
  }

  if (categorias.estado === 'sin-datos' || productos.estado === 'sin-datos') {
    const motivo =
      categorias.estado === 'sin-datos'
        ? categorias.motivo
        : (productos as { motivo: string }).motivo;
    return (
      <div className="productos">
        <h1>Productos</h1>
        <Panel>
          {/* El motivo ya viene escrito como una frase entera desde el puente:
              pegarle un prefijo aca lo dejaria con dos puntos finales. */}
          <p>{motivo}</p>
        </Panel>
      </div>
    );
  }

  const todasLasCategorias = categorias.filas;
  const todosLosProductos = productos.filas;

  // --- Los dos formularios, cuando toca -----------------------------------
  if (editando.que === 'producto') {
    return (
      <EditorDeProducto
        producto={editando.producto}
        esNuevo={editando.esNuevo}
        categorias={todasLasCategorias.filter((c) => !c.eliminada)}
        alTerminar={() => setEditando({ que: 'nada' })}
      />
    );
  }
  if (editando.que === 'categoria') {
    return (
      <EditorDeCategoria
        categoria={editando.categoria}
        esNueva={editando.esNueva}
        alTerminar={() => setEditando({ que: 'nada' })}
      />
    );
  }

  // --- Las promociones ----------------------------------------------------
  const guardar = (operacion: unknown): void => {
    setAviso('');
    void escribir(operacion).then((r) => {
      if (!r.ok) setAviso(r.motivo);
    });
  };

  if (editando.que === 'promocion') {
    return (
      <EditorDePromocion
        promocion={editando.promocion}
        esNueva={editando.esNueva}
        productos={todosLosProductos}
        categorias={todasLasCategorias}
        aviso={aviso}
        alCancelar={() => setEditando({ que: 'promociones' })}
        alGuardar={(promocion) => {
          guardar({ nombre: 'guardarPromocion', promocion });
          setEditando({ que: 'promociones' });
        }}
      />
    );
  }

  if (editando.que === 'promociones') {
    return (
      <ListaDePromociones
        promociones={
          promociones.estado === 'listo'
            ? promociones.filas.map(comoLaComeElMotor).map(comoSeEdita)
            : []
        }
        productos={todosLosProductos}
        categorias={todasLasCategorias}
        ahora={ahora()}
        aviso={aviso}
        alEditar={(promocion) => setEditando({ que: 'promocion', promocion, esNueva: false })}
        alPrender={(id, activa) => guardar({ nombre: 'promocionActiva', id, activa })}
        alCrear={() =>
          setEditando({ que: 'promocion', promocion: promocionNueva(), esNueva: true })
        }
        alVolver={() => setEditando({ que: 'nada' })}
      />
    );
  }

  return (
    <ListaDeCatalogo
      categorias={todasLasCategorias}
      productos={todosLosProductos}
      aviso={aviso}
      alVerPromociones={() => {
        setAviso('');
        setEditando({ que: 'promociones' });
      }}
      alHacer={(operacion) => {
        setAviso('');
        void escribir(operacion).then((r) => {
          if (!r.ok) setAviso(r.motivo);
        });
      }}
      alEditarProducto={(producto) => setEditando({ que: 'producto', producto, esNuevo: false })}
      alEditarCategoria={(categoria) =>
        setEditando({ que: 'categoria', categoria, esNueva: false })
      }
      alCrearProducto={(categoriaId) =>
        setEditando({
          que: 'producto',
          esNuevo: true,
          producto: {
            id: uuidV7(),
            categoriaId,
            nombre: '',
            precio: 0,
            foto: null,
            disponible: true,
            activo: true,
            eliminado: false
          }
        })
      }
      alCrearCategoria={() =>
        setEditando({
          que: 'categoria',
          esNueva: true,
          categoria: {
            id: uuidV7(),
            nombre: '',
            orden: siguienteOrden(todasLasCategorias),
            activa: true,
            eliminada: false
          }
        })
      }
    />
  );
}

export interface ListaDeCatalogoProps {
  categorias: readonly Categoria[];
  productos: readonly Producto[];
  aviso?: string;
  alHacer: (operacion: unknown) => void;
  /** Las promos son una regla SOBRE el catálogo: se llega desde acá. */
  alVerPromociones?: () => void;
  alEditarProducto: (producto: Producto) => void;
  alEditarCategoria: (categoria: Categoria) => void;
  alCrearProducto: (categoriaId: string) => void;
  alCrearCategoria: () => void;
}

/** El catalogo dibujado. No sabe de IPC ni de la replica: recibe listas. */
export function ListaDeCatalogo({
  categorias,
  productos,
  aviso = '',
  alHacer,
  alVerPromociones,
  alEditarProducto,
  alEditarCategoria,
  alCrearProducto,
  alCrearCategoria
}: ListaDeCatalogoProps) {
  const [texto, setTexto] = useState('');
  const [verEliminados, setVerEliminados] = useState(false);

  const grupos = agrupar(categorias, buscar(productos, texto), verEliminados);
  const sueltos = huerfanos(categorias, productos);
  const vivas = categorias.filter((c) => !c.eliminada);

  return (
    <div className="productos">
      <div className="productos-encabezado">
        <h1>Productos</h1>
        <div className="productos-acciones">
          {alVerPromociones === undefined ? null : (
            <Boton variante="normal" onClick={alVerPromociones}>
              Promociones
            </Boton>
          )}
          <Boton variante="normal" onClick={alCrearCategoria}>
            Nueva categoría
          </Boton>
          <Boton
            variante="acento"
            disabled={vivas.length === 0}
            onClick={() => {
              const primera = vivas[0];
              if (primera !== undefined) alCrearProducto(primera.id);
            }}
          >
            Nuevo producto
          </Boton>
        </div>
      </div>

      {aviso === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{aviso}</span>
        </Estado>
      )}

      <div className="productos-filtros">
        <Campo
          etiqueta="Buscar"
          value={texto}
          placeholder="Nombre del producto"
          onChange={(evento) => setTexto(evento.target.value)}
        />
        <label className="productos-interruptor">
          <input
            type="checkbox"
            checked={verEliminados}
            onChange={(evento) => setVerEliminados(evento.target.checked)}
          />
          <span>Ver lo eliminado</span>
        </label>
      </div>

      {/* NADA QUE VENDER. Es el estado en el que el dueño cree que termino de
          cargar el menu y la pantalla de tomar orden abre vacia: hay productos,
          pero ninguno esta disponible, activo y sin borrar a la vez. Sin este
          aviso no hay forma de darse cuenta desde aca. */}
      {productos.length > 0 && !hayCatalogo(categorias, productos) ? (
        <Estado forma="barra" tono="aviso">
          <span>
            Ningún producto se puede vender ahora mismo: revisá que estén disponibles y que su
            categoría no esté eliminada.
          </span>
        </Estado>
      ) : null}

      {/* LOS HUERFANOS PRIMERO. Un producto sin categoria visible existe, se
          sincroniza y no sale en ninguna lista: si no se avisa arriba de todo,
          nadie lo encuentra nunca. */}
      {sueltos.length === 0 ? null : (
        <Estado forma="barra" tono="aviso">
          <span>
            {sueltos.length === 1
              ? '1 producto quedó en una categoría que ya no existe. Editalo y movelo a otra.'
              : `${String(sueltos.length)} productos quedaron en categorías que ya no existen.`}
          </span>
        </Estado>
      )}

      {categorias.length === 0 ? (
        <Panel>
          <p>
            Todavía no hay categorías. Creá la primera —Bebidas, Platos fuertes— y después
            agregá los productos adentro.
          </p>
        </Panel>
      ) : (
        grupos.map(({ categoria, productos: deLaCategoria }) => (
          <section
            className="grupo"
            key={categoria.id}
            data-eliminada={categoria.eliminada ? 'si' : 'no'}
          >
            <header className="grupo-encabezado">
              <div className="grupo-titulo">
                <h2>{categoria.nombre}</h2>
                <span className="grupo-cuenta">
                  {cuantosEnElMenu(deLaCategoria)} en el menú de {deLaCategoria.length}
                </span>
                {categoria.eliminada ? (
                  <Estado forma="punto" tono="error" hueco>
                    <span>Eliminada</span>
                  </Estado>
                ) : null}
              </div>
              <div className="grupo-acciones">
                {categoria.eliminada ? (
                  <Boton
                    variante="fantasma"
                    onClick={() => alHacer({ nombre: 'restaurarCategoria', id: categoria.id })}
                  >
                    Restaurar
                  </Boton>
                ) : (
                  <>
                    <Boton variante="fantasma" onClick={() => alCrearProducto(categoria.id)}>
                      Agregar producto
                    </Boton>
                    <Boton variante="fantasma" onClick={() => alEditarCategoria(categoria)}>
                      Editar
                    </Boton>
                    {/* Sin `peligro`, y es una decision de la pantalla entera:
                        en Productos el rojo significa UNA sola cosa —"esto no
                        se esta vendiendo"— y la lleva el boton de "Se acabó".
                        Un "Eliminar" rojo por cada categoria pintaba de alerta
                        la accion mas reversible que hay: el borrado es suave,
                        se ve con "Ver lo eliminado" y se deshace con un clic. */}
                    <Boton
                      variante="fantasma"
                      onClick={() => alHacer({ nombre: 'eliminarCategoria', id: categoria.id })}
                    >
                      Eliminar
                    </Boton>
                  </>
                )}
              </div>
            </header>

            {deLaCategoria.length === 0 ? (
              <p className="grupo-vacio">
                {texto === '' ? 'Sin productos todavía.' : 'Ninguno con ese nombre.'}
              </p>
            ) : (
              <Panel>
                <ul className="lista">
                  {deLaCategoria.map((producto) => (
                    <Fila
                      key={producto.id}
                      producto={producto}
                      alEditar={() => alEditarProducto(producto)}
                      alHacer={alHacer}
                    />
                  ))}
                </ul>
              </Panel>
            )}
          </section>
        ))
      )}
    </div>
  );
}

/**
 * UNA FILA.
 *
 * La foto va chica y cuadrada: sirve para reconocer el producto de un vistazo,
 * no para lucirla. Un producto sin foto muestra su hueco y no una imagen rota
 * — que es lo que se ve mientras la foto todavia no bajo a esta PC.
 */
function Fila({
  producto,
  alEditar,
  alHacer
}: {
  producto: Producto;
  alEditar: () => void;
  alHacer: (operacion: unknown) => void;
}) {
  // La foto puede estar en la columna y no en el disco: esta PC estuvo sin red
  // desde que otra la subio. Ese caso se dibuja como el hueco de "sin foto" y
  // no como el icono de imagen rota del navegador, que dice "algo se rompio"
  // cuando lo cierto es "todavia no llego".
  const [sinBajar, setSinBajar] = useState(false);
  const direccion = producto.foto === null || sinBajar ? null : urlDeFoto(producto.foto);

  return (
    <li
      className="fila"
      data-eliminado={producto.eliminado ? 'si' : 'no'}
      data-agotado={producto.disponible ? 'no' : 'si'}
    >
      {direccion === null ? (
        <span className="fila-foto fila-foto-hueca" aria-hidden="true" />
      ) : (
        <img className="fila-foto" src={direccion} alt="" onError={() => setSinBajar(true)} />
      )}

      <span className="fila-nombre">{producto.nombre}</span>

      <Cifra>{formatearColones(producto.precio)}</Cifra>

      {producto.eliminado ? (
        <div className="fila-acciones">
          <Estado forma="punto" tono="error" hueco>
            <span>Eliminado</span>
          </Estado>
          <Boton
            variante="fantasma"
            onClick={() => alHacer({ nombre: 'restaurarProducto', id: producto.id })}
          >
            Restaurar
          </Boton>
        </div>
      ) : (
        <div className="fila-acciones">
          {/* El boton que mas se toca en el dia. Dice el ESTADO, no la accion:
              "Hay" es lo que pasa ahora, y tocarlo lo cambia. */}
          <Boton
            variante={producto.disponible ? 'normal' : 'peligro'}
            onClick={() =>
              alHacer({
                nombre: 'disponibilidad',
                id: producto.id,
                disponible: !producto.disponible
              })
            }
          >
            {producto.disponible ? 'Hay' : 'Se acabó'}
          </Boton>
          <Boton variante="fantasma" onClick={alEditar}>
            Editar
          </Boton>
          <Boton
            variante="fantasma"
            onClick={() => alHacer({ nombre: 'eliminarProducto', id: producto.id })}
          >
            Eliminar
          </Boton>
        </div>
      )}
    </li>
  );
}
