import { useState } from 'react';
import type { ReactElement } from 'react';
import { Boton, Campo, Cifra, Estado, Panel } from '@agk/ui-glass';
import { formatearColones, sugerenciasDeEfectivo, vuelto } from '@agk/core';
import type { Colones } from '@agk/core';
import { armarElCobro } from './carrito.js';
import { IconoEfectivo, IconoSinpe, IconoTarjeta } from './iconosDePago.js';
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
 * EN SINPE Y TARJETA NO HAY VUELTO POSIBLE: el datafono cobra el monto que se
 * le teclea y el cliente manda lo que se le pide, asi que lo entregado y lo
 * aplicado son siempre el mismo numero. El campo de esas dos pestañas pregunta
 * otra cosa —cuanto va por ahi— y viene vacio, que significa "todo lo que
 * falta": el cobro entero por tarjeta sigue sin costar un solo toque.
 *
 * El comprobante SE QUITO. Era un campo opcional que nadie llenaba en el
 * mostrador, y `referenceNumber` sigue existiendo en el dominio y en el ticket
 * para cuando haga falta de verdad.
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
 * Lo unico que se anota aparte es un pago PARCIAL —"₡5 000 en tarjeta y el
 * resto en efectivo"—, y para eso hay un boton que aparece solo cuando lo
 * escrito no alcanza. Cambiar de pestaña lo anota igual, para que el atajo no
 * pierda lo tecleado; el boton es el camino que se descubre sin saberlo.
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
export const METODOS: { valor: Metodo; texto: string; icono: () => ReactElement }[] = [
  { valor: 'cash', texto: 'Efectivo', icono: IconoEfectivo },
  { valor: 'card', texto: 'Tarjeta', icono: IconoTarjeta },
  { valor: 'sinpe', texto: 'SINPE', icono: IconoSinpe }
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
  /**
   * EL CAMPO, UNO SOLO PARA LOS TRES METODOS.
   *
   * En efectivo es "con cuánto paga" —puede pasarse, y la diferencia es vuelto—
   * y en tarjeta o SINPE es "cuánto va por acá" —no puede pasarse—. Es la misma
   * casilla porque nunca se ven dos a la vez y cambiar de pestaña la limpia:
   * dos estados paralelos serían dos formas de que quede un número viejo
   * decidiendo un cobro.
   */
  const [conCuanto, setConCuanto] = useState('');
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
    Number.isFinite(escrito) ? escrito : 0
  );
  const conCuantoPaga = Number.isFinite(escrito) ? escrito : 0;
  /** Lo que de verdad se cobra por este método ahora mismo. */
  const montoDelPago = enCurso?.pago.amount ?? faltaAntes;

  /**
   * ANOTAR EL PAGO EN CURSO Y DEJAR LA CASILLA LIMPIA PARA EL SIGUIENTE.
   *
   * Es el único paso del pago dividido, y ahora tiene un botón con su nombre.
   * Antes existía solo como efecto de cambiar de pestaña: quien no lo sabía no
   * podía dividir un cobro, y quien lo sabía lo hacía sin verlo escrito en
   * ningún lado.
   */
  const anotarEnCurso = (): void => {
    if (enCurso === null) return;
    setAnotados((antes) => [...antes, enCurso]);
    setConCuanto('');
    setError('');
  };

  /**
   * AJUSTAR UN PAGO YA ANOTADO: se saca de la lista y vuelve a la casilla.
   *
   * Con tres métodos repartidos, corregir uno era quitarlo y rehacerlo de
   * memoria —"¿cuánto había puesto en tarjeta?"— con el faltante moviéndose en
   * el medio. Devolverlo a edición es el mismo gesto sin la parte de acordarse.
   *
   * Lo que vuelve a la casilla es lo ENTREGADO y no lo aplicado: en efectivo
   * son números distintos —₡10 000 entregados sobre ₡8 050 de cuenta— y el que
   * se tecleó es el billete. Poner el aplicado borraría el vuelto sin decirlo.
   */
  const ajustar = (indice: number): void => {
    const pago = anotados[indice];
    if (pago === undefined) return;
    setAnotados((antes) => antes.filter((_, j) => j !== indice));
    setMetodo(pago.pago.method);
    setConCuanto(String(pago.recibido));
    setError('');
  };

  /** Lo ya repartido por método, para que las pestañas lo muestren. */
  const anotadoDe = (m: Metodo): Colones =>
    anotados.reduce((s, a) => (a.pago.method === m ? s + a.pago.amount : s), 0);

  const cambiarMetodo = (nuevo: Metodo): void => {
    // Tocar la pestaña que ya está puesta no es cambiar de método: sin esto,
    // volver a tocar "Efectivo" anotaba el parcial y borraba lo escrito.
    if (nuevo === metodo) return;
    /*
     * Cambiar de pestaña con un pago PARCIAL escrito lo deja anotado. Sigue
     * haciéndolo aunque ahora exista el botón: el botón es el camino que se
     * descubre, y esto es que el atajo no pierda lo tecleado.
     *
     * Uno que ya cubria todo se descarta, y esa asimetria es la que arregla el
     * peor error que tenia esta pantalla: escribir ₡5 000, ver que en realidad
     * pagan por SINPE, y que los ₡5 000 siguieran ahi bloqueando el cobro.
     * Cambiar de pestaña ahi significa "no, se paga asi", no "cobrale las dos".
     */
    if (parcial && enCurso !== null) setAnotados((antes) => [...antes, enCurso]);
    setConCuanto('');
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

      {/*
       * EL REPARTO, PEGADO AL FALTANTE Y ANTES DE LAS PESTAÑAS.
       *
       * Estaba al final de la pantalla, debajo del vuelto. Con dos pagos daba
       * igual; con tres no: es el estado del cobro —quién puso cuánto— y es lo
       * que explica por qué el faltante dice lo que dice. Leerlo después de
       * teclear el siguiente pago es leerlo tarde.
       *
       * Cada línea se AJUSTA, no solo se quita. Corregir "en tarjeta eran
       * ₡4 000, no ₡5 000" era borrarlo y rehacerlo de memoria, con el faltante
       * moviéndose en el medio; ahora vuelve a la casilla con su monto puesto.
       */}
      {anotados.length === 0 ? null : (
        <ul className="cobro-pagos">
          {anotados.map((a, i) => (
            <li key={`${a.pago.method}-${String(i)}`}>
              <span className="cobro-pagos-que">
                {comoSeLlama(a.pago.method)}
                {a.pago.referenceNumber === undefined ? '' : ` · ${a.pago.referenceNumber}`}
                {vuelto(a.recibido, a.pago.amount) === 0
                  ? ''
                  : ` · recibió ${formatearColones(a.recibido)}`}
              </span>
              <Cifra>{formatearColones(a.pago.amount)}</Cifra>
              <Boton
                variante="fantasma"
                onClick={() => ajustar(i)}
                aria-label={`Ajustar el pago en ${comoSeLlama(a.pago.method)}`}
              >
                Ajustar
              </Boton>
              <Boton
                variante="fantasma"
                onClick={() => setAnotados((antes) => antes.filter((_, j) => j !== i))}
                aria-label={`Quitar el pago en ${comoSeLlama(a.pago.method)}`}
              >
                ×
              </Boton>
            </li>
          ))}
        </ul>
      )}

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
            {METODOS.map((m) => {
              /* Lo que ya lleva puesto este método. Va en la pestaña porque es
                 donde se decide a cuál ir: con tres repartidos, saber cuáles
                 están usados sin tener que bajar a leer la lista es la
                 diferencia entre elegir y buscar. */
              const puesto = anotadoDe(m.valor);
              return (
                <Boton
                  key={m.valor}
                  variante={m.valor === metodo ? 'normal' : 'fantasma'}
                  onClick={() => cambiarMetodo(m.valor)}
                >
                  {/* `aria-hidden`: el icono repite lo que dice el texto de al
                      lado, y un lector de pantalla que lo anuncie diría el
                      método dos veces. */}
                  <span className="metodo-icono" aria-hidden="true">
                    <m.icono />
                  </span>
                  {puesto === 0 ? m.texto : `${m.texto} · ${formatearColones(puesto)}`}
                </Boton>
              );
            })}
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

            </div>
          ) : (
            <div className="cobro-exacto">
              {/*
               * EL MENSAJE HABLA DEL MONTO EN CURSO, no del faltante.
               *
               * Con un dividido a medio armar son números distintos, y el que
               * hay que teclear en el datáfono es el del pago que se está
               * armando. Decir el faltante ahí haría cobrar de más.
               */}
              <p className="cobro-listo">
                {metodo === 'sinpe'
                  ? `El cliente manda ${formatearColones(montoDelPago)} por SINPE.`
                  : `Pasá ${formatearColones(montoDelPago)} en el datáfono.`}{' '}
                Confirmá el cobro cuando entre.
              </p>
              {/*
               * VACIO SIGNIFICA "TODO LO QUE FALTA", que es el caso normal y no
               * cuesta ni un toque — es el mismo trato que el campo de efectivo,
               * que tampoco viene con el monto justo escrito.
               *
               * Escribirlo es lo que arma el dividido empezando por tarjeta:
               * "pasame ₡5 000 y el resto en efectivo". Antes eso no se podía
               * cobrar en ningún orden.
               */}
              <Campo
                etiqueta="¿Cobrás solo una parte?"
                value={conCuanto}
                inputMode="numeric"
                placeholder={`Todo: ${formatearColones(faltaAntes)}`}
                onChange={(evento) => setConCuanto(evento.target.value.replace(/[^\d]/g, ''))}
              />
            </div>
          )}

          {/*
           * EL PASO DEL PAGO DIVIDIDO, con el nombre de lo que hace.
           *
           * Aparece solo cuando hace falta —hay un pago escrito y NO alcanza—,
           * así que en el cobro normal, que es la enorme mayoría, no existe. Es
           * la misma regla del "Recibir ₡2 000" que se quitó: un botón que no
           * decide nada sobra. Este sí decide: parte el cobro en dos.
           *
           * Dice los dos números —lo que se anota y lo que va a quedar
           * faltando— porque lo que se está por hacer es, exactamente, repartir
           * la cuenta entre dos formas de pago.
           */}
          {parcial ? (
            <div className="cobro-dividir">
              <p>
                Con {formatearColones(conCuantoPaga)} por {comoSeLlama(metodo).toLowerCase()} quedan{' '}
                {formatearColones(falta)} sin cubrir.
              </p>
              {/* "Y SEGUIR", no "y pagar el resto con otro método": el reparto
                  puede tener tres partes, y prometer que la siguiente es la
                  última es mentirle a quien está cobrando. */}
              <Boton variante="normal" ancho="completo" onClick={anotarEnCurso}>
                Anotar {formatearColones(montoDelPago)} en {comoSeLlama(metodo).toLowerCase()} y
                seguir
              </Boton>
            </div>
          ) : null}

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
