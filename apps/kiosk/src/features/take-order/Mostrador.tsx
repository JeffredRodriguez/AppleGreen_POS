import { useState } from 'react';
import { Boton, Campo, Cifra, Estado, Panel } from '@agk/ui-glass';
import {
  buscarProductos,
  estaEnElMenu,
  formatearColones,
  gruposDelProducto,
  seMuestraLaCategoria,
  uuidV7
} from '@agk/core';
import type {
  Categoria,
  Colones,
  GrupoDeVariantes,
  Producto,
  Variante as VarianteDelCatalogo
} from '@agk/core';
import { urlDeFoto } from '../../shared/datos/index.js';
import {
  agregar,
  aplicarDescuento,
  cambiarCantidad,
  carritoVacio,
  precioDeUnaUnidad,
  quitar,
  quitarDescuento,
  sePuedeCobrar,
  totalDeLaLinea,
  totales
} from './carrito.js';
import type {
  Carrito,
  DescuentoAAplicar,
  PagoDelCobro,
  ResultadoDelCobro,
  VarianteElegida
} from './carrito.js';
import { Cobro } from './Cobro.js';
import { Descuento } from './Descuento.js';
import { EleccionDeVariantes } from './EleccionDeVariantes.js';

/**
 * EL MOSTRADOR: el catalogo a la izquierda, la orden a la derecha.
 *
 * Es la pantalla donde se pasa el dia, asi que manda una sola cosa: **cuantos
 * toques cuesta una venta**. Un producto SIN variantes se agrega con un clic
 * —sin abrir nada, sin elegir cantidad— y la cantidad se ajusta despues si
 * hace falta, que es lo que pasa una de cada diez veces.
 *
 * Un producto CON variantes abre la eleccion en la columna del catalogo, con
 * la orden todavia a la vista. Solo los que tienen preguntas la abren: cobrarle
 * ese paso a los cien productos simples por los cinco que tienen tamaño seria
 * hacer mas lento lo que mas se repite.
 *
 * No sabe de IPC ni de la replica: recibe listas y devuelve una orden cobrada.
 * Es la misma costura que `ListaDeCatalogo`, y sirve para lo mismo — poder
 * mirarla en el banco sin levantar Electron.
 */

export interface MostradorProps {
  categorias: readonly Categoria[];
  productos: readonly Producto[];
  grupos: readonly GrupoDeVariantes[];
  variantes: readonly VarianteDelCatalogo[];
  /**
   * Escribe la orden. `ordenId` es la clave de idempotencia (README 5.17): la
   * misma en cada reintento del mismo cobro, para que dos toques del boton no
   * produzcan dos ventas.
   */
  alCobrar: (
    carrito: Carrito,
    ordenId: string,
    pagos: PagoDelCobro[]
  ) => Promise<ResultadoDelCobro>;
}

