import { useState } from 'react';
import { Boton, Campo, Cifra, Estado, Panel } from '@agk/ui-glass';
import { estaEnElMenu, formatearColones, seMuestraLaCategoria, uuidV7 } from '@agk/core';
import type { Categoria, DiscountKind, DiscountReason, Producto } from '@agk/core';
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
import type { Carrito, PagoDelCobro, ResultadoDelCobro } from './carrito.js';
import { Cobro } from './Cobro.js';

/**
 * EL MOSTRADOR: el catalogo a la izquierda, la orden a la derecha.
 *
 * Es la pantalla donde se pasa el dia, asi que manda una sola cosa: **cuantos
 * toques cuesta una venta**. Un producto se agrega con un clic —sin abrir nada,
 * sin elegir cantidad— y la cantidad se ajusta despues si hace falta, que es lo
 * que pasa una de cada diez veces.
 *
 * Por eso el catalogo son botones grandes con la foto y el precio, y la orden
 * es una lista densa: lo que se toca todo el tiempo esta grande, lo que se lee
 * esta compacto.
 *
 * No sabe de IPC ni de la replica: recibe listas y devuelve una orden cobrada.
 * Es la misma costura que `ListaDeCatalogo`, y sirve para lo mismo — poder
 * mirarla en el banco sin levantar Electron.
 */

export interface MostradorProps {
  categorias: readonly Categoria[];
  productos: readonly Producto[];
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

/** Los motivos son cerrados: es lo que hace contable un descuento (README 7). */
const MOTIVOS: { valor: DiscountReason; texto: string }[] = [
  { valor: 'promo', texto: 'Promoción' },
  { valor: 'cortesia', texto: 'Cortesía' },
  { valor: '2x1', texto: '2x1' },
  { valor: 'ajuste', texto: 'Ajuste' }
];

export function Mostrador({ categorias, productos, alCobrar }: MostradorProps) {
  const [carrito, setCarrito] = useState<Carrito>(carritoVacio());
  const [categoriaActiva, setCategoriaActiva] = useState<string | null>(null);
  /**
   * El id de la orden se genera AL ENTRAR al cobro y no al confirmar: si el
   * primer intento falla y alguien vuelve a darle, tiene que ser el mismo id.
   * `null` significa que todavia se esta armando la orden.
   */
  const [cobrando, setCobrando] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');
  const [ultima, setUltima] = useState('');

  const visibles = categorias.filter(seMuestraLaCategoria);
  const activa = categoriaActiva ?? visibles[0]?.id ?? null;
  const delMenu = productos.filter(
    (p) => estaEnElMenu(p) && (activa === null || p.categoriaId === activa)
  );

  const cuenta = totales(carrito);

  if (cobrando !== null) {
    return (
      <Cobro
        total={cuenta.total}
        alVolver={() => setCobrando(null)}
        alConfirmar={async (pagos) => {
          const r = await alCobrar(carrito, cobrando, pagos);
          if (r.ok) {
            setCarrito(carritoVacio());
            setCobrando(null);
            setUltima(r.numero ?? 'la orden');
            setAviso('');
          }
          return r;
        }}
      />
    );
  }

  return (
    <div className="mostrador">
      <section className="mostrador-catalogo">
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

        {delMenu.length === 0 ? (
          <Panel>
            <p>
              {visibles.length === 0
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
                alTocar={() =>
                  setCarrito((c) =>
                    agregar(c, {
                      productoId: p.id,
                      nombre: p.nombre,
                      precioUnitario: p.precio
                    })
                  )
                }
              />
            ))}
          </div>
        )}
      </section>

      <section className="mostrador-orden">
        <Panel nivel="elevada">
          <div className="orden">
            <header className="orden-encabezado">
              <h2>Orden en curso</h2>
              {ultima === '' ? null : <span className="orden-ultima">Se cobró {ultima}</span>}
            </header>

