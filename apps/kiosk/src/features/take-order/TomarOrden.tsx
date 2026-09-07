import { Panel } from '@agk/ui-glass';
import {
  categoriaSchema,
  comoLaComeElMotor,
  promocionDelMotorSchema,
  grupoDeVariantesSchema,
  productoSchema,
  uuidV7,
  varianteSchema
} from '@agk/core';
import type { CuentaAbierta, NuevaOrden } from '@agk/core';
import { escribir, useConsulta } from '../../shared/datos/index.js';
import { Mostrador } from './Mostrador.js';
import { clienteDeLaOrden, notaDeLaLinea, notaDeLaOrden, ponerCliente } from './carrito.js';
import type { Carrito, PagoDelCobro } from './carrito.js';
import type { ResultadoDelCobro } from '../../shared/ui/index.js';
import './tomarOrden.css';

/**
 * TOMAR ORDEN: la pantalla donde el negocio hace plata.
 *
 * Lee el catalogo de la REPLICA LOCAL, igual que Productos, asi que se vende
 * exactamente igual con internet y sin internet. Y escribe la orden en la misma
 * replica: la venta queda guardada en el disco de la PC ANTES de que la nube se
 * entere, que es la razon de ser de toda la arquitectura (README 6).
 *
 * Lo que esta pantalla NO decide —el consecutivo, el dia de negocio, el
 * empleado que firma, el ticket— lo pone el proceso principal. Ver
 * `ContextoDeOrden` en `electron/datos/escrituras.ts`.
 */

export interface TomarOrdenProps {
  /**
   * QUE HORA ES, con el reloj CORREGIDO (README 5.5).
   *
   * Llega desde afuera por la misma razón que el día de negocio del tablero: el
   * offset lo mide el proceso principal, y la pantalla no tiene cómo saberlo.
   * Con la hora cruda de una PC atrasada, una promo "de 2 a 5" arranca cuando
   * la PC dice que son las dos.
   */
  ahora: () => Date;
  /**
   * LA CUENTA A LA QUE SE LE ESTA SUMANDO UNA RONDA, si hay una.
   *
   * Viene del shell porque se elige en Órdenes: "agregale algo a lo de don
   * Beto". Con esto puesto, lo que se arme acá no se cobra — se escribe como
   * una orden NUEVA que apunta a esa cuenta (README 5.24), con su ticket para
   * la cocina y su lugar en el tablero, y la plata entra cuando se cobre la
   * cuenta entera.
   */
  cuenta?: CuentaAbierta;
  /** Salir del modo sin haber agregado nada. */
  alSoltarLaCuenta?: () => void;
}

export function TomarOrden({ ahora, cuenta, alSoltarLaCuenta }: TomarOrdenProps) {
  const categorias = useConsulta('categorias', categoriaSchema);
  const productos = useConsulta('productos', productoSchema);
  /*
   * Los grupos y las variantes se piden ENTERAS, una sola vez. Son unas pocas
   * decenas de filas para todo el negocio, y una suscripcion por producto en
   * la pantalla donde se toca un producto distinto cada pocos segundos cuesta
   * mucho mas que tenerlas todas en memoria.
   */
  const grupos = useConsulta('gruposDeVariantes', grupoDeVariantesSchema);
  const variantes = useConsulta('variantes', varianteSchema);
  /*
   * Las promos bajan ENTERAS y sin filtrar por vigencia: esa regla vive en
   * `estaVigente`, con la zona horaria del negocio adentro, y escribirla otra
   * vez en el SQL de la consulta serían dos definiciones de lo mismo.
   */
  const promociones = useConsulta('promociones', promocionDelMotorSchema);

  if (categorias.estado === 'cargando' || productos.estado === 'cargando') {
    return (
      <div className="tomar-orden">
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
      <div className="tomar-orden">
        <Panel>
          <p>{motivo}</p>
        </Panel>
      </div>
    );
  }

  return (
    <div className="tomar-orden">
      <Mostrador
        categorias={categorias.filas}
        productos={productos.filas}
        /*
         * Si las variantes todavia no cargaron, se vende SIN ellas en vez de
         * frenar la pantalla: un producto se agrega igual con su precio de
         * lista, y el catalogo es lo unico sin lo cual no se puede vender.
         */
        grupos={grupos.estado === 'listo' ? grupos.filas : []}
        variantes={variantes.estado === 'listo' ? variantes.filas : []}
        /* Si las promos no cargaron se vende SIN ellas, igual que con las
           variantes: cobrar precio de lista es un error que se ve y se
           corrige; frenar la venta por una promo es perderla. */
        promociones={
          promociones.estado === 'listo' ? promociones.filas.map(comoLaComeElMotor) : []
        }
        ahora={ahora}
        alCobrar={(carrito, ordenId, pagos) => mandarLaOrden(carrito, ordenId, pagos)}
        /* ABRIR LA CUENTA ES LA MISMA ORDEN SIN LOS PAGOS. Pasa por la misma
           función a propósito: si fueran dos, la cuenta podría quedarse sin
           una nota, sin un descuento o sin el tipo de orden el día que a una
           de las dos le agreguen algo. */
        alAbrirCuenta={(carrito, ordenId) => mandarLaOrden(carrito, ordenId, [], true)}
        /* Y SUMARLE UNA RONDA ES LA MISMA OTRA VEZ, con el id de la cuenta
           adentro. Tres salidas, una sola función que arma la orden: el día
           que el carrito gane un campo, lo ganan las tres. */
        {...(cuenta === undefined
          ? {}
          : {
              cuentaDestino: cuenta,
              alSumarALaCuenta: (carrito: Carrito, ordenId: string) =>
                mandarLaOrden(
                  /* EL NOMBRE DE LA MESA VIAJA CON LA RONDA. Quien toma la
                     segunda ronda ya sabe de quién es y no lo vuelve a
                     escribir, pero el ticket que sale a la cocina sí lo
                     necesita: "Marcela" es como se entrega. Solo si la ronda
                     no traía uno propio — lo que la pantalla dice, manda. */
                  cuenta.cliente !== null && clienteDeLaOrden(carrito) === undefined
                    ? ponerCliente(carrito, cuenta.cliente)
                    : carrito,
                  ordenId,
                  [],
                  true,
                  cuenta.id
                )
            })}
        {...(alSoltarLaCuenta === undefined ? {} : { alSoltarLaCuenta })}
      />
    </div>
  );
}

