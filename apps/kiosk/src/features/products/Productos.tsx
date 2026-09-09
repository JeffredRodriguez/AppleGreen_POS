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
import { Confirmacion } from '../../shared/ui/index.js';
import { EditorDeCategoria } from './EditorDeCategoria.js';
import { EditorDeProducto } from './EditorDeProducto.js';
import { EditorDePromocion } from './EditorDePromocion.js';
import { ListaDePromociones } from './ListaDePromociones.js';
import { Papelera } from './Papelera.js';
import { Selector } from './Selector.js';
import { IconoBasurero } from './iconos.js';
import { promocionNueva } from './promociones.js';
import {
  ORDENES_DEL_CATALOGO,
  QUE_MOSTRAR,
  armarElCatalogo,
  cuantoHayEliminado,
  hayCatalogo,
  huerfanos,
  siguienteOrden
} from './catalogo.js';
import type { OrdenDelCatalogo, QueMostrar } from './catalogo.js';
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
  | { que: 'promocion'; promocion: Promocion; esNueva: boolean }
  /*
   * Y LO ELIMINADO, que tampoco es una vista de `navigation.ts`.
   *
   * Antes era una casilla al lado del buscador. Se mudó acá por el mismo
   * motivo que las promos viven adentro de Productos: es una pantalla del
   * catálogo, y el catálogo ya tiene su sitio en la barra.
   */
  | { que: 'papelera' };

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
    /*
     * LO QUE NO SE PUDO LEER SE DICE, y no se dibuja como una lista vacía.
     *
     * Antes esta pantalla mandaba `[]` mientras la consulta cargaba Y también
     * cuando fallaba, y las dos se veían igual: "No hay ninguna promoción".
     * Es una frase que AFIRMA algo del negocio —que no hay ninguna configurada—
     * y que puede ser falsa; quien la lee va a configurar de nuevo el 2x1 que
     * ya existía. Es el mismo trato que el catálogo le da a su propia consulta
     * treinta líneas más arriba.
     */
    if (promociones.estado !== 'listo') {
      return (
        <div className="productos">
          <div className="productos-encabezado">
            <h1>Promociones</h1>
            <div className="productos-acciones">
              <Boton variante="normal" onClick={() => setEditando({ que: 'nada' })}>
                Volver al catálogo
              </Boton>
            </div>
          </div>
          <Panel>
            <p className="grupo-vacio">
              {promociones.estado === 'cargando'
                ? 'Abriendo las promociones…'
                : promociones.motivo}
            </p>
          </Panel>
        </div>
      );
    }

    return (
      <ListaDePromociones
        promociones={promociones.filas.map(comoLaComeElMotor).map(comoSeEdita)}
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

  if (editando.que === 'papelera') {
    return (
      <Papelera
        categorias={todasLasCategorias}
        productos={todosLosProductos}
        aviso={aviso}
        alHacer={guardar}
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
      alVerPapelera={() => {
        setAviso('');
        setEditando({ que: 'papelera' });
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
  /** Y lo eliminado, que es la otra pantalla del catálogo. */
  alVerPapelera?: () => void;
  alEditarProducto: (producto: Producto) => void;
  alEditarCategoria: (categoria: Categoria) => void;
  alCrearProducto: (categoriaId: string) => void;
  alCrearCategoria: () => void;
}

/**
 * LO QUE SE ESTA POR ELIMINAR, mientras se pregunta.
 *
 * La cuenta de productos de la categoría viaja adentro porque es lo que
 * contesta la pregunta —eliminar una categoría vacía y eliminar la que tiene
 * nueve productos adentro no son la misma decisión— y calcularla dentro del
 * diálogo obligaría a pasarle la lista entera.
 */
type PorEliminar =
  | { que: 'producto'; producto: Producto }
  | { que: 'categoria'; categoria: Categoria; adentro: number };

/** El catalogo dibujado. No sabe de IPC ni de la replica: recibe listas. */
export function ListaDeCatalogo({
  categorias,
  productos,
  aviso = '',
  alHacer,
  alVerPromociones,
  alVerPapelera,
  alEditarProducto,
  alEditarCategoria,
  alCrearProducto,
  alCrearCategoria
}: ListaDeCatalogoProps) {
  const [texto, setTexto] = useState('');
  const [orden, setOrden] = useState<OrdenDelCatalogo>('menu');
  const [mostrar, setMostrar] = useState<QueMostrar>('todo');
  const [porEliminar, setPorEliminar] = useState<PorEliminar | null>(null);

  const grupos = armarElCatalogo(categorias, productos, { texto, orden, mostrar });
  const sueltos = huerfanos(categorias, productos);
  const vivas = categorias.filter((c) => !c.eliminada);
  const enLaPapelera = cuantoHayEliminado(categorias, productos);
  const filtrando = texto.trim() !== '' || mostrar !== 'todo';

  return (
    <div className="productos">
      <div className="productos-encabezado">
        <h1>Productos</h1>
        <div className="productos-acciones">
          {/* EL BASURERO, arriba con las demás acciones y no al lado del
              buscador: abajo se busca lo que SÍ se vende. Lleva la cuenta
              porque un basurero vacío y uno con catorce cosas adentro son dos
              pantallas distintas, y la diferencia se ve sin entrar. */}
          {alVerPapelera === undefined ? null : (
            <span className="productos-basurero">
              <Boton
                variante="fantasma"
                aria-label={
                  enLaPapelera === 0
                    ? 'Ver lo eliminado: no hay nada'
                    : `Ver lo eliminado: ${String(enLaPapelera)}`
                }
                onClick={alVerPapelera}
              >
                <IconoBasurero />
                {enLaPapelera === 0 ? null : (
                  <span className="productos-basurero-cuenta">{enLaPapelera}</span>
                )}
              </Boton>
            </span>
          )}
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

      {/* LOS TRES CONTROLES DE ARRIBA.
          "Ordenar" es lo que reemplazó al número que había que escribir al
          crear cada categoría: el orden lo elige quien mira, cuando mira, y no
          quien cargó el menú hace seis meses. "Mostrar" es del empleado: "lo
          que se acabó" es la lista que se revisa al abrir. */}
      <div className="productos-filtros">
        <Campo
          etiqueta="Buscar"
          value={texto}
          placeholder="Nombre del producto"
          onChange={(evento) => setTexto(evento.target.value)}
        />
        <Selector
          etiqueta="Ordenar"
          value={orden}
          opciones={ORDENES_DEL_CATALOGO}
          onChange={setOrden}
        />
        <Selector etiqueta="Mostrar" value={mostrar} opciones={QUE_MOSTRAR} onChange={setMostrar} />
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
      ) : grupos.length === 0 ? (
        <Panel>
          <p className="grupo-vacio">
            {filtrando
              ? 'Nada con eso. Probá con otro nombre, o poné «Todo» en Mostrar.'
              : 'Todas las categorías están eliminadas. Están en la papelera, y vuelven con un clic.'}
          </p>
        </Panel>
      ) : (
        grupos.map(({ categoria, productos: deLaCategoria, cuantos, enElMenu }) => (
          <section className="grupo" key={categoria.id}>
            <header className="grupo-encabezado">
              <div className="grupo-titulo">
                <h2>{categoria.nombre}</h2>
                {/* La cuenta es de la categoría ENTERA y no de lo que quedó
                    después del filtro: con "Lo que se acabó" puesto, un
                    "0 en el menú de 0" sería una categoría que parece vacía y
                    no lo está. */}
                <span className="grupo-cuenta">
                  {enElMenu} en el menú de {cuantos}
                </span>
              </div>
              <div className="grupo-acciones">
                <Boton variante="fantasma" onClick={() => alCrearProducto(categoria.id)}>
                  Agregar producto
                </Boton>
                <Boton variante="fantasma" onClick={() => alEditarCategoria(categoria)}>
                  Editar
                </Boton>
                {/* Sin `peligro`, y es una decision de la pantalla entera: en
                    Productos el rojo significa UNA sola cosa —"esto no se esta
                    vendiendo"— y la lleva el boton de "Se acabó". Ademas este
                    boton ya no elimina nada: PREGUNTA. El rojo vive adentro del
                    diálogo, que es donde de verdad se decide. */}
                <Boton
                  variante="fantasma"
                  onClick={() => setPorEliminar({ que: 'categoria', categoria, adentro: cuantos })}
                >
                  Eliminar
                </Boton>
              </div>
            </header>

            {deLaCategoria.length === 0 ? (
              <p className="grupo-vacio">Sin productos todavía.</p>
            ) : (
              <Panel>
                <ul className="lista">
                  {deLaCategoria.map((producto) => (
                    <Fila
                      key={producto.id}
                      producto={producto}
                      alEditar={() => alEditarProducto(producto)}
                      alHacer={alHacer}
                      alEliminar={() => setPorEliminar({ que: 'producto', producto })}
                    />
                  ))}
                </ul>
              </Panel>
            )}
          </section>
        ))
      )}

      {/* ────────────────────────────────────────────────────────────────────
          LA PREGUNTA ANTES DE ELIMINAR.

          Antes no había ninguna: "Eliminar" escribía. En una lista densa donde
          "Editar" y "Eliminar" están pegados y todo se toca con el dedo, eso es
          un producto que desaparece del mostrador sin que nadie se entere —el
          catálogo se mira una vez al mes, y el faltante se descubre cobrando—.
          El diálogo dice QUÉ se elimina por su nombre, CUÁNTO se lleva puesto
          si es una categoría, y que vuelve desde la papelera.
          ──────────────────────────────────────────────────────────────────── */}
      {porEliminar === null ? null : porEliminar.que === 'producto' ? (
        <Confirmacion
          titulo={`¿Eliminar ${porEliminar.producto.nombre}?`}
          ayuda="Deja de verse en el mostrador. No se borra: queda en la papelera y vuelve con un clic."
          resumen={[{ que: 'Precio', cuanto: formatearColones(porEliminar.producto.precio) }]}
          queHace="Eliminar el producto"
          alConfirmar={() => {
            alHacer({ nombre: 'eliminarProducto', id: porEliminar.producto.id });
            setPorEliminar(null);
          }}
          alCerrar={() => setPorEliminar(null)}
        />
      ) : (
        <Confirmacion
          titulo={`¿Eliminar ${porEliminar.categoria.nombre}?`}
          ayuda={
            porEliminar.adentro === 0
              ? 'No tiene productos adentro. Queda en la papelera y vuelve con un clic.'
              : 'Los productos que tiene adentro dejan de verse en el mostrador, aunque no se eliminan. Todo vuelve al restaurarla.'
          }
          resumen={[
            {
              que: 'Productos adentro',
              cuanto: String(porEliminar.adentro),
              destacado: porEliminar.adentro > 0
            }
          ]}
          queHace="Eliminar la categoría"
          alConfirmar={() => {
            alHacer({ nombre: 'eliminarCategoria', id: porEliminar.categoria.id });
            setPorEliminar(null);
          }}
          alCerrar={() => setPorEliminar(null)}
        />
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
  alHacer,
  alEliminar
}: {
  producto: Producto;
  alEditar: () => void;
  alHacer: (operacion: unknown) => void;
  alEliminar: () => void;
}) {
  // La foto puede estar en la columna y no en el disco: esta PC estuvo sin red
  // desde que otra la subio. Ese caso se dibuja como el hueco de "sin foto" y
  // no como el icono de imagen rota del navegador, que dice "algo se rompio"
  // cuando lo cierto es "todavia no llego".
  const [sinBajar, setSinBajar] = useState(false);
  const direccion = producto.foto === null || sinBajar ? null : urlDeFoto(producto.foto);

  return (
    // Sin `data-eliminado`: lo eliminado ya no pasa por acá — tiene su propia
    // pantalla, y esta lista es siempre la del negocio andando.
    <li className="fila" data-agotado={producto.disponible ? 'no' : 'si'}>
      {direccion === null ? (
        <span className="fila-foto fila-foto-hueca" aria-hidden="true" />
      ) : (
        <img className="fila-foto" src={direccion} alt="" onError={() => setSinBajar(true)} />
      )}

      <span className="fila-nombre">{producto.nombre}</span>

      <Cifra>{formatearColones(producto.precio)}</Cifra>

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
        {/* Pregunta; no elimina. Ver el diálogo al final de `ListaDeCatalogo`. */}
        <Boton variante="fantasma" onClick={alEliminar}>
          Eliminar
        </Boton>
      </div>
    </li>
  );
}