            {aviso === '' ? null : (
              <Estado forma="barra" tono="error">
                <span>{aviso}</span>
              </Estado>
            )}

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
                      {MOTIVOS.find((m) => m.valor === d.reason)?.texto ?? d.reason}
                      {d.kind === 'percent' ? ` ${String(d.value)}%` : ''}
                      {d.lineaId === undefined ? '' : ' (una línea)'}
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

            <FormularioDeDescuento
              carrito={carrito}
              alAplicar={(nuevo) => {
                const r = aplicarDescuento(carrito, nuevo);
                if (r.ok) {
                  setCarrito(r.carrito);
                  setAviso('');
                } else {
                  setAviso(r.motivo);
                }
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

/**
 * UN PRODUCTO, como boton.
 *
 * La foto va de fondo y el nombre encima: en el mostrador se reconoce por la
 * imagen, y el nombre esta para desempatar. Un producto sin foto muestra su
 * hueco y se lee igual — el precio es lo que no puede faltar.
 */
function BotonDeProducto({ producto, alTocar }: { producto: Producto; alTocar: () => void }) {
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
      <Cifra>{formatearColones(producto.precio)}</Cifra>
    </button>
  );
}

/**
 * EL DESCUENTO A MANO.
 *
 * Tres campos y ninguno opcional: cuanto, de que tipo y POR QUE. El motivo es
 * cerrado —no es texto libre— porque es lo que hace contable un descuento
 * (README 7): con texto libre, "promo" y "promoción" son dos cosas distintas
 * en el reporte de fin de mes.
 */
function FormularioDeDescuento({
  carrito,
  alAplicar
}: {
  carrito: Carrito;
  alAplicar: (nuevo: {
    lineaId?: string;
    kind: DiscountKind;
    value: number;
    reason: DiscountReason;
  }) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [kind, setKind] = useState<DiscountKind>('amount');
  const [valor, setValor] = useState('');
  const [reason, setReason] = useState<DiscountReason>('promo');
  const [sobre, setSobre] = useState('');

  if (!abierto) {
    return (
      <Boton
        variante="fantasma"
        ancho="completo"
        disabled={carrito.lineas.length === 0}
        onClick={() => setAbierto(true)}
      >
        Aplicar un descuento
      </Boton>
    );
  }

  const numero = Number(valor.replace(/[^\d]/g, ''));

  return (
    <div className="descuento">
      <div className="descuento-tipo">
        <Boton
          variante={kind === 'amount' ? 'normal' : 'fantasma'}
          onClick={() => setKind('amount')}
        >
          Monto
        </Boton>
        <Boton
          variante={kind === 'percent' ? 'normal' : 'fantasma'}
          onClick={() => setKind('percent')}
        >
          Porcentaje
        </Boton>
      </div>

      <Campo
        etiqueta={kind === 'amount' ? 'Colones' : 'Porcentaje'}
        value={valor}
        inputMode="numeric"
        autoFocus
        onChange={(evento) => setValor(evento.target.value)}
      />

      <label className="descuento-select">
        <span>Motivo</span>
        <select value={reason} onChange={(e) => setReason(e.target.value as DiscountReason)}>
          {MOTIVOS.map((m) => (
            <option key={m.valor} value={m.valor}>
              {m.texto}
            </option>
          ))}
        </select>
      </label>

      <label className="descuento-select">
        <span>Sobre</span>
        <select value={sobre} onChange={(e) => setSobre(e.target.value)}>
          <option value="">Toda la orden</option>
          {carrito.lineas.map((l) => (
            <option key={l.id} value={l.id}>
              {l.nombre}
            </option>
          ))}
        </select>
      </label>

      <div className="descuento-acciones">
        <Boton variante="fantasma" onClick={() => setAbierto(false)}>
          Cancelar
        </Boton>
        <Boton
          variante="normal"
          disabled={!(numero > 0)}
          onClick={() => {
            alAplicar({
              ...(sobre === '' ? {} : { lineaId: sobre }),
              kind,
              value: numero,
              reason
            });
            setAbierto(false);
            setValor('');
          }}
        >
          Aplicar
        </Boton>
      </div>
    </div>
  );
}