/**
 * Del carrito a la orden que se escribe. Cobrada o abierta, es esta.
 *
 * `ordenId` viene de afuera y NO se genera aca: es la clave de idempotencia
 * (README 5.17), y tiene que ser la misma si alguien vuelve a intentar el cobro
 * despues de un error. Generarlo en cada intento produciria dos ventas de una.
 *
 * `abierta` es la BANDERA que pide el servidor, y viaja explicita en vez de
 * deducirse de que `pagos` venga vacio. La diferencia no es de estilo: el
 * fallo que hay que impedir no es "alguien abre una cuenta", es "un bug manda
 * una venta sin pagos y nadie se entera hasta el arqueo". Con la bandera esas
 * dos cosas se distinguen en las tres capas que la revisan —este contrato, la
 * replica y el RPC—; sin ella serian la misma.
 */
async function mandarLaOrden(
  carrito: Carrito,
  ordenId: string,
  pagos: PagoDelCobro[],
  abierta = false,
  /* LA CUENTA A LA QUE SE SUMA, si esto es otra ronda. Una ronda nace abierta
     como la primera: la plata de toda la mesa entra de una vez, al final. */
  tabId?: string
): Promise<ResultadoDelCobro> {
  // El nombre se recorta acá y no al teclearlo: ver `ponerCliente`.
  const cliente = clienteDeLaOrden(carrito);
  // Y la nota de toda la orden, por lo mismo y en el mismo momento.
  const nota = notaDeLaOrden(carrito);
  const orden: NuevaOrden = {
    id: ordenId,
    orderType: carrito.tipo,
    ...(cliente === undefined ? {} : { customerName: cliente }),
    ...(nota === undefined ? {} : { notes: nota }),
    ...(abierta ? { abierta: true } : {}),
    ...(tabId === undefined ? {} : { tabId }),
    items: carrito.lineas.map((l) => {
      const nota = notaDeLaLinea(l);
      return {
        id: l.id,
        productId: l.productoId,
        nombre: l.nombre,
        qty: l.cantidad,
        unitPrice: l.precioUnitario,
        variantSelection: l.variantes,
        ...(nota === undefined ? {} : { notes: nota })
      };
    }),
    discounts: carrito.descuentos.map((d) => ({
      id: d.id,
      ...(d.lineaId === undefined ? {} : { orderItemId: d.lineaId }),
      kind: d.kind,
      value: d.value,
      reason: d.reason,
      amount: d.amount,
      ...(d.promotionId === undefined ? {} : { promotionId: d.promotionId })
    })),
    payments: pagos.map((p) => ({
      id: uuidV7(),
      method: p.method,
      amount: p.amount,
      ...(p.referenceNumber === undefined ? {} : { referenceNumber: p.referenceNumber })
    }))
  };

  const r = await escribir({ nombre: 'crearOrden', orden });
  if (!r.ok) return { ok: false, motivo: r.motivo };
  // El numero visible —`K1-042`— lo asigno el proceso principal adentro de la
  // transaccion. Es lo que se dice en voz alta cuando la orden esta lista.
  return r.numero === undefined ? { ok: true } : { ok: true, numero: r.numero };
}
