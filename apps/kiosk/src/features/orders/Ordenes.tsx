import { useEffect, useState } from 'react';
import { Panel } from '@agk/ui-glass';
import { cuentaAbiertaSchema, ordenDelTableroSchema, uuidV7 } from '@agk/core';
import type { CuentaAbierta, OrdenDelTablero, OrderStatus } from '@agk/core';
import { escribir, reimprimir, useConsulta } from '../../shared/datos/index.js';
import { LasCuentas } from './LasCuentas.js';
import { TableroDeOrdenes } from './TableroDeOrdenes.js';
import { TicketDeLaOrden } from './TicketDeLaOrden.js';
// La hoja de la rebanada la trae la rebanada. Ver el comentario de main.tsx.
import './ordenes.css';

/**
 * ÓRDENES: el tablero del día, enchufado.
 *
 * Lee de la réplica local, así que se ve igual sin internet — y los cambios de
 * estado se escriben ahí primero, como todo lo demás (README 6).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL DÍA DE NEGOCIO SE PREGUNTA UNA VEZ Y NO SE RECALCULA SOLO.
 *
 * La consulta lleva `business_day` como parámetro, y el día sale del reloj
 * CORREGIDO con el corte de las 5 am (README 5.5). Se calcula al montar la
 * pantalla: a las 5 de la mañana el tablero cambia de día, y quien esté
 * mirándolo en ese momento ve el suyo hasta que vuelva a entrar. Es lo
 * correcto: la venta de las 4:59 sigue siendo de ayer, y la lista no puede
 * vaciarse sola en la cara de alguien que está atendiendo.
 * ────────────────────────────────────────────────────────────────────────────
 */

/** Cada cuánto se vuelve a pintar para que las esperas avancen. */
const LATIDO_MS = 30_000;

export interface OrdenesProps {
  /** El día de negocio a mirar. Lo calcula quien monta la pantalla. */
  dia: string;
}

export function Ordenes({ dia }: OrdenesProps) {
  const ordenes = useConsulta('ordenesDelDia', ordenDelTableroSchema, [dia]);
  /*
   * LAS CUENTAS NO LLEVAN EL DIA. Una orden de ayer ya no se prepara, pero una
   * cuenta de ayer si se cobra: el cliente vuelve. Ver `cuentasAbiertas` en
   * `electron/datos/consultas.ts`.
   */
  const cuentas = useConsulta('cuentasAbiertas', cuentaAbiertaSchema);
  const [aviso, setAviso] = useState('');

  /*
   * El reloj entra como estado y no se lee en cada render: sin esto, "hace 12
   * min" se queda congelado hasta que otra cosa haga repintar la pantalla — y
   * en un tablero que se mira de lejos, un tiempo viejo es peor que ninguno.
   */
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const latido = setInterval(() => setAhora(Date.now()), LATIDO_MS);
    return () => clearInterval(latido);
  }, []);

  if (ordenes.estado === 'cargando') {
    return (
      <div className="ordenes">
        <h1>Órdenes</h1>
        <Panel>
          <p>Abriendo las órdenes del día…</p>
        </Panel>
      </div>
    );
  }

  if (ordenes.estado === 'sin-datos') {
    return (
      <div className="ordenes">
        <h1>Órdenes</h1>
        <Panel>
          <p>{ordenes.motivo}</p>
        </Panel>
      </div>
    );
  }

  const hacer = (operacion: unknown): void => {
    setAviso('');
    void escribir(operacion).then((r) => {
      if (!r.ok) setAviso(r.motivo);
    });
  };

  const cobrarLaCuenta = async (
    cuenta: CuentaAbierta,
    pagos: { method: string; amount: number; referenceNumber?: string }[]
  ) => {
    setAviso('');
    /*
     * EL ID DE CADA PAGO LO PONE EL CLIENTE, y es la clave de idempotencia del
     * cobro (README 5.17): `settle_order` inserta con `on conflict do nothing`,
     * asi que reenviar el mismo cobro —se corto la red y el motor reintenta—
     * no cobra dos veces.
     */
    const r = await escribir({
      nombre: 'cobrarCuenta',
      id: cuenta.id,
      pagos: pagos.map((p) => ({
        id: uuidV7(),
        method: p.method,
        amount: p.amount,
        ...(p.referenceNumber === undefined ? {} : { referenceNumber: p.referenceNumber })
      }))
    });
    if (!r.ok) return { ok: false as const, motivo: r.motivo };
    return { ok: true as const };
  };

  return (
    <>
      {cuentas.estado === 'listo' ? (
        <LasCuentas
          cuentas={cuentas.filas}
          alCobrar={cobrarLaCuenta}
          alAnular={(cuenta, motivo) =>
            hacer({ nombre: 'cambiarEstado', id: cuenta.id, estado: 'cancelled', motivo })
          }
        />
      ) : null}

      <TableroDeOrdenes
      ordenes={ordenes.filas}
      ahora={ahora}
      aviso={aviso}
      alAvanzar={(orden: OrdenDelTablero, estado: OrderStatus) =>
        hacer({ nombre: 'cambiarEstado', id: orden.id, estado })
      }
      alAnular={(orden, motivo) =>
        hacer({ nombre: 'cambiarEstado', id: orden.id, estado: 'cancelled', motivo })
      }
      detalle={(orden) => <TicketDeLaOrden ordenId={orden.id} />}
      alReimprimir={(orden) => {
        setAviso('');
        void reimprimir(orden.id).then((r) => {
          if (!r.ok) setAviso(r.motivo);
        });
      }}
      />
    </>
  );
}