export function Mostrador({
  categorias,
  productos,
  grupos,
  variantes,
  alCobrar
}: MostradorProps) {
  const [carrito, setCarrito] = useState<Carrito>(carritoVacio());
  const [categoriaActiva, setCategoriaActiva] = useState<string | null>(null);
  /** El producto cuyas variantes se estan eligiendo, si hay uno. */
  const [eligiendo, setEligiendo] = useState<Producto | null>(null);
  /**
   * BUSCAR ES MAS RAPIDO QUE ENCONTRAR LA PESTAÑA.
   *
   * Con veinte categorias, las pestañas ocupaban tres filas y un tercio de la
   * pantalla, y encontrar una era leerlas todas. Escribir "bat" cruza el menu
   * entero en dos toques. Mientras hay texto las pestañas no se muestran: no
   * aplican, y dejarlas encendidas hace creer que el resultado esta filtrado
   * por la que este activa.
   */
  const [buscado, setBuscado] = useState('');
  /**
   * El id de la orden se genera AL ENTRAR al cobro y no al confirmar: si el
   * primer intento falla y alguien vuelve a darle, tiene que ser el mismo id.
   * `null` significa que todavia se esta armando la orden.
   */
  const [cobrando, setCobrando] = useState<string | null>(null);
  const [ultima, setUltima] = useState('');

  const visibles = categorias.filter(seMuestraLaCategoria);
  const activa = categoriaActiva ?? visibles[0]?.id ?? null;
  const buscando = buscado.trim() !== '';
  const enElMenu = productos.filter(estaEnElMenu);
  const delMenu = buscando
    ? buscarProductos(enElMenu, buscado)
    : enElMenu.filter((p) => activa === null || p.categoriaId === activa);

  const cuenta = totales(carrito);

  const meter = (p: Producto, elegidas: readonly VarianteElegida[] = []): void => {
    setCarrito((c) =>
      agregar(c, {
        productoId: p.id,
        nombre: p.nombre,
        precioUnitario: p.precio,
        variantes: elegidas
      })
    );
  };

  if (cobrando !== null) {
    return (
      <Cobro
        total={cuenta.total}
        alVolver={() => setCobrando(null)}
        alConfirmar={async (pagos, vueltoTotal) => {
          const r = await alCobrar(carrito, cobrando, pagos);
          if (r.ok) {
            setCarrito(carritoVacio());
            setCobrando(null);
            setUltima(acuse(r.numero, vueltoTotal));
          }
          return r;
        }}
      />
    );
  }

  const preguntas = eligiendo === null ? [] : gruposDelProducto(grupos, variantes, eligiendo.id);

  return (
    <div className="mostrador">
      <section className="mostrador-catalogo">
        {eligiendo !== null && preguntas.length > 0 ? (
          <EleccionDeVariantes
            producto={eligiendo}
            grupos={preguntas}
            alCancelar={() => setEligiendo(null)}
            alAgregar={(elegidas) => {
              meter(eligiendo, elegidas);
              setEligiendo(null);
            }}
          />
        ) : (
          <>
            <div className="mostrador-buscar">
              <Campo
                etiqueta="Buscar en el menú"
                value={buscado}
                placeholder="Nombre del producto"
                onChange={(evento) => setBuscado(evento.target.value)}
              />
              {buscando ? (
                <Boton variante="fantasma" onClick={() => setBuscado('')}>
                  Ver por categoría
                </Boton>
              ) : null}
            </div>

            {buscando ? (
              <p className="mostrador-resultados">
                {delMenu.length === 1
                  ? '1 producto en todo el menú'
                  : `${String(delMenu.length)} productos en todo el menú`}
              </p>
            ) : (
              /* UNA SOLA FILA QUE SE DESLIZA. Envueltas en varias filas, veinte
                 categorías se comen un tercio de la pantalla — y lo que hay
                 abajo es lo que se vende. */
              <div className="mostrador-pestanas" role="tablist" aria-label="Categorías">
                {visibles.map((c) => (
                  <Boton
                    key={c.id}
                    variante={c.id === activa ? 'normal' : 'fantasma'}
                    onClick={() => setCategoriaActiva(c.id)}
                  >
                    {c.nombre}
                  </Boton>
                ))}
              </div>
            )}

            {delMenu.length === 0 ? (
              <Panel>
                <p>
                  {buscando
                    ? `Nada en el menú se llama así.`
                    : visibles.length === 0
                      ? 'Todavía no hay catálogo. Cargalo en Productos.'
                      : 'No hay nada disponible en esta categoría.'}
                </p>
              </Panel>
            ) : (
              <div className="mostrador-cuadricula">
                {delMenu.map((p) => (
                  <BotonDeProducto
                    key={p.id}
                    producto={p}
                    tieneVariantes={gruposDelProducto(grupos, variantes, p.id).length > 0}
                    alTocar={() => {
                      // La pregunta se hace UNA vez, aca: si el producto no
                      // tiene grupos vivos, entra derecho al carrito.
                      if (gruposDelProducto(grupos, variantes, p.id).length > 0) {
                        setEligiendo(p);
                      } else {
                        meter(p);
                      }
                    }}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </section>

      <section className="mostrador-orden">
        <Panel nivel="elevada">
          <div className="orden">
            <header className="orden-encabezado">
              <h2>Orden en curso</h2>
              {ultima === '' ? null : <span className="orden-ultima">{ultima}</span>}
            </header>

            {carrito.lineas.length === 0 ? (
              <p className="orden-vacia">Tocá un producto para empezar.</p>
            ) : (
              <ul className="orden-lineas">
                {carrito.lineas.map((l) => (
                  <li className="orden-linea" key={l.id}>
                    <div className="orden-linea-cantidad">
                      <Boton
                        variante="fantasma"
                        onClick={() => setCarrito((c) => cambiarCantidad(c, l.id, l.cantidad - 1))}
                        aria-label={`Quitar uno de ${l.nombre}`}
                      >
                        −
                      </Boton>
                      <Cifra>{String(l.cantidad)}</Cifra>
                      <Boton
                        variante="fantasma"
                        onClick={() => setCarrito((c) => cambiarCantidad(c, l.id, l.cantidad + 1))}
                        aria-label={`Agregar uno de ${l.nombre}`}
                      >
                        +
                      </Boton>
                    </div>

                    <div className="orden-linea-que">
                      <span className="orden-linea-nombre">{l.nombre}</span>
                      {l.variantes.length === 0 ? null : (
                        <span className="orden-linea-detalle">
                          {l.variantes.map((v) => v.name).join(' · ')}
                        </span>
                      )}
                      {l.notas === undefined ? null : (
                        <span className="orden-linea-detalle">{l.notas}</span>
                      )}
                      <span className="orden-linea-detalle">
                        {formatearColones(precioDeUnaUnidad(l))} c/u
                      </span>
                    </div>

                    <Cifra>{formatearColones(totalDeLaLinea(l))}</Cifra>

                    <Boton
                      variante="fantasma"
                      onClick={() => setCarrito((c) => quitar(c, l.id))}
                      aria-label={`Sacar ${l.nombre}`}
                    >
                      ×
                    </Boton>
                  </li>
                ))}
              </ul>
            )}

            {carrito.descuentos.length === 0 ? null : (
              <ul className="orden-descuentos">
                {carrito.descuentos.map((d) => (
                  <li key={d.id}>
                    <span>
                      {comoSeLlamaElMotivo(d.reason)}
                      {d.kind === 'percent' ? ` ${String(d.value)}%` : ''}
                      {d.lineaId === undefined
                        ? ''
                        : ` · ${nombreDeLaLinea(carrito, d.lineaId)}`}
                    </span>
                    <Cifra>−{formatearColones(d.amount)}</Cifra>
                    <Boton
                      variante="fantasma"
                      onClick={() => setCarrito((c) => quitarDescuento(c, d.id))}
                      aria-label="Quitar el descuento"
                    >
                      ×
                    </Boton>
                  </li>
                ))}
              </ul>
            )}

            <Descuento
              carrito={carrito}
              alAplicar={(que: DescuentoAAplicar) => {
                const r = aplicarDescuento(carrito, que);
                if (!r.ok) return r.motivo;
                setCarrito(r.carrito);
                return null;
              }}
            />

            <dl className="orden-cuenta">
              <div>
                <dt>Subtotal</dt>
                <dd>
                  <Cifra tamano="tenue">{formatearColones(cuenta.subtotal)}</Cifra>
                </dd>
              </div>
              {cuenta.discountTotal === 0 ? null : (
                <div>
                  <dt>Descuentos</dt>
                  <dd>
                    <Cifra tamano="tenue">−{formatearColones(cuenta.discountTotal)}</Cifra>
                  </dd>
                </div>
              )}
              <div className="orden-total">
                <dt>Total</dt>
                <dd>
                  <Cifra tamano="total">{formatearColones(cuenta.total)}</Cifra>
                </dd>
              </div>
            </dl>

            <Boton
              variante="acento"
              peso="principal"
              ancho="completo"
              disabled={!sePuedeCobrar(carrito)}
              onClick={() => setCobrando(uuidV7())}
            >
              Cobrar
            </Boton>
          </div>
        </Panel>
      </section>
    </div>
  );
}

/** Como se dice cada motivo en la orden. Los mismos cuatro del enum. */
const MOTIVOS: Record<string, string> = {
  promo: 'Promoción',
  cortesia: 'Cortesía',
  '2x1': '2x1',
  ajuste: 'Ajuste'
};

const comoSeLlamaElMotivo = (reason: string): string => MOTIVOS[reason] ?? reason;

const nombreDeLaLinea = (carrito: Carrito, lineaId: string): string =>
  carrito.lineas.find((l) => l.id === lineaId)?.nombre ?? 'una línea';

/**
 * EL ACUSE DEL COBRO: el numero para llamar y el vuelto para entregar.
 *
 * Son las dos cosas que hay que hacer inmediatamente despues de cobrar, y las
 * dos se olvidan si la pantalla ya se limpio. Decir "se cobró" y nada mas es
 * lo mismo que no decir nada.
 */
function acuse(numero: string | undefined, vueltoTotal: Colones): string {
  const cual = numero === undefined ? 'la orden' : numero;
  return vueltoTotal === 0
    ? `Se cobró ${cual}`
    : `Se cobró ${cual} · vuelto ${formatearColones(vueltoTotal)}`;
}

/**
 * UN PRODUCTO, como boton.
 *
 * La foto va de fondo y el nombre encima: en el mostrador se reconoce por la
 * imagen, y el nombre esta para desempatar. Un producto sin foto muestra su
 * hueco y se lee igual — el precio es lo que no puede faltar.
 *
 * Los que tienen variantes lo DICEN: sin la marca, el toque abre una pantalla
 * que no se esperaba, y esa sorpresa cuesta mas que el paso.
 */
function BotonDeProducto({
  producto,
  tieneVariantes,
  alTocar
}: {
  producto: Producto;
  tieneVariantes: boolean;
  alTocar: () => void;
}) {
  const [sinBajar, setSinBajar] = useState(false);
  const direccion = producto.foto === null || sinBajar ? null : urlDeFoto(producto.foto);

  return (
    <button className="producto" type="button" onClick={alTocar}>
      {direccion === null ? (
        <span className="producto-foto producto-foto-hueca" aria-hidden="true" />
      ) : (
        <img className="producto-foto" src={direccion} alt="" onError={() => setSinBajar(true)} />
      )}
      <span className="producto-nombre">{producto.nombre}</span>
      <span className="producto-pie">
        <Cifra>{formatearColones(producto.precio)}</Cifra>
        {tieneVariantes ? (
          <Estado forma="punto" tono="neutro" hueco>
            <span className="producto-elige">elegir</span>
          </Estado>
        ) : null}
      </span>
    </button>
  );
}
