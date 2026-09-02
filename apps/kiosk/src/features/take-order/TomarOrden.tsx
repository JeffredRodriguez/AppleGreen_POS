import { Panel } from '@agk/ui-glass';
import { categoriaSchema, productoSchema, uuidV7 } from '@agk/core';
import type { NuevaOrden } from '@agk/core';
import { escribir, useConsulta } from '../../shared/datos/index.js';
import { Mostrador } from './Mostrador.js';
import type { Carrito, PagoDelCobro, ResultadoDelCobro } from './carrito.js';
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

export function TomarOrden() {
  const categorias = useConsulta('categorias', categoriaSchema);
  const productos = useConsulta('productos', productoSchema);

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
        alCobrar={(carrito, ordenId, pagos) => cobrar(carrito, ordenId, pagos)}
      />
    </div>
  );
}

/**
 * Del carrito a la orden que se escribe.
 *
 * `ordenId` viene de afuera y NO se genera aca: es la clave de idempotencia
 * (README 5.17), y tiene que ser la misma si alguien vuelve a intentar el cobro
 * despues de un error. Generarlo en cada intento produciria dos ventas de una.
 */
async function cobrar(
  carrito: Carrito,
  ordenId: string,
  pagos: PagoDelCobro[]
): Promise<ResultadoDelCobro> {
  const orden: NuevaOrden = {
    id: ordenId,
    orderType: carrito.tipo,
    ...(carrito.cliente === undefined || carrito.cliente === ''
      ? {}
      : { customerName: carrito.cliente }),
    items: carrito.lineas.map((l) => ({
      id: l.id,
      productId: l.productoId,
      nombre: l.nombre,
      qty: l.cantidad,
      unitPrice: l.precioUnitario,
      variantSelection: l.variantes,
      ...(l.notas === undefined || l.notas === '' ? {} : { notes: l.notas })
    })),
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
  return r.ok ? { ok: true } : { ok: false, motivo: r.motivo };
}
