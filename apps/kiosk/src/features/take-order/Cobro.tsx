import { useState } from 'react';
import { Boton, Campo, Cifra, Estado, Panel } from '@agk/ui-glass';
import { formatearColones } from '@agk/core';
import type { PagoDelCobro, ResultadoDelCobro } from './carrito.js';

/**
 * COBRAR, CON PAGO DIVIDIDO.
 *
 * "Mil en efectivo y el resto por SINPE" es normal en un mostrador de Costa
 * Rica, y es la mitad de la salida de F4. Por eso el cobro no es un boton por
 * metodo: es una LISTA de pagos que se va llenando hasta que lo que falta
 * llegue a cero.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LO QUE FALTA SE MUESTRA SIEMPRE, Y GRANDE.
 *
 * `Σ pagos == total` es una igualdad EXACTA (README 5.15), y el unico momento
 * en que se puede corregir es este. Un cobro que se confirma con 1 colon de
 * diferencia no se puede arreglar despues: la orden ya se escribio, y el arqueo
 * de la noche va a mostrar una diferencia que nadie va a poder explicar.
 *
 * Por eso el boton de confirmar solo se enciende en cero exacto, y no "cuando
 * esta cerca".
 * ────────────────────────────────────────────────────────────────────────────
 */

const METODOS: { valor: PagoDelCobro['method']; texto: string; pideReferencia: boolean }[] = [
  { valor: 'cash', texto: 'Efectivo', pideReferencia: false },
  { valor: 'sinpe', texto: 'SINPE', pideReferencia: true },
  { valor: 'card', texto: 'Tarjeta', pideReferencia: true }
];

export interface CobroProps {
  total: number;
  alVolver: () => void;
  alConfirmar: (pagos: PagoDelCobro[]) => Promise<ResultadoDelCobro>;
}

export function Cobro({ total, alVolver, alConfirmar }: CobroProps) {
  const [pagos, setPagos] = useState<PagoDelCobro[]>([]);
  const [metodo, setMetodo] = useState<PagoDelCobro['method']>('cash');
  const [monto, setMonto] = useState('');
  const [referencia, setReferencia] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const pagado = pagos.reduce((s, p) => s + p.amount, 0);
  const falta = total - pagado;
  const escrito = Number(monto.replace(/[^\d]/g, ''));
  const pideReferencia = METODOS.find((m) => m.valor === metodo)?.pideReferencia ?? false;

  const agregarPago = (cuanto: number): void => {
    if (cuanto <= 0) return;
    setPagos((antes) => [
      ...antes,
      {
        method: metodo,
        amount: cuanto,
        ...(pideReferencia && referencia.trim() !== ''
          ? { referenceNumber: referencia.trim() }
          : {})
      }
    ]);
    setMonto('');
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

      <Panel>
        <div className="cobro-cuerpo">
          <div className="cobro-metodos">
            {METODOS.map((m) => (
              <Boton
                key={m.valor}
                variante={m.valor === metodo ? 'normal' : 'fantasma'}
                onClick={() => setMetodo(m.valor)}
              >
                {m.texto}
              </Boton>
            ))}
          </div>

          <div className="cobro-monto">
            <Campo
              etiqueta="Monto"
              value={monto}
              inputMode="numeric"
              autoFocus
              placeholder={String(Math.max(0, falta))}
              onChange={(evento) => setMonto(evento.target.value)}
            />
            {pideReferencia ? (
              <Campo
                etiqueta="Referencia"
                value={referencia}
                inputMode="numeric"
                onChange={(evento) => setReferencia(evento.target.value)}
              />
            ) : null}
          </div>

          <div className="cobro-atajos">
            {/* El atajo que se usa siempre: cobrar TODO lo que falta con este
                metodo. Escribir el monto a mano es para el pago dividido. */}
            <Boton variante="normal" disabled={falta <= 0} onClick={() => agregarPago(falta)}>
              Todo lo que falta
            </Boton>
            <Boton
              variante="fantasma"
              disabled={!(escrito > 0)}
              onClick={() => agregarPago(escrito)}
            >
              Agregar {escrito > 0 ? formatearColones(escrito) : ''}
            </Boton>
          </div>

          {pagos.length === 0 ? null : (
            <ul className="cobro-pagos">
              {pagos.map((p, i) => (
                <li key={`${p.method}-${String(i)}`}>
                  <span>
                    {METODOS.find((m) => m.valor === p.method)?.texto ?? p.method}
                    {p.referenceNumber === undefined ? '' : ` · ${p.referenceNumber}`}
                  </span>
                  <Cifra>{formatearColones(p.amount)}</Cifra>
                  <Boton
                    variante="fantasma"
                    onClick={() => setPagos((antes) => antes.filter((_, j) => j !== i))}
                    aria-label="Quitar este pago"
                  >
                    ×
                  </Boton>
                </li>
              ))}
            </ul>
          )}

          {/* LO QUE FALTA, SIEMPRE VISIBLE. Es el numero que decide si el
              cobro cuadra, y en cero exacto. */}
          <div className="cobro-falta" data-cuadra={falta === 0 ? 'si' : 'no'}>
            <span>{falta > 0 ? 'Falta' : falta < 0 ? 'Se pasó' : 'Cuadra'}</span>
            <Cifra tamano="total">{formatearColones(Math.abs(falta))}</Cifra>
          </div>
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
            void alConfirmar(pagos).then((r) => {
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
