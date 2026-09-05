import { useState } from 'react';
import { Boton, Cifra, Estado, Panel } from '@agk/ui-glass';
import { MOTIVOS_DE_ANULACION, formatearColones } from '@agk/core';
import type { CuentaAbierta } from '@agk/core';
import { PagoDeLaOrden } from '../../shared/ui/index.js';
import type { ResultadoDelCobro } from '../../shared/ui/index.js';

/**
 * LAS CUENTAS ABIERTAS: lo que el negocio todavía no cobró.
 *
 * Un cliente se sienta, pide, come, y paga al irse. Entre que pide y que paga
 * hay una orden REAL —con su número, su ticket y su lugar en el tablero de la
 * cocina— que todavía no tiene la plata. Esta es la lista de esas.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * VA ARRIBA DEL TABLERO, Y SOLO CUANDO HAY ALGUNA.
 *
 * Es plata que hay que ir a buscar, así que mientras exista tiene que estar
 * donde ya se está mirando. Y cuando no hay ninguna no se dibuja nada: un
 * panel permanente que dice "no hay cuentas abiertas" es un renglón que deja
 * de mirarse, y este es de los que hay que mirar.
 *
 * NO LLEVA FILTRO DE DÍA, al revés que el tablero. Una orden de ayer ya no se
 * prepara; una cuenta de ayer SÍ se cobra —el cliente vuelve— y esconderla al
 * cambiar el día de negocio sería perder la plata de vista justo cuando hay
 * que ir a buscarla.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Solo dibuja: recibe la lista y devuelve intenciones. Es la misma costura que
 * `TableroDeOrdenes`, y sirve para lo mismo — mirarla en el banco sin levantar
 * Electron.
 */

export interface LasCuentasProps {
  cuentas: readonly CuentaAbierta[];
  /**
   * Cobra la cuenta entera. Los pagos vienen ya repartidos por
   * `repartirElCobro`, así que lo que llega acá es lo APLICADO — el vuelto no
   * es un pago y no entra a la orden (README 5.15).
   */
  alCobrar: (
    cuenta: CuentaAbierta,
    pagos: { method: string; amount: number; referenceNumber?: string }[]
  ) => Promise<ResultadoDelCobro>;
  /**
   * DA LA CUENTA POR PERDIDA. Es la única salida que tiene una cuenta que no
   * se va a cobrar, y por qué tiene que estar acá se explica abajo, en el
   * botón.
   */
  alAnular: (cuenta: CuentaAbierta, motivo: string) => void;
}

