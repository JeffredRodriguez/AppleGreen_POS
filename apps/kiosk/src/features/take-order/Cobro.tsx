import { useState } from 'react';
import { Boton, Campo, Cifra, Estado, Panel } from '@agk/ui-glass';
import { formatearColones, sugerenciasDeEfectivo, vuelto } from '@agk/core';
import type { Colones } from '@agk/core';
import { armarElCobro } from './carrito.js';
import type { PagoConVuelto, PagoDelCobro, ResultadoDelCobro } from './carrito.js';

/**
 * COBRAR.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL EFECTIVO SE COMPORTA DISTINTO DE TODO LO DEMAS, Y ESA ES TODA LA PANTALLA.
 *
 * Con un billete, el numero que entra NO es el numero que se cobra: quien paga
 * entrega ₡5 000 por una cuenta de ₡4 950 y se lleva ₡50 de vuelta. Antes esta
 * pantalla anotaba el billete entero como pago, la resta daba −50, y decia "se
 * paso" con el boton de cobrar apagado — una venta de todos los dias que el
 * sistema no dejaba hacer.
 *
 * Ahora el campo pregunta CON CUANTO PAGA. La orden recibe lo que le tocaba
 * (`loQueSeAplica`) y el resto se muestra como VUELTO, que es el numero que la
 * persona necesita para abrir el cajon. `order_payments.amount` guarda lo
 * aplicado, que es lo que de verdad queda en la caja y lo que suma el arqueo.
 *
 * SINPE Y TARJETA NO TIENEN CAMPO DE MONTO, y no es simplificar de mas: el
 * SINPE lo hace el cliente desde su telefono y la tarjeta la pasa el empleado
 * en el datafono, los dos por el monto exacto. No existe el "pago de mas" ahi,
 * asi que teclearlo solo agrega una forma de equivocarse.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ────────────────────────────────────────────────────────────────────────────
 * NO HAY QUE "ANOTAR" EL PAGO: EL PAGO ES LO QUE SE VE.
 *
 * Habia un boton de mas —"Recibir ₡2 000"— entre escribir el billete y
 * confirmar el cobro, y no decidia nada: con el monto escrito ya no queda
 * ninguna pregunta que hacer. Dos botones seguidos que significan lo mismo se
 * sienten como un tramite, y en el mostrador es el gesto que mas se repite en
 * todo el dia.
 *
 * Ahora **lo que esta escrito ya cuenta**. `enCurso` es el pago que se esta
 * armando en este momento —el billete tecleado, o el monto exacto si la
 * pestaña es SINPE o tarjeta— y entra en la resta igual que los ya anotados.
 * Escribir ₡2 000 sobre una cuenta de ₡1 700 deja el faltante en cero y
 * enciende "Confirmar el cobro"; tocar SINPE lo enciende sin escribir nada,
 * porque el monto de un SINPE no lo elige esta pantalla.
 *
 * Lo unico que queda anotado aparte es el EFECTIVO PARCIAL —"mil en efectivo y
 * el resto por SINPE"—, y se anota solo al cambiar de pestaña, que es
 * exactamente el gesto con el que se arma un pago dividido.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * `Σ pagos == total` es una igualdad EXACTA (README 5.15) y este es el unico
 * momento en que se puede corregir: la orden ya escrita no se arregla despues,
 * y el arqueo de la noche mostraria una diferencia que nadie puede explicar.
 * Por eso el boton de confirmar se enciende en cero exacto y no "cuando esta
 * cerca".
 */

export type Metodo = PagoDelCobro['method'];

/**
 * LAS TRES FORMAS DE PAGO, EN UNA SOLA LISTA.
 *
 * Se exporta porque la barra de la orden dibuja los mismos tres botones como
 * atajo (`Mostrador.tsx`). Dos listas paralelas serían dos ordenes distintos y
 * dos sitios donde agregar la cuarta forma de pago el día que exista — y la de
 * la barra es la que se toca todo el día, así que sería la que se olvida.
 *
 * El orden es el del mostrador, no el del enum: efectivo primero porque es la
 * mayoría de las ventas, y SINPE al final porque es el único que obliga a
 * esperar al teléfono del cliente.
 */
export const METODOS: { valor: Metodo; texto: string }[] = [
  { valor: 'cash', texto: 'Efectivo' },
  { valor: 'card', texto: 'Tarjeta' },
  { valor: 'sinpe', texto: 'SINPE' }
];

const comoSeLlama = (m: Metodo): string => METODOS.find((x) => x.valor === m)?.texto ?? m;

