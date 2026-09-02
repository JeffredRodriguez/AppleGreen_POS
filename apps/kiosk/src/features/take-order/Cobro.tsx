import { useState } from 'react';
import { Boton, Campo, Cifra, Estado, Panel } from '@agk/ui-glass';
import { formatearColones, loQueSeAplica, sugerenciasDeEfectivo, vuelto } from '@agk/core';
import type { Colones } from '@agk/core';
import type { PagoDelCobro, ResultadoDelCobro } from './carrito.js';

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
 * asi que teclearlo solo agrega una forma de equivocarse. Un toque y cubren lo
 * que falte.
 *
 * Para dividir —"mil en efectivo y el resto por SINPE"— se anota primero el
 * efectivo, que es la parte que puede ser cualquier numero, y el otro metodo
 * se lleva el resto.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * `Σ pagos == total` es una igualdad EXACTA (README 5.15) y este es el unico
 * momento en que se puede corregir: la orden ya escrita no se arregla despues,
 * y el arqueo de la noche mostraria una diferencia que nadie puede explicar.
 * Por eso el boton de confirmar se enciende en cero exacto y no "cuando esta
 * cerca".
 */

type Metodo = PagoDelCobro['method'];

const METODOS: { valor: Metodo; texto: string }[] = [
  { valor: 'cash', texto: 'Efectivo' },
  { valor: 'sinpe', texto: 'SINPE' },
  { valor: 'card', texto: 'Tarjeta' }
];

const comoSeLlama = (m: Metodo): string => METODOS.find((x) => x.valor === m)?.texto ?? m;

/** Un pago ya anotado, con el billete que lo produjo. */
interface PagoAnotado {
  pago: PagoDelCobro;
  /** Lo que la persona entrego. Igual al monto salvo en efectivo con vuelto. */
  recibido: Colones;
}

export interface CobroProps {
  total: Colones;
  alVolver: () => void;
  /** El vuelto viaja para que el acuse del mostrador lo pueda repetir. */
  alConfirmar: (pagos: PagoDelCobro[], vueltoTotal: Colones) => Promise<ResultadoDelCobro>;
}

export function Cobro({ total, alVolver, alConfirmar }: CobroProps) {
  const [anotados, setAnotados] = useState<PagoAnotado[]>([]);
  const [metodo, setMetodo] = useState<Metodo>('cash');
  const [conCuanto, setConCuanto] = useState('');
  const [referencia, setReferencia] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const pagado = anotados.reduce((s, a) => s + a.pago.amount, 0);
  const falta = total - pagado;
  const vueltoTotal = anotados.reduce((s, a) => s + vuelto(a.recibido, a.pago.amount), 0);

  const escrito = Number(conCuanto.replace(/[^\d]/g, ''));
  const conCuantoPaga = Number.isFinite(escrito) ? escrito : 0;
  // El vuelto de ESTE billete, antes de anotarlo: es el numero que se mira
  // mientras se cuenta la plata.
  const vueltoAhora = falta > 0 ? vuelto(conCuantoPaga, falta) : 0;

  const anotar = (recibido: Colones, method: Metodo): void => {
    if (falta <= 0 || recibido <= 0) return;
    const amount = loQueSeAplica(recibido, falta);
    setAnotados((antes) => [
      ...antes,
      {
        pago: {
          method,
          amount,
          ...(method !== 'cash' && referencia.trim() !== ''
            ? { referenceNumber: referencia.trim() }
            : {})
        },
        recibido
      }
    ]);
    setConCuanto('');
    setReferencia('');
    setError('');
  };

  return (
    <div className="cobro">
      <div className="cobro-encabezado">
        <h1>Cobrar</h1>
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
                onClick={() => {
                  setMetodo(m.valor);
                  setConCuanto('');
                }}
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
          ) : falta <= 0 ? (
            <p className="cobro-listo">La orden está pagada. Confirmá el cobro.</p>
          ) : metodo === 'cash' ? (
            <div className="cobro-efectivo">
              <Campo
                etiqueta="¿Con cuánto paga?"
                value={conCuanto}
                inputMode="numeric"
                autoFocus
                placeholder={String(falta)}
                onChange={(evento) => setConCuanto(evento.target.value)}
              />

              {/* Los billetes con los que se paga una cuenta de este tamaño. El
                  primero es el monto justo, que es la mitad de las veces. */}
              <div className="cobro-billetes">
                {sugerenciasDeEfectivo(falta).map((b) => (
                  <Boton key={b} variante="fantasma" onClick={() => anotar(b, 'cash')}>
                    {b === falta ? `Justo ${formatearColones(b)}` : formatearColones(b)}
                  </Boton>
                ))}
              </div>

              <div className="cobro-vuelto" data-hay={vueltoAhora > 0 ? 'si' : 'no'}>
                <span>Vuelto</span>
                <Cifra tamano="total">{formatearColones(vueltoAhora)}</Cifra>
              </div>

              <Boton
                variante="normal"
                ancho="completo"
                disabled={!(conCuantoPaga > 0)}
                onClick={() => anotar(conCuantoPaga, 'cash')}
              >
                {conCuantoPaga > 0
                  ? `Recibir ${formatearColones(conCuantoPaga)}`
                  : 'Escribí con cuánto paga'}
              </Boton>
            </div>
          ) : (
            <div className="cobro-exacto">
              {/* Sin campo de monto: el cliente manda el SINPE y el empleado
                  pasa la tarjeta, los dos por el monto exacto. */}
              <Campo
                etiqueta="Comprobante (si lo hay)"
                value={referencia}
                inputMode="numeric"
                onChange={(evento) => setReferencia(evento.target.value)}
              />
              <Boton variante="normal" ancho="completo" onClick={() => anotar(falta, metodo)}>
                Cobrar {formatearColones(falta)} {metodo === 'sinpe' ? 'por SINPE' : 'con tarjeta'}
              </Boton>
            </div>
          )}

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

          {vueltoTotal === 0 ? null : (
            <div className="cobro-vuelto" data-hay="si">
              <span>Vuelto para el cliente</span>
              <Cifra tamano="total">{formatearColones(vueltoTotal)}</Cifra>
            </div>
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
              total === 0 ? [{ method: 'cash', amount: 0 }] : anotados.map((a) => a.pago),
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
