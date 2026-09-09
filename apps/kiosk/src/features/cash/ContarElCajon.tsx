import { useId } from 'react';
import type { KeyboardEvent } from 'react';
import { Campo, Cifra } from '@agk/ui-glass';
import { formatearColones } from '@agk/core';
import { ContadorDeBilletes } from './ContadorDeBilletes.js';
import { MODOS_DE_CONTEO, loContado } from './turno.js';
import type { ElConteo, ModoDeConteo } from './turno.js';

/**
 * CUÁNTA PLATA HAY EN EL CAJÓN: contarla, o escribirla.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUÉ HAY UNA SEGUNDA FORMA, SI CONTAR ES MEJOR.
 *
 * Contar por denominación es lo único que después permite revisar DÓNDE estuvo
 * la diferencia. Pero hay noches en que el cajón ya se contó en la mano, con la
 * plata sobre la mesa, y repartir el total en nueve casillas es hacer dos veces
 * el mismo trabajo. Sin una salida, la salida se inventa: se teclean billetes
 * cualquiera hasta que el total dé — un desglose falso, que es peor que ninguno
 * porque miente con la forma de un dato bueno.
 *
 * Contar va primero y es lo que abre. La otra está al lado, no escondida.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * SON PESTAÑAS DE VERDAD —`role="tablist"`, flechas del teclado— y no dos
 * botones con `aria-pressed` como el resto de la app. La diferencia no es
 * gusto: `aria-pressed` dice "esto queda puesto", y acá lo que pasa es que
 * CAMBIA lo de abajo. Es el primer sitio del proyecto donde eso ocurre, así que
 * es el primero que lleva los roles que lo dicen.
 */

export interface ContarElCajonProps {
  conteo: ElConteo;
  alContar: (conteo: ElConteo) => void;
  /** Cómo se llama el total: "Contado" al cerrar, "Con cuánto abre" al abrir. */
  etiqueta: string;
}

export function ContarElCajon({ conteo, alContar, etiqueta }: ContarElCajonProps) {
  const id = useId();
  const { monto } = loContado(conteo);

  const cambiar = (modo: ModoDeConteo): void => alContar({ ...conteo, modo });

  /*
   * LAS FLECHAS MUEVEN ENTRE PESTAÑAS. Es lo que `role="tab"` promete, y sin
   * esto un teclado queda atrapado en la primera: el Tab se va al contenido.
   */
  const alTeclear = (evento: KeyboardEvent<HTMLDivElement>): void => {
    const cual = MODOS_DE_CONTEO.findIndex((m) => m.valor === conteo.modo);
    const paso = evento.key === 'ArrowRight' ? 1 : evento.key === 'ArrowLeft' ? -1 : 0;
    if (paso === 0) return;
    evento.preventDefault();
    const siguiente = MODOS_DE_CONTEO[(cual + paso + MODOS_DE_CONTEO.length) % MODOS_DE_CONTEO.length];
    if (siguiente !== undefined) cambiar(siguiente.valor);
  };

  return (
    <div className="conteo">
      <div className="conteo-pestanas" role="tablist" aria-label="Cómo contar el cajón" onKeyDown={alTeclear}>
        {MODOS_DE_CONTEO.map((m) => {
          const puesta = conteo.modo === m.valor;
          return (
            <button
              key={m.valor}
              type="button"
              role="tab"
              id={`${id}-${m.valor}`}
              aria-selected={puesta}
              aria-controls={`${id}-panel`}
              // Solo la pestaña puesta entra en el orden de tabulación: las
              // demás se alcanzan con las flechas. Es el patrón de `tablist`, y
              // es lo que evita que un teclado recorra dos botones para llegar
              // al campo que sigue.
              tabIndex={puesta ? 0 : -1}
              className="conteo-pestana"
              data-puesta={puesta ? 'si' : 'no'}
              onClick={() => cambiar(m.valor)}
            >
              {m.texto}
            </button>
          );
        })}
      </div>

      <div
        className="conteo-panel"
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${conteo.modo}`}
      >
        {conteo.modo === 'contando' ? (
          <ContadorDeBilletes
            conteo={conteo.conteo}
            alContar={(c) => alContar({ ...conteo, conteo: c })}
          />
        ) : (
          <div className="conteo-escrito">
            <Campo
              etiqueta="Monto en colones"
              inputMode="numeric"
              autoFocus
              maxLength={9}
              placeholder="0"
              value={conteo.escrito}
              onChange={(evento) =>
                alContar({ ...conteo, escrito: evento.target.value.replace(/\D/g, '') })
              }
            />
            {/* SIN DESGLOSE NO SE PUEDE REVISAR DÓNDE ESTUVO EL ERROR, y eso se
                dice acá y no después. No es un regaño: es el dato que hace
                elegir entre las dos pestañas con conocimiento. */}
            <p className="conteo-aviso">
              Sin el desglose, una diferencia después no se puede rastrear billete por billete.
            </p>
          </div>
        )}
      </div>

      {/* EL TOTAL, FORMATEADO, en los dos modos. En el de contar es la suma; en
          el del monto es lo mismo que se escribió, con los separadores puestos
          — que es justo donde se ve un cero de más antes de guardarlo. */}
      <div className="conteo-total">
        <span>{etiqueta}</span>
        <Cifra tamano="total">{formatearColones(monto)}</Cifra>
      </div>
    </div>
  );
}