export function LasCuentas({ cuentas, alCobrar, alAnular }: LasCuentasProps) {
  /**
   * LA CUENTA QUE SE ESTA COBRANDO, o `null`.
   *
   * Una sola a la vez. Con el panel de cobro abierto en varias, la casilla del
   * efectivo y su vuelto aparecerían tres veces en la misma pantalla y no
   * habría forma de saber cuál se está por confirmar.
   */
  const [cobrando, setCobrando] = useState<string | null>(null);
  /** La cuenta a la que se le están pidiendo los motivos, o `null`. */
  const [anulando, setAnulando] = useState<string | null>(null);

  if (cuentas.length === 0) return null;

  const debido = cuentas.reduce((suma, c) => suma + c.falta, 0);

  return (
    <Panel>
      <div className="cuentas">
        <div className="cuentas-encabezado">
          <h2>Cuentas abiertas</h2>
          {/* EL TOTAL ARRIBA: es el número que contesta "¿cuánta plata anda
              afuera?", y es el que hay que poder leer sin sumar de cabeza. */}
          <div className="cuentas-total">
            <span>Sin cobrar</span>
            <Cifra tamano="total">{formatearColones(debido)}</Cifra>
          </div>
        </div>

        {/* LAS CUENTAS SE CIERRAN ANTES QUE LA CAJA, y se dice acá porque es
            donde se puede hacer algo al respecto. Un turno cerrado ya no
            acepta el cobro —su arqueo es un número que el dueño ya leyó
            (README 5.6)— y enterarse en el momento de cobrar es tarde. */}
        <Estado forma="barra" tono="aviso">
          <span>Cobrá las cuentas antes de cerrar la caja: después ya no se puede.</span>
        </Estado>

        <ul className="cuentas-lista">
          {cuentas.map((cuenta) => (
            <li className="cuenta" key={cuenta.id}>
              <div className="cuenta-fila">
                <div className="cuenta-quien">
                  {/* EL NOMBRE PRIMERO Y EL NUMERO DESPUES, al revés que el
                      tablero. Una cuenta se busca por la persona —"lo de don
                      Beto"— porque el papel con el número se quedó en la
                      mesa. */}
                  <span className="cuenta-cliente">{cuenta.cliente ?? 'Sin nombre'}</span>
                  <span className="cuenta-numero">{cuenta.numero}</span>
                </div>

                <Cifra tamano="total">{formatearColones(cuenta.falta)}</Cifra>

                <Boton
                  variante={cobrando === cuenta.id ? 'fantasma' : 'normal'}
                  onClick={() => {
                    setAnulando(null);
                    setCobrando(cobrando === cuenta.id ? null : cuenta.id);
                  }}
                >
                  {cobrando === cuenta.id ? 'Cancelar' : 'Cobrar'}
                </Boton>

                {/* LA UNICA SALIDA DE UNA CUENTA QUE NO SE VA A COBRAR, y
                    tiene que estar EN ESTA LISTA.

                    Una cuenta de un turno ya cerrado no se cobra nunca más:
                    `settle_order` la rechaza y `open_shift` no la vuelve a
                    adoptar —solo adopta las que no tienen turno—. Y como esta
                    lista no filtra por día, la de ayer aparece acá y en ningún
                    otro lado: el tablero mira `business_day = hoy`, así que su
                    botón de anular no la alcanza.

                    Sin esto, esa fila se queda para siempre, sumando a "Sin
                    cobrar" una plata que ya no existe. */}
                <Boton
                  variante="peligro"
                  onClick={() => {
                    setCobrando(null);
                    setAnulando(anulando === cuenta.id ? null : cuenta.id);
                  }}
                >
                  Anular
                </Boton>
              </div>

              {/* Los mismos motivos y el mismo dibujo que el tablero: es la
                  misma anulación, y verla distinta según dónde se tocó sería
                  hacerla parecer otra cosa. */}
              {anulando === cuenta.id ? (
                <div className="orden-anular">
                  <span>¿Por qué se anula?</span>
                  <div className="orden-anular-motivos">
                    {MOTIVOS_DE_ANULACION.map((motivo) => (
                      <Boton
                        key={motivo}
                        variante="fantasma"
                        onClick={() => {
                          setAnulando(null);
                          alAnular(cuenta, motivo);
                        }}
                      >
                        {motivo}
                      </Boton>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* EL MISMO PANEL DE COBRO DEL MOSTRADOR, no uno parecido. Los
                  métodos, la casilla del efectivo con su vuelto y el reparto
                  mixto se comportan igual acá que al cobrar una orden nueva —
                  que es la razón por la que subió a `shared/ui`. Dos paneles
                  parecidos serían dos sitios donde arreglar el mismo error. */}
              {cobrando === cuenta.id ? (
                <div className="cuenta-cobro">
                  <PagoDeLaOrden
                    total={cuenta.falta}
                    habilitado
                    alCobrar={async (pagos) => {
                      const r = await alCobrar(cuenta, pagos);
                      // Se cierra sola al cobrar: la cuenta desaparece de la
                      // lista en cuanto la réplica avisa, y dejar el panel
                      // abierto sobre una fila que ya no está parpadea.
                      if (r.ok) setCobrando(null);
                      return r;
                    }}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}