export interface CobroProps {
  total: Colones;
  /** El nombre con el que se llamara la orden, si lo dieron. */
  cliente?: string;
  alVolver: () => void;
  /**
   * Con qué pestaña abre.
   *
   * La barra de la orden tiene los tres métodos como atajo, así que quien toca
   * "SINPE" allá ya dijo cómo se paga: llegar acá en "Efectivo" le haría decirlo
   * dos veces. Sigue siendo cambiable — el atajo elige el caso normal, no lo
   * encierra—, y sin la prop abre en efectivo como siempre.
   */
  metodoInicial?: Metodo;
  /** El vuelto viaja para que el acuse del mostrador lo pueda repetir. */
  alConfirmar: (pagos: PagoDelCobro[], vueltoTotal: Colones) => Promise<ResultadoDelCobro>;
}

export function Cobro({ total, cliente, metodoInicial, alVolver, alConfirmar }: CobroProps) {
  const [anotados, setAnotados] = useState<PagoConVuelto[]>([]);
  const [metodo, setMetodo] = useState<Metodo>(metodoInicial ?? 'cash');
  const [conCuanto, setConCuanto] = useState('');
  const [referencia, setReferencia] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const escrito = Number(conCuanto.replace(/[^\d]/g, ''));
  /*
   * TODA LA ARITMETICA DEL COBRO VIVE EN `armarElCobro` (carrito.ts), no aca.
   * Es la regla de siempre: un error en esta cuenta no se ve como un error, se
   * ve como un cobro equivocado, asi que se prueba sin React de por medio.
   */
  const { faltaAntes, enCurso, pagos, falta, vueltoTotal, parcial } = armarElCobro(
    total,
    anotados,
    metodo,
    Number.isFinite(escrito) ? escrito : 0,
    referencia
  );
  const conCuantoPaga = Number.isFinite(escrito) ? escrito : 0;

  const cambiarMetodo = (nuevo: Metodo): void => {
    // Tocar la pestaña que ya está puesta no es cambiar de método: sin esto,
    // volver a tocar "Efectivo" anotaba el parcial y borraba lo escrito.
    if (nuevo === metodo) return;
    /*
     * Cambiar de pestaña con un efectivo PARCIAL escrito lo deja anotado: es
     * el gesto con el que se arma "mil en efectivo y el resto por SINPE".
     *
     * Uno que ya cubria todo se descarta, y esa asimetria es la que arregla el
     * peor error que tenia esta pantalla: escribir ₡5 000, ver que en realidad
     * pagan por SINPE, y que los ₡5 000 siguieran ahi bloqueando el cobro.
     * Cambiar de pestaña ahi significa "no, se paga asi", no "cobrale las dos".
     */
    if (parcial && enCurso !== null) setAnotados((antes) => [...antes, enCurso]);
    setConCuanto('');
    setReferencia('');
    setError('');
    setMetodo(nuevo);
  };

  return (
    <div className="cobro">
      <div className="cobro-encabezado">
        <div className="cobro-quien">
          <h1>Cobrar</h1>
          {cliente === undefined || cliente === '' ? null : (
            <span className="cobro-cliente">{cliente}</span>
          )}
        </div>
        <Cifra tamano="total">{formatearColones(total)}</Cifra>
      </div>

      {error === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{error}</span>
        </Estado>
      )}

      {/* LO QUE FALTA, ARRIBA DE TODO. Es el numero que decide si el cobro
          cuadra, asi que no puede estar al final de una lista que crece. */}
      <div className="cobro-falta" data-cuadra={falta === 0 ? 'si' : 'no'}>
        <span>{falta > 0 ? 'Falta' : 'Cuadra'}</span>
        <Cifra tamano="total">{formatearColones(Math.max(0, falta))}</Cifra>
      </div>

      <Panel>
        <div className="cobro-cuerpo">
          {/* Con total cero no hay nada que elegir: no se cobra por ningún
              método, se registra. */}
          <div
            className="cobro-metodos"
            role="tablist"
            aria-label="Forma de pago"
            hidden={total === 0}
          >
            {METODOS.map((m) => (
              <Boton
                key={m.valor}
                variante={m.valor === metodo ? 'normal' : 'fantasma'}
                onClick={() => cambiarMetodo(m.valor)}
              >
                {m.texto}
              </Boton>
            ))}
          </div>

          {total === 0 ? (
            /*
             * UNA CORTESIA DEL 100% SE COBRA IGUAL, con un pago de cero.
             *
             * `Σ pagos == total` sigue siendo exacto —0 == 0— y la orden queda
             * escrita como cualquier otra: con su numero, su ticket y su linea
             * en los reportes. Sin el pago de cero el schema la rechaza
             * ("una orden se cobra al crearse") y la cortesia no se puede dar.
             */
            <p className="cobro-listo">
              Esta orden es una cortesía: no hay nada que cobrar. Queda registrada igual.
            </p>
          ) : faltaAntes === 0 ? (
            <p className="cobro-listo">La orden está pagada. Confirmá el cobro.</p>
          ) : metodo === 'cash' ? (
            <div className="cobro-efectivo">
              <Campo
                etiqueta="¿Con cuánto paga?"
                value={conCuanto}
                inputMode="numeric"
                autoFocus
                /* NO el monto justo: un número gris adentro del campo se lee
                   como un valor ya escrito, y ahora lo escrito cuadra el cobro
                   solo. El monto justo está en el botón de al lado. */
                placeholder="Lo que entrega"

                /* Una letra en el monto no es un monto. Se filtra al escribir
                   en vez de avisar después: acá no hay "después". */
                onChange={(evento) => setConCuanto(evento.target.value.replace(/[^\d]/g, ''))}
              />

              {/* Los billetes con los que se paga una cuenta de este tamaño. El
                  primero es el monto justo, que es la mitad de las veces. Tocar
                  uno LLENA el campo: de ahí el cobro ya cuadra solo. */}
              <div className="cobro-billetes">
                {sugerenciasDeEfectivo(faltaAntes).map((b) => (
                  <Boton
                    key={b}
                    variante={conCuantoPaga === b ? 'normal' : 'fantasma'}
                    onClick={() => setConCuanto(String(b))}
                  >
                    {b === faltaAntes ? `Justo ${formatearColones(b)}` : formatearColones(b)}
                  </Boton>
                ))}
              </div>

              {parcial ? (
                <p className="cobro-parcial">
                  Con {formatearColones(conCuantoPaga)} quedan {formatearColones(falta)}. Elegí
                  SINPE o Tarjeta para cubrirlos.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="cobro-exacto">
              {/* Sin campo de monto: el cliente manda el SINPE y el empleado
                  pasa la tarjeta, los dos por el monto exacto. */}
              <p className="cobro-listo">
                {metodo === 'sinpe'
                  ? `El cliente manda ${formatearColones(faltaAntes)} por SINPE.`
                  : `Pasá ${formatearColones(faltaAntes)} en el datáfono.`}{' '}
                Confirmá el cobro cuando entre.
              </p>
              <Campo
                etiqueta="Comprobante (si lo hay)"
                value={referencia}
                inputMode="numeric"
                onChange={(evento) => setReferencia(evento.target.value)}
              />
            </div>
          )}

          {/* EL VUELTO. Uno solo para toda la pantalla: el vuelto nace del
              efectivo y nada más, así que dos recuadros serían el mismo número
              dos veces — y en SINPE o tarjeta ni siquiera puede existir, así
              que ahí no se dibuja un cero que nunca va a cambiar. En efectivo
              se queda aunque sea cero: un recuadro que aparece y desaparece
              mueve todo lo de abajo justo mientras se teclea. */}
          {total === 0 || (metodo !== 'cash' && vueltoTotal === 0) ? null : (
            <div className="cobro-vuelto" data-hay={vueltoTotal > 0 ? 'si' : 'no'}>
              <span>Vuelto</span>
              <Cifra tamano="total">{formatearColones(vueltoTotal)}</Cifra>
            </div>
          )}

          {/* LOS PAGOS YA ANOTADOS. Hoy solo llega acá el efectivo parcial de un
              pago dividido —es lo único que `cambiarMetodo` anota— pero la
              lista se dibuja por método porque es lo que la hace cierta si
              mañana se divide de otra forma. */}
          {anotados.length === 0 ? null : (
            <ul className="cobro-pagos">
              {anotados.map((a, i) => (
                <li key={`${a.pago.method}-${String(i)}`}>
                  <span>
                    {comoSeLlama(a.pago.method)}
                    {a.pago.referenceNumber === undefined ? '' : ` · ${a.pago.referenceNumber}`}
                    {vuelto(a.recibido, a.pago.amount) === 0
                      ? ''
                      : ` · recibido ${formatearColones(a.recibido)}`}
                  </span>
                  <Cifra>{formatearColones(a.pago.amount)}</Cifra>
                  <Boton
                    variante="fantasma"
                    onClick={() => setAnotados((antes) => antes.filter((_, j) => j !== i))}
                    aria-label="Quitar este pago"
                  >
                    ×
                  </Boton>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>

      <div className="cobro-acciones">
        <Boton variante="fantasma" onClick={alVolver} disabled={ocupado}>
          Volver a la orden
        </Boton>
        <Boton
          variante="acento"
          peso="principal"
          disabled={falta !== 0 || ocupado}
          onClick={() => {
            setOcupado(true);
            setError('');
            void alConfirmar(
              // El pago de cero de la cortesía: ver el bloque de arriba.
              total === 0 ? [{ method: 'cash', amount: 0 }] : pagos.map((a) => a.pago),
              vueltoTotal
            ).then((r) => {
              setOcupado(false);
              if (!r.ok) setError(r.motivo);
            });
          }}
        >
          {ocupado ? 'Cobrando…' : 'Confirmar el cobro'}
        </Boton>
      </div>
    </div>
  );
}
