import { useState } from 'react';
import { Boton, Cifra, Estado, Panel } from '@agk/ui-glass';
import { MOTIVOS_DE_ANULACION, formatearColones } from '@agk/core';
import type { CuentaAbierta, PagoDelCobro, RondaDeLaCuenta } from '@agk/core';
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
 * ────────────────────────────────────────────────────────────────────────────
 * UNA CUENTA SON VARIAS RONDAS, Y POR ESO SE VEN.
 *
 * "Don Beto pidió otra cerveza" no reescribe la orden de antes: esa ya salió a
 * la cocina, ya tiene su ticket y ya está en los reportes. Lo que se hace es
 * otra orden apuntando a la primera (README 5.24), como una comanda de
 * restaurante — la mesa acumula rondas.
 *
 * Así que cada cuenta muestra su detalle: qué se pidió, en cuántas veces y por
 * cuánto cada una. No es adorno, es lo único que hace usable la otra mitad —
 * QUITAR algo de una cuenta es anular la ronda equivocada, con su motivo, y
 * para eso hay que poder verla y distinguirla.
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
   * es un pago y no entra a la orden (README 5.15). Repartirlos entre las
   * rondas es de quien escribe, no de acá.
   */
  alCobrar: (cuenta: CuentaAbierta, pagos: PagoDelCobro[]) => Promise<ResultadoDelCobro>;
  /**
   * DA UNA RONDA POR PERDIDA. Es la única forma de sacar algo de una cuenta —
   * una orden escrita no se edita (README 5.1)— y es la salida de la cuenta
   * entera cuando su única ronda no se va a cobrar nunca.
   */
  alAnular: (ronda: RondaDeLaCuenta, motivo: string) => void;
  /**
   * SUMARLE OTRA RONDA. Abre el mostrador con esta cuenta puesta: lo que se
   * arme ahí va a ser una orden nueva, con su ticket para la cocina, apuntando
   * a esta.
   */
  alAgregar: (cuenta: CuentaAbierta) => void;
}

export function LasCuentas({ cuentas, alCobrar, alAnular, alAgregar }: LasCuentasProps) {
  /**
   * LA CUENTA QUE SE ESTA COBRANDO, o `null`.
   *
   * Una sola a la vez. Con el panel de cobro abierto en varias, la casilla del
   * efectivo y su vuelto aparecerían tres veces en la misma pantalla y no
   * habría forma de saber cuál se está por confirmar.
   */
  const [cobrando, setCobrando] = useState<string | null>(null);
  /** La RONDA a la que se le están pidiendo los motivos, o `null`. */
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

        {/* LA LISTA SE RECORRE POR DENTRO A PARTIR DE LA TERCERA CUENTA.

            Arriba del tablero, cada cuenta abierta es un bloque alto —nombre,
            monto, tres botones y el detalle de sus rondas— y con cinco el
            tablero de la cocina empieza fuera de la pantalla. Se ven dos y el
            resto se desplaza acá adentro: el total de "Sin cobrar" sigue
            arriba, entero, así que lo que se recorta es la lista, no el número
            que dice cuánta plata anda afuera.

            MIENTRAS ALGO ESTÁ ABIERTO, NO SE RECORTA. El panel de cobro y los
            motivos de anulación se despliegan DEBAJO de su fila: con el tope
            puesto, abrir el cobro de la tercera cuenta dejaría la casilla del
            efectivo a medias contra el borde. Se está haciendo una cosa a la
            vez y esa cosa se ve entera. */}
        <ul
          className="cuentas-lista"
          data-abierta={cobrando === null && anulando === null ? 'no' : 'si'}
        >
          {cuentas.map((cuenta) => (
            <li className="cuenta" key={cuenta.id}>
              <div className="cuenta-fila">
                <div className="cuenta-quien">
                  {/* EL NOMBRE PRIMERO Y EL NUMERO DESPUES, al revés que el
                      tablero. Una cuenta se busca por la persona —"lo de don
                      Beto"— porque el papel con el número se quedó en la
                      mesa. */}
                  <span className="cuenta-cliente">{cuenta.cliente ?? 'Sin nombre'}</span>
                  <span className="cuenta-numero">
                    Orden {cuenta.numero}
                    {cuenta.rondas.length > 1
                      ? ` · ${String(cuenta.rondas.length)} rondas`
                      : ''}
                  </span>
                </div>

                <Cifra tamano="total">{formatearColones(cuenta.falta)}</Cifra>

                {/* AGREGAR ES OTRA ORDEN, no editar esta. Lleva al mostrador
                    con la cuenta puesta; lo que se arme ahí sale a la cocina
                    con su propio ticket y se suma a este total. */}
                <Boton variante="normal" onClick={() => alAgregar(cuenta)}>
                  Agregar
                </Boton>

                <Boton
                  variante={cobrando === cuenta.id ? 'fantasma' : 'normal'}
                  onClick={() => {
                    setAnulando(null);
                    setCobrando(cobrando === cuenta.id ? null : cuenta.id);
                  }}
                >
                  {cobrando === cuenta.id ? 'Cancelar' : 'Cobrar'}
                </Boton>
              </div>

              {/* EL DETALLE: una línea por ronda, con lo suyo y su salida.

                  Se dibuja siempre, también con una sola ronda. Con una es un
                  renglón de más; con tres es la diferencia entre poder anular
                  la equivocada y tener que anular la cuenta entera. Y que la
                  forma no cambie según cuántas haya es lo que hace que el
                  botón de anular esté siempre en el mismo sitio. */}
              <ul className="cuenta-rondas">
                {cuenta.rondas.map((ronda) => (
                  <li className="cuenta-ronda" key={ronda.id}>
                    <span className="cuenta-ronda-numero">Orden {ronda.numero}</span>
                    <Cifra tamano="tenue">{formatearColones(ronda.falta)}</Cifra>

                    {/* LA UNICA FORMA DE SACAR ALGO DE UNA CUENTA.

                        Una orden escrita no se edita (README 5.1): ya salió a
                        la cocina, ya tiene ticket y ya está en los reportes.
                        La ronda equivocada se ANULA, con su motivo, que es el
                        rastro que el negocio necesita para saber cuánto se
                        pierde y por qué.

                        Y tiene que estar EN ESTA LISTA. Una cuenta de un turno
                        ya cerrado no se cobra nunca más: `settle_order` la
                        rechaza y `open_shift` no la vuelve a adoptar. Como
                        esta lista no filtra por día, la de ayer aparece acá y
                        en ningún otro lado —el tablero mira `business_day =
                        hoy`—, así que sin esto la fila se queda para siempre
                        sumando a "Sin cobrar" una plata que ya no existe. */}
                    <Boton
                      variante="peligro"
                      onClick={() => {
                        setCobrando(null);
                        setAnulando(anulando === ronda.id ? null : ronda.id);
                      }}
                    >
                      Anular
                    </Boton>

                    {/* Los mismos motivos y el mismo dibujo que el tablero: es
                        la misma anulación, y verla distinta según dónde se
                        tocó sería hacerla parecer otra cosa. */}
                    {anulando === ronda.id ? (
                      <div className="orden-anular">
                        <span>¿Por qué se anula?</span>
                        <div className="orden-anular-motivos">
                          {MOTIVOS_DE_ANULACION.map((motivo) => (
                            <Boton
                              key={motivo}
                              variante="fantasma"
                              onClick={() => {
                                setAnulando(null);
                                alAnular(ronda, motivo);
                              }}
                            >
                              {motivo}
                            </Boton>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>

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
