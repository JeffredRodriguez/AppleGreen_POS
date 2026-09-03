import { Cifra } from '@agk/ui-glass';
import { formatearColones } from '@agk/core';
import type { Colones, Conteo } from '@agk/core';
import { RENGLONES_DEL_CONTEO, ponerCuantas } from './turno.js';

/**
 * CONTAR EL CAJON, DENOMINACION POR DENOMINACION.
 *
 * El monto NO se teclea: sale de esto. Los dos contratos de la caja tienen un
 * `refine` que exige que el desglose sume el monto, y derivándolo no existe la
 * pantalla donde alguien escribe 50 000 y contó 48 000.
 *
 * Pero la razón de fondo no es el schema. Es que un total suelto **no se puede
 * auditar**: cuando el arqueo no da, lo único que permite encontrar DÓNDE
 * estuvo el error es el renglón —"anoté seis de mil y había cinco"—. Un número
 * solo deja la conversación en "faltan ¢1 000" y ahí se termina.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * SE CUENTA COMO SE CUENTA UN CAJÓN: de arriba hacia abajo, del billete grande
 * a la moneda. El campo de cada renglón es la CANTIDAD, no el monto — quien
 * cuenta dice "cuatro de diez mil", no "cuarenta mil" —, y el monto de la fila
 * se calcula al lado para que se vea la multiplicación que uno haría de cabeza.
 * ────────────────────────────────────────────────────────────────────────────
 */

export interface ContadorDeBilletesProps {
  conteo: Conteo;
  alContar: (conteo: Conteo) => void;
  total: Colones;
}

export function ContadorDeBilletes({ conteo, alContar, total }: ContadorDeBilletesProps) {
  return (
    <div className="conteo">
      <div className="conteo-renglones">
        {RENGLONES_DEL_CONTEO.map((valor) => {
          const cuantas = conteo[valor] ?? 0;
          return (
            <div className="conteo-renglon" key={valor} data-hay={cuantas > 0 ? 'si' : 'no'}>
              <span className="conteo-valor">{formatearColones(valor)}</span>
              <input
                className="conteo-cuantas"
                type="text"
                inputMode="numeric"
                aria-label={`Cuántas de ${formatearColones(valor)}`}
                value={cuantas === 0 ? '' : String(cuantas)}
                placeholder="0"
                maxLength={4}
                onChange={(evento) => {
                  // Solo dígitos: el teclado numérico de una PC deja escribir
                  // 'e' y '-', y `Number('1e3')` son mil billetes de mil.
                  const limpio = evento.target.value.replace(/[^\d]/g, '');
                  alContar(ponerCuantas(conteo, valor, limpio === '' ? 0 : Number(limpio)));
                }}
              />
              <span className="conteo-fila-total">
                {cuantas === 0 ? '' : formatearColones(valor * cuantas)}
              </span>
            </div>
          );
        })}
      </div>

      <div className="conteo-total">
        <span>Contado</span>
        <Cifra tamano="total">{formatearColones(total)}</Cifra>
      </div>
    </div>
  );
}
