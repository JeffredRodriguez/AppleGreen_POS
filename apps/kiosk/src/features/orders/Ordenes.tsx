import { useEffect, useState } from 'react';
import { Panel } from '@agk/ui-glass';
import {
  agruparLasCuentas,
  empleadoSchema,
  ordenDelTableroSchema,
  repartirEntreLasOrdenes,
  rondaDeLaCuentaSchema,
  uuidV7
} from '@agk/core';
import type {
  CuentaAbierta,
  OrdenDelTablero,
  OrderStatus,
  PagoDelCobro,
  RondaDeLaCuenta
} from '@agk/core';
import { escribir, reimprimir, useConsulta } from '../../shared/datos/index.js';
import { HistorialDeLaOrden } from './HistorialDeLaOrden.js';
import { LasCuentas } from './LasCuentas.js';
import { QuienLoHizo } from './QuienLoHizo.js';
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
  /**
   * SUMARLE OTRA RONDA A UNA CUENTA: lleva al mostrador con ella puesta.
   *
   * Lo maneja el shell y no esta pantalla porque cruza dos vistas: acá se
   * elige, allá se arma. Ausente = este Órdenes no ofrece agregar (el banco,
   * que dibuja la pantalla sin shell).
   */
  alAgregarACuenta?: (cuenta: CuentaAbierta) => void;
}

export function Ordenes({ dia, alAgregarACuenta }: OrdenesProps) {
  const ordenes = useConsulta('ordenesDelDia', ordenDelTableroSchema, [dia]);
  /*
   * LAS CUENTAS NO LLEVAN EL DIA. Una orden de ayer ya no se prepara, pero una
   * cuenta de ayer si se cobra: el cliente vuelve. Ver `cuentasAbiertas` en
   * `electron/datos/consultas.ts`.
   */
  const rondas = useConsulta('cuentasAbiertas', rondaDeLaCuentaSchema);
  /*
   * A QUIÉN SE LE PUEDE ATRIBUIR UN CAMBIO. Baja con el resto de la réplica
   * (`empleados` es un stream de prioridad 1), así que la pregunta de "quién la
   * movió" se puede contestar sin internet — que es cuando más se mueve el
   * tablero.
   */
  const empleados = useConsulta('empleados', empleadoSchema);
  const [aviso, setAviso] = useState('');
  /**
   * ANULAR UNA RONDA TAMBIÉN PREGUNTA QUIÉN.
   *
   * Es el mismo `cambiarEstado` que el del tablero, así que pide el mismo
   * autor. La pregunta se hace acá y no adentro de `LasCuentas` porque ese
   * componente ya tiene su trabajo —cobrar una cuenta entera— y el diálogo es
   * el mismo que usa el tablero: dos copias del mismo diálogo es cómo uno de
   * los dos se queda sin arreglar.
   */
  const [anulandoRonda, setAnulandoRonda] = useState<{ ronda: RondaDeLaCuenta; motivo: string } | null>(
    null
  );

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

  const cambiarEstado = (
    id: string,
    estado: OrderStatus,
    porQuien: string,
    motivo?: string
  ): void =>
    hacer({
      nombre: 'cambiarEstado',
      id,
      estado,
      porQuien,
      ...(motivo === undefined ? {} : { motivo })
    });

  const cobrarLaCuenta = async (cuenta: CuentaAbierta, pagos: PagoDelCobro[]) => {
    setAviso('');
    /*
     * QUIEN PAGA PAGA UNA VEZ; LA BASE COBRA ORDEN POR ORDEN.
     *
     * Una cuenta son varias rondas y cada una es una orden con su total.
     * `settle_order` cobra UNA, exacta, así que lo que el mostrador repartió
     * entre métodos hay que volver a repartirlo entre las rondas —partiendo un
     * pago cuando cae en el medio—. Eso lo hace `repartirEntreLasOrdenes`, que
     * es aritmética de dinero y por eso vive en `@agk/core` con sus pruebas.
     *
     * EL ID DE CADA PAGO LO PONE EL CLIENTE, y es la clave de idempotencia del
     * cobro (README 5.17): `settle_order` inserta con `on conflict do nothing`,
     * asi que reenviar el mismo cobro —se corto la red y el motor reintenta—
     * no cobra dos veces.
     */
    const repartido = repartirEntreLasOrdenes(
      cuenta.rondas.map((r) => ({ id: r.id, falta: r.falta })),
      pagos
    );

    const r = await escribir({
      nombre: 'cobrarCuenta',
      rondas: repartido.map((ronda) => ({
        id: ronda.id,
        pagos: ronda.pagos.map((p) => ({
          id: uuidV7(),
          method: p.method,
          amount: p.amount,
          ...(p.referenceNumber === undefined ? {} : { referenceNumber: p.referenceNumber })
        }))
      }))
    });
    if (!r.ok) return { ok: false as const, motivo: r.motivo };
    return { ok: true as const };
  };

  const gente = empleados.estado === 'listo' ? empleados.filas : [];

  return (
    <>
      {rondas.estado === 'listo' ? (
        <LasCuentas
          cuentas={agruparLasCuentas(rondas.filas)}
          alCobrar={cobrarLaCuenta}
          /* SE ANULA LA RONDA, no la cuenta. Es la única forma de sacar algo de
             una cuenta —una orden escrita no se edita (README 5.1)— y con una
             sola ronda es, además, la salida de la cuenta entera. */
          alAnular={(ronda: RondaDeLaCuenta, motivo: string) =>
            setAnulandoRonda({ ronda, motivo })
          }
          alAgregar={(cuenta) => alAgregarACuenta?.(cuenta)}
        />
      ) : null}

      <TableroDeOrdenes
        ordenes={ordenes.filas}
        empleados={gente}
        ahora={ahora}
        aviso={aviso}
        alCambiar={(orden: OrdenDelTablero, estado, porQuien, motivo) =>
          cambiarEstado(orden.id, estado, porQuien, motivo)
        }
        detalle={(orden) => <TicketDeLaOrden ordenId={orden.id} />}
        historial={(orden) => <HistorialDeLaOrden ordenId={orden.id} empleados={gente} />}
        alReimprimir={(orden) => {
          setAviso('');
          void reimprimir(orden.id).then((r) => {
            if (!r.ok) setAviso(r.motivo);
          });
        }}
      />

      {anulandoRonda === null ? null : (
        <QuienLoHizo
          titulo={`Anular la orden ${anulandoRonda.ronda.numero} · ${anulandoRonda.motivo}`}
          empleados={gente}
          alCerrar={() => setAnulandoRonda(null)}
          alElegir={(porQuien) => {
            const { ronda, motivo } = anulandoRonda;
            setAnulandoRonda(null);
            cambiarEstado(ronda.id, 'cancelled', porQuien, motivo);
          }}
        />
      )}
    </>
  );
}
