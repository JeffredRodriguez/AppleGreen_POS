import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Boton, Campo, Cifra, Estado, Panel } from '@agk/ui-glass';
import { formatearColones, repartirElCobro, repartirEnPartesIguales } from '@agk/core';
import type { Colones, PagoDelCobro, ParteDelCobro, PaymentMethod } from '@agk/core';
import { IconoEfectivo, IconoMixto, IconoSinpe, IconoTarjeta } from './iconosDePago.js';
// Del archivo y no del `index.js` de al lado: por el index se pasaria por el
// modulo que exporta este mismo archivo, que es un ciclo — de los que
// `depcruise` rechaza, y con razon.
import { Confirmacion } from './Dialogo.js';
// La hoja del componente la trae el componente. Ver el comentario de main.tsx.
import './pago.css';

/**
 * EL RESULTADO DE COBRAR, como lo cuenta la pantalla.
 *
 * No es dinero: es lo que una vista hace con un `ok` o con un motivo para
 * mostrar. Por eso vive aca y no en `@agk/core` con la aritmetica.
 */
export type ResultadoDelCobro =
  | { ok: true; numero?: string }
  | { ok: false; motivo: string };

/**
 * COBRAR, ADENTRO DE LA ORDEN.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ANTES ERA UNA PANTALLA APARTE, Y ESE ERA EL PROBLEMA.
 *
 * Tocar un método llevaba a otra pantalla —la orden desaparecía, había un
 * "Volver a la orden", un "Confirmar el cobro" y una casilla más— para el
 * gesto que más se repite en todo el día. El 90% de las ventas son un método
 * y un monto, y pagaban el precio del 10% que se reparte.
 *
 * Ahora el cobro pasa donde ya estaba mirando quien cobra: debajo del total,
 * con las líneas a la vista. Tocar "Tarjeta" no abre nada —no hay nada que
 * preguntar— y "Cobrar" queda encendido. Tocar "Efectivo" abre UNA casilla,
 * con el vuelto al lado.
 *
 * SE FUERON LOS BOTONES DE BILLETES. Eran cinco atajos para no teclear cuatro
 * dígitos, y ocupaban una fila entera en el panel más apretado de la app.
 * Ahora vacío significa "paga justo", que es la mitad de las veces y no cuesta
 * ni un toque, y quien paga con un billete escribe el billete.
 *
 * SE FUE TAMBIÉN EL COMPROBANTE. Era un campo opcional que nadie llenaba en el
 * mostrador. `referenceNumber` sigue existiendo en el dominio y en el ticket
 * para cuando haga falta de verdad.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * `Σ pagos == total` es una igualdad EXACTA (README 5.15) y este es el único
 * momento en que se puede corregir: la orden ya escrita no se arregla después,
 * y el arqueo de la noche mostraría una diferencia que nadie puede explicar.
 * Por eso "Cobrar" se enciende en cero exacto y no "cuando está cerca".
 *
 * La aritmética entera vive en `repartirElCobro` (@agk/core) y se prueba sin
 * React: un error ahí no se ve como un error, se ve como un cobro equivocado.
 */

export type Metodo = PaymentMethod;

/**
 * LAS TRES FORMAS DE PAGO, EN UNA SOLA LISTA.
 *
 * El orden es el del mostrador, no el del enum: efectivo primero porque es la
 * mayoría de las ventas, y SINPE al final porque es el único que obliga a
 * esperar al teléfono del cliente.
 *
 * "Mixto" NO está acá y no es un descuido: no es una forma de pago, es un
 * reparto entre varias. Meterlo en esta lista lo dejaría viajando hasta
 * `order_payments.method`, que solo conoce tres valores.
 */
export const METODOS: { valor: Metodo; texto: string; icono: () => ReactElement }[] = [
  { valor: 'cash', texto: 'Efectivo', icono: IconoEfectivo },
  { valor: 'card', texto: 'Tarjeta', icono: IconoTarjeta },
  { valor: 'sinpe', texto: 'SINPE', icono: IconoSinpe }
];

export const comoSeLlama = (m: Metodo): string =>
  METODOS.find((x) => x.valor === m)?.texto ?? m;

const iconoDe = (m: Metodo): (() => ReactElement) =>
  METODOS.find((x) => x.valor === m)?.icono ?? IconoEfectivo;

export interface PagoDeLaOrdenProps {
  total: Colones;
  /** Si hay algo que cobrar. Con el carrito vacío no se cobra nada. */
  habilitado: boolean;
  /**
   * Escribe la orden. El id de idempotencia lo pone quien recibe esto: tiene
   * que ser el mismo en cada reintento del mismo cobro (README 5.17).
   */
  alCobrar: (pagos: PagoDelCobro[], vueltoTotal: Colones) => Promise<ResultadoDelCobro>;
  /**
   * ABRIR LA CUENTA EN VEZ DE COBRARLA: la orden se manda a la cocina y la
   * plata entra cuando el cliente se va. Ausente = esta pantalla no ofrece
   * cuentas (cobrar una que YA está abierta, por ejemplo).
   */
  alAbrirCuenta?: () => Promise<ResultadoDelCobro>;
  /**
   * A NOMBRE DE QUIEN QUEDA LA CUENTA, para poder preguntarlo por su nombre.
   *
   * Solo se usa en el texto de la confirmación: "¿Abrir la cuenta de Marcela?"
   * es una pregunta que se contesta sin mirar atrás, y "¿Abrir la cuenta?" no
   * —hay que acordarse de qué orden es—. El panel no lo necesita para nada más
   * y por eso es opcional: sin nombre, la pregunta es la genérica.
   */
  nombreDeLaCuenta?: string;
}

export function PagoDeLaOrden({
  total,
  habilitado,
  alCobrar,
  alAbrirCuenta,
  nombreDeLaCuenta
}: PagoDeLaOrdenProps) {
  /**
   * LOS METODOS ELEGIDOS, EN EL ORDEN EN QUE SE DIBUJAN.
   *
   * Uno solo es el cobro normal; dos o tres es el reparto. Una sola lista para
   * los dos casos y no un `metodo | reparto[]`: el cálculo es el mismo —
   * `repartirElCobro` no distingue— y dos formas de decir lo mismo son dos
   * formas de que se desincronicen.
   *
   * ──────────────────────────────────────────────────────────────────────────
   * EMPIEZA VACIA: NINGUN METODO VIENE ELEGIDO.
   *
   * Antes arrancaba en efectivo. Como el efectivo es el único que pregunta con
   * cuánto pagan, esa elección de fábrica dibujaba la casilla y su vuelto
   * SIEMPRE — dos renglones puestos antes de que nadie dijera cómo se paga, en
   * la parte más apretada de la pantalla y justo encima de "Cobrar".
   *
   * Con la lista vacía no hay casilla que dibujar hasta que se elige, y el pie
   * de la orden arranca corto. Lo que se pierde es el cobro en efectivo de un
   * solo toque; lo que se gana es que el método se DIGA en vez de heredarse.
   *
   * `repartirElCobro` ya contesta bien a una lista vacía: no aplica nada y
   * devuelve `falta === total`, que es lo que deja "Cobrar" apagado hasta que
   * haya un método. No hace falta un caso especial en ningún lado.
   * ──────────────────────────────────────────────────────────────────────────
   */
  const [metodos, setMetodos] = useState<Metodo[]>([]);
  /**
   * Si el reparto lo eligió el modal. Con un solo método elegido a mano no se
   * distinguiría de un cobro normal, y la diferencia importa: en mixto cada
   * método muestra su casilla con su nombre, y hay por dónde volver a elegir.
   */
  const [mixto, setMixto] = useState(false);
  const [eligiendo, setEligiendo] = useState(false);
  /** Lo tecleado por método. Vacío significa "lo que falte". */
  const [montos, setMontos] = useState<Partial<Record<Metodo, string>>>({});
  /**
   * EN CUALES METODOS ESCRIBIO UNA PERSONA, para no pisarle lo que puso.
   *
   * El relleno rápido completa los DEMÁS con lo que falta. Sin esta lista no
   * habría forma de distinguir un ₡1 500 que alguien tecleó de uno que puso el
   * relleno, y la siguiente tecla borraría el primero.
   */
  const [aMano, setAMano] = useState<Metodo[]>([]);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  /**
   * SI SE ESTA PREGUNTANDO POR ABRIR LA CUENTA.
   *
   * Abrir una cuenta manda comida a la cocina que nadie pagó todavía, y no
   * tiene botón de deshacer: la única salida es anularla, que es otra pantalla
   * y otro motivo escrito. El botón vive pegado a "Cobrar" —el que se usa cien
   * veces al día— así que el toque equivocado no es raro, es cuestión de
   * tiempo. Es exactamente el caso que justifica preguntar.
   */
  const [abriendoCuenta, setAbriendoCuenta] = useState(false);

  const partes: ParteDelCobro[] = metodos.map((m) => ({
    metodo: m,
    entregado: Number((montos[m] ?? '').replace(/[^\d]/g, '')) || 0
  }));
  const { partes: repartidas, pagos, falta, vueltoTotal, deMas } = repartirElCobro(total, partes);

  /**
   * LA CASILLA SOLO APARECE DONDE HAY ALGO QUE PREGUNTAR.
   *
   * En tarjeta y SINPE el monto no lo elige esta pantalla: el datáfono cobra lo
   * que se le teclea y el cliente manda lo que se le pide. Un campo ahí sería
   * una pregunta con una sola respuesta posible.
   *
   * En efectivo sí: el billete lo elige quien paga, y de la diferencia sale el
   * vuelto. Y en mixto siempre, porque repartir ES decir cuánto va por cada
   * lado.
   */
  const conCasillas = mixto || metodos[0] === 'cash';

  /** Volver a como estaba antes de elegir nada. */
  const olvidarLosMontos = (): void => {
    setMontos({});
    setAMano([]);
    setError('');
  };

  /**
   * TOCAR ELIGE, VOLVER A TOCAR DESELECCIONA.
   *
   * ──────────────────────────────────────────────────────────────────────────
   * NO HAY OTRA FORMA DE VOLVER A "TODAVIA NO DIJE COMO PAGA".
   *
   * La lista arranca vacía a propósito —el método se dice, no se hereda— pero
   * hasta acá ese estado era irrecuperable: tocado un método, los cuatro
   * botones quedaban encendiéndose entre ellos y no había ninguno que
   * apagara. Quien tocaba "Tarjeta" por error tenía que elegir otro, no
   * ninguno.
   *
   * Y el estado vacío no es decorativo: con él no se dibuja la casilla del
   * efectivo ni su vuelto, así que deshacer un toque devuelve el pie de la
   * orden a su alto corto en vez de dejar dos renglones puestos.
   *
   * Deseleccionar TIRA LOS MONTOS. Lo tecleado pertenecía al método que ya no
   * está elegido; guardarlo para el próximo sería reaparecer con un número que
   * nadie escribió ahora.
   * ──────────────────────────────────────────────────────────────────────────
   */
  const elegirSolo = (m: Metodo): void => {
    const yaEstaba = !mixto && metodos.length === 1 && metodos[0] === m;
    setMetodos(yaEstaba ? [] : [m]);
    setMixto(false);
    olvidarLosMontos();
  };

  /**
   * ESCRIBIR EN UNA CASILLA, Y COMPLETAR LAS DEMAS CON LO QUE FALTE.
   *
   * ──────────────────────────────────────────────────────────────────────────
   * EL RELLENO RAPIDO.
   *
   * Repartir a mano obliga a hacer la resta con el cliente enfrente: "cuatro
   * mil, mil en tarjeta… entonces tres mil en efectivo". Escrito un monto, los
   * métodos que nadie tocó se completan solos con lo que queda, en partes
   * iguales. Se pueden corregir después — es un relleno, no una decisión.
   *
   * Solo se pisan los que NADIE tecleó. Por eso existe `aMano`: sin esa lista,
   * completar la tercera casilla borraría lo que se puso en la primera.
   *
   * Y solo en mixto. Con un método solo no hay nada entre qué repartir, y el
   * efectivo tiene que poder recibir un billete más grande que la cuenta —que
   * es de donde sale el vuelto—.
   * ──────────────────────────────────────────────────────────────────────────
   */
  const escribir = (m: Metodo, texto: string): void => {
    // Una letra en un monto no es un monto. Se filtra al escribir en vez de
    // avisar después: acá no hay "después".
    const limpio = texto.replace(/[^\d]/g, '');
    const tecleados = aMano.includes(m) ? aMano : [...aMano, m];
    setAMano(tecleados);
    setError('');

    setMontos((antes) => {
      const conElNuevo = { ...antes, [m]: limpio };
      if (!mixto) return conElNuevo;

      const aCompletar = metodos.filter((otro) => !tecleados.includes(otro));
      if (aCompletar.length === 0) return conElNuevo;

      const puestoAMano = metodos
        .filter((otro) => tecleados.includes(otro))
        .reduce((suma, otro) => suma + (Number(conElNuevo[otro] ?? '') || 0), 0);

      // Si lo tecleado ya se pasó del total, el reparto da ceros y de avisarlo
      // se encarga `deMas`. Acá no se corrige a nadie lo que escribió.
      const repartido = repartirEnPartesIguales(total - puestoAMano, aCompletar.length);
      const completo = { ...conElNuevo };
      aCompletar.forEach((otro, i) => {
        completo[otro] = String(repartido[i] ?? 0);
      });
      return completo;
    });
  };

  const confirmarMixto = (elegidos: Metodo[]): void => {
    setEligiendo(false);
    if (elegidos.length === 0) return;
    /*
     * UN SOLO METODO ELEGIDO EN EL MODAL NO ES UN REPARTO. Salir de ahí con
     * "solo efectivo" tiene que dejar exactamente el cobro normal, no un mixto
     * de una parte con su casilla rotulada y su botón de volver a elegir.
     */
    if (elegidos.length === 1 && elegidos[0] !== undefined) {
      elegirSolo(elegidos[0]);
      return;
    }
    setMetodos(elegidos);
    setMixto(true);
    setMontos({});
    setAMano([]);
    setError('');
  };

  return (
    <div className="pago">
      {!habilitado ? (
        /*
         * CON EL CARRITO VACIO NO SE DIBUJA NADA de esto, y no es cosmético:
         * `total === 0` es verdad tanto con una cortesía del 100% como con un
         * carrito sin nada, y el mensaje de abajo diría que una orden que no
         * existe "queda registrada igual". El botón sí se queda, apagado, para
         * que el pie de la orden no cambie de alto al meter el primer producto.
         */
        null
      ) : total === 0 ? (
        /*
         * UNA CORTESIA DEL 100% SE COBRA IGUAL, con un pago de cero.
         *
         * `Σ pagos == total` sigue siendo exacto —0 == 0— y la orden queda
         * escrita como cualquier otra: con su número, su ticket y su línea en
         * los reportes. Sin el pago de cero el schema la rechaza ("una orden se
         * cobra al crearse") y la cortesía no se puede dar.
         */
        <p className="pago-cortesia">
          Esta orden es una cortesía: no hay nada que cobrar. Queda registrada igual.
        </p>
      ) : (
        <>
          {/*
           * LOS CUATRO SE VEN COMO BOTONES, ELEGIDOS O NO.
           *
           * Antes el no elegido iba en `fantasma` —sin borde y con el texto
           * tenue—, así que de los cuatro se veía UNO: los otros tres se leían
           * como rótulos apagados y no como algo que se pueda tocar. Es el
           * mismo error que "Para llevar" en el encabezado de la orden.
           *
           * Ahora los cuatro son `normal` y quien manda es `aria-pressed`, que
           * además es lo que un lector de pantalla necesita para decir
           * "presionado". El elegido se marca en el CSS con el borde de acento
           * y la barra de abajo — se distingue por MAS, no porque los otros
           * desaparezcan.
           */}
          <div className="pago-formas" role="group" aria-label="Cobrar con">
            {METODOS.map((m) => {
              const puesto = !mixto && metodos[0] === m.valor;
              return (
                <Boton
                  key={m.valor}
                  variante="normal"
                  ancho="completo"
                  aria-pressed={puesto}
                  disabled={!habilitado}
                  onClick={() => elegirSolo(m.valor)}
                >
                  {/* Icono ARRIBA del texto y no al lado: son cuatro botones en
                      una fila estrecha, y en línea el texto se partiría. El
                      `aria-hidden` es porque el icono repite lo que dice el
                      texto de abajo. */}
                  <span className="metodo-icono" aria-hidden="true">
                    <m.icono />
                  </span>
                  {m.texto}
                </Boton>
              );
            })}
            {/* MIXTO ES EL CUARTO BOTON Y NO UN ENLACE CHIQUITO ABAJO: repartir
                una cuenta pasa todos los días —"mil en efectivo y el resto con
                tarjeta"— y esconderlo es lo que obligaba a saber el truco de
                cambiar de pestaña a media carga.

                Tocarlo con el reparto ya puesto lo apaga, igual que los otros
                tres. Volver a abrir el modal para desmarcar todo sería pedir
                tres toques para deshacer uno. */}
            <Boton
              variante="normal"
              ancho="completo"
              aria-pressed={mixto}
              disabled={!habilitado}
              onClick={() => {
                if (!mixto) {
                  setEligiendo(true);
                  return;
                }
                setMetodos([]);
                setMixto(false);
                olvidarLosMontos();
              }}
            >
              <span className="metodo-icono" aria-hidden="true">
                <IconoMixto />
              </span>
              Mixto
            </Boton>
          </div>

          {conCasillas ? (
            <div className="pago-casillas">
              {repartidas.map((p, i) => {
                const Icono = iconoDe(p.metodo);
                return (
                  <div className="pago-casilla" key={p.metodo}>
                    {/* En un cobro de un solo método el nombre ya está en el
                        botón encendido de arriba: repetirlo acá sería decir
                        "Efectivo" dos veces en dos centímetros. */}
                    {mixto ? (
                      <span className="pago-casilla-que">
                        <span className="metodo-icono" aria-hidden="true">
                          <Icono />
                        </span>
                        {comoSeLlama(p.metodo)}
                      </span>
                    ) : null}

                    <Campo
                      /* Sin minuscular el nombre: "Monto en sinpe" está mal
                         escrito —SINPE es una sigla— y el lector de pantalla
                         necesita que cada casilla se llame distinto, así que
                         "Monto" a secas tres veces tampoco sirve. */
                      etiqueta={
                        mixto ? `Monto en ${comoSeLlama(p.metodo)}` : '¿Con cuánto paga?'
                      }
                      value={montos[p.metodo] ?? ''}
                      inputMode="numeric"
                      autoFocus={i === 0}
                      /*
                       * EL HUECO DICE QUE PASA SI NO SE ESCRIBE NADA, y eso
                       * cambia según el reparto: el método que se lleva el
                       * resto dice cuánto es, y los demás dicen que están en
                       * cero. Un placeholder genérico ("Monto") escondería que
                       * dejar dos casillas vacías deja una en cero.
                       */
                      placeholder={
                        !p.porElResto
                          ? 'Sin monto: ₡0'
                          : mixto
                            ? /* En un reparto, el que no trae monto se lleva lo
                                 que sobre de los otros — y eso se mueve mientras
                                 se teclea al lado. */
                              `El resto: ${formatearColones(p.aplicado)}`
                            : /* Con un solo método no hay "resto": lo que se
                                 cobra si nadie escribe nada es la cuenta justa,
                                 y decirlo así ahorra teclear la mitad de las
                                 veces. */
                              `Justo: ${formatearColones(p.aplicado)}`
                      }
                      onChange={(evento) => escribir(p.metodo, evento.target.value)}
                    />

                    {/* EL VUELTO, AL LADO DEL BILLETE QUE LO PRODUJO. Nace del
                        efectivo y de nada más, así que en tarjeta o SINPE no se
                        dibuja un cero que no puede cambiar. En efectivo se
                        queda aunque sea cero: un recuadro que aparece y
                        desaparece mueve todo lo de abajo justo mientras se
                        teclea. */}
                    {p.metodo === 'cash' ? (
                      <div className="pago-vuelto" data-hay={p.vuelto > 0 ? 'si' : 'no'}>
                        <span>Vuelto</span>
                        {/* Vuelto cero se dice en tenue: el recuadro se
                            queda quieto y el número no grita cuando no hay
                            nada que devolver. */}
                        <Cifra tamano={p.vuelto > 0 ? 'total' : 'tenue'}>
                          {formatearColones(p.vuelto)}
                        </Cifra>
                      </div>
                    ) : null}
                  </div>
                );
              })}

              {mixto ? (
                <Boton variante="fantasma" ancho="completo" onClick={() => setEligiendo(true)}>
                  Cambiar los métodos
                </Boton>
              ) : null}
            </div>
          ) : null}

          {/* LO QUE FALTA, SOLO CUANDO FALTA. En el cobro normal siempre cuadra
              —el método se lleva todo— así que un renglón permanente en cero
              sería ruido en el sitio más apretado de la pantalla. Cuando no
              cuadra es lo único que importa, y por eso aparece pegado al
              botón que no se va a poder tocar.

              Y NO ANTES DE ELEGIR METODO. Sin ninguno elegido falta la cuenta
              entera, y decir "Falta ₡9 300" debajo de un total que ya dice
              ₡9 300 es repetir el mismo número para no informar nada — con el
              agravante de gastar el renglón que esto acaba de ahorrar. Todavía
              no falta plata: falta decir cómo se paga. */}
          {falta > 0 && metodos.length > 0 ? (
            <div className="pago-falta">
              <span>Falta</span>
              <Cifra tamano="total">{formatearColones(falta)}</Cifra>
            </div>
          ) : null}

          {/* LO QUE SOBRA Y NO ES VUELTO, que es plata que no existe.
              ─────────────────────────────────────────────────────────────
              `falta` sola no alcanzaba. Con la cuenta ya tapada por un
              método, cualquier número en los otros daba `falta === 0` y
              "Cobrar" se encendía: un mixto de ₡4 000 con ₡12 222 en
              efectivo, ₡20 000 en tarjeta y ₡2 000 en SINPE se guardaba como
              un solo pago de ₡4 000 con tarjeta —los otros dos montos
              desaparecían— y encima pedía devolver ₡12 222 de un cajón donde
              no habían entrado.

              Se dice el número y no un "revisá los montos" a secas: quien
              cobra tiene que saber CUÁNTO le sobra para arreglarlo de una. */}
          {deMas > 0 ? (
            <div className="pago-falta">
              <span>Sobra, y no es vuelto</span>
              <Cifra tamano="total">{formatearColones(deMas)}</Cifra>
            </div>
          ) : null}
        </>
      )}

      {error === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{error}</span>
        </Estado>
      )}

      <Boton
        variante="acento"
        peso="principal"
        ancho="completo"
        /* LOS DOS EN CERO, no solo `falta`. Un cobro cuadra cuando lo
           aplicado da el total Y no hay nada tecleado de más: con la cuenta
           tapada por un método, cualquier número en los otros dejaba `falta`
           en cero y el botón encendido. */
        disabled={!habilitado || falta !== 0 || deMas !== 0 || ocupado}
        onClick={() => {
          setOcupado(true);
          setError('');
          void alCobrar(
            // El pago de cero de la cortesía: ver el bloque de arriba.
            total === 0 ? [{ method: 'cash', amount: 0 }] : pagos,
            vueltoTotal
          ).then((r) => {
            setOcupado(false);
            if (!r.ok) setError(r.motivo);
          });
        }}
      >
        {ocupado ? 'Cobrando…' : 'Cobrar'}
      </Boton>

      {/*
       * ABRIR LA CUENTA: la otra salida de esta orden.
       *
       * ──────────────────────────────────────────────────────────────────────
       * DEBAJO DE COBRAR Y EN FANTASMA, no al lado y en igualdad.
       *
       * De cien órdenes del día, noventa y pico se cobran y punto. Dos botones
       * del mismo peso obligarían a ELEGIR cien veces por día entre uno que se
       * usa siempre y otro que casi nunca — y el precio de equivocarse no es
       * simétrico: abrir una cuenta sin querer manda a la cocina una orden que
       * nadie pagó, y eso solo se descubre al cerrar la caja.
       * ──────────────────────────────────────────────────────────────────────
       *
       * Con el carrito vacío no se dibuja, igual que el resto: no hay orden
       * que abrir.
       *
       * ──────────────────────────────────────────────────────────────────────
       * O ESTA, O NO ESTA. No hay botón apagado con su explicación debajo.
       *
       * Antes, sin nombre, el botón se quedaba gris y debajo aparecía "Escribí
       * el nombre del cliente para poder abrirle una cuenta". Dos renglones
       * permanentes —un control muerto y una frase de instrucciones— en el pie
       * de la pantalla que más se usa, y para una salida que se toma en una de
       * cada muchas órdenes.
       *
       * Quién puede abrir cuenta lo decide QUIEN USA este panel: el mostrador
       * pasa `alAbrirCuenta` solo cuando la orden tiene nombre. Acá adentro la
       * regla no se conoce, y está bien que no se conozca — este panel cobra,
       * no sabe qué hace falta para fiar.
       *
       * Lo que se pierde es que la regla se lea sola, y lo que la sostiene en
       * su lugar es el campo del nombre, que está tres renglones más arriba: se
       * escribe el nombre y el botón aparece, que es la relación que la frase
       * intentaba explicar con palabras.
       * ──────────────────────────────────────────────────────────────────────
       */}
      {alAbrirCuenta === undefined || !habilitado ? null : (
        <>
          <Boton
            variante="fantasma"
            ancho="completo"
            disabled={ocupado}
            onClick={() => setAbriendoCuenta(true)}
          >
            Abrir cuenta
          </Boton>

          {!abriendoCuenta ? null : (
            <Confirmacion
              titulo={
                nombreDeLaCuenta === undefined || nombreDeLaCuenta === ''
                  ? '¿Abrir la cuenta?'
                  : `¿Abrir la cuenta de ${nombreDeLaCuenta}?`
              }
              ayuda="La comida sale para la cocina y la orden queda sin cobrar. Se cobra después, en Órdenes."
              resumen={[
                { que: 'Queda sin cobrar', cuanto: formatearColones(total), destacado: true }
              ]}
              queHace="Abrir la cuenta"
              /* `acento` y no `peligro`: abrir una cuenta no saca nada de
                 ningún lado, es una de las dos salidas normales de una orden.
                 El rojo acá diría "esto está mal" sobre algo que se hace todos
                 los días. */
              tono="acento"
              alCerrar={() => setAbriendoCuenta(false)}
              alConfirmar={() => {
                setAbriendoCuenta(false);
                setOcupado(true);
                setError('');
                void alAbrirCuenta().then((r) => {
                  setOcupado(false);
                  if (!r.ok) setError(r.motivo);
                });
              }}
            />
          )}
        </>
      )}

      {eligiendo ? (
        <ElegirLosMetodos
          puestos={mixto ? metodos : []}
          alCerrar={() => setEligiendo(false)}
          alConfirmar={confirmarMixto}
        />
      ) : null}
    </div>
  );
}

/**
 * CON QUE SE PAGA, cuando se paga con más de una cosa.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ES UN MODAL Y NO LLEVA CRISTAL.
 *
 * El cristal es del cromo (DESIGN_RULES, y lo cuida `check-diseno`): lo dibuja
 * el shell y nadie más. Un modal de una vista se separa del fondo con un velo
 * y un `<Panel nivel="elevada">`, que es exactamente para lo que existe el
 * nivel elevado. De paso el presupuesto de blur se queda en uno.
 *
 * TAMPOCO CUBRE LA VENTANA: cubre la columna de la orden. `position: fixed`
 * en una vista lo rechaza `check-shells` —posicionarse contra la ventana es
 * cromo— y buscándole la vuelta resultó ser mejor: la pregunta es de esta
 * orden, no de la aplicación, y el catálogo de al lado se sigue viendo.
 *
 * Y ES UN MODAL Y NO UNA FILA MAS EN EL PANEL porque la pregunta es de otro
 * momento: primero se decide CON QUE se paga y recién después CUANTO por cada
 * lado. Mezclar las dos en la misma columna angosta fue lo que hizo que el
 * reparto viejo se descubriera de casualidad.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Se eligen los métodos, no los montos: los montos se teclean después, en el
 * panel, donde el total está a la vista.
 */
function ElegirLosMetodos({
  puestos,
  alCerrar,
  alConfirmar
}: {
  puestos: readonly Metodo[];
  alCerrar: () => void;
  alConfirmar: (elegidos: Metodo[]) => void;
}) {
  const [elegidos, setElegidos] = useState<Metodo[]>([...puestos]);

  // Escape cierra. Es lo que espera cualquiera que abrió algo por error, y sin
  // esto la única salida es apuntarle al botón de cancelar.
  useEffect(() => {
    const alTeclear = (evento: KeyboardEvent): void => {
      if (evento.key === 'Escape') alCerrar();
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [alCerrar]);

  const alternar = (m: Metodo): void => {
    setElegidos((antes) =>
      antes.includes(m)
        ? antes.filter((x) => x !== m)
        : /* SE GUARDA EL ORDEN DEL MOSTRADOR y no el orden en que se tocaron:
             las casillas de después salen siempre en el mismo orden, y una
             lista que se reordena sola es una lista que hay que volver a leer
             cada vez. */
          METODOS.filter((x) => x.valor === m || antes.includes(x.valor)).map((x) => x.valor)
    );
  };

  return (
    <div className="pago-modal" role="dialog" aria-modal="true" aria-label="Con qué se paga">
      {/* El velo cierra al tocarlo: en una pantalla táctil es el gesto de
          "salir de acá" que no obliga a buscar un botón. */}
      <button type="button" className="pago-modal-velo" aria-label="Cerrar" onClick={alCerrar} />

      <Panel nivel="elevada">
        <div className="pago-modal-cuerpo">
          <h3>¿Con qué paga?</h3>
          <p className="pago-modal-ayuda">
            Marcá todas las formas que va a usar. Los montos se ponen después.
          </p>

          <div className="pago-modal-opciones">
            {METODOS.map((m) => {
              const puesto = elegidos.includes(m.valor);
              return (
                <Boton
                  key={m.valor}
                  variante={puesto ? 'normal' : 'fantasma'}
                  ancho="completo"
                  aria-pressed={puesto}
                  onClick={() => alternar(m.valor)}
                >
                  <span className="metodo-icono" aria-hidden="true">
                    <m.icono />
                  </span>
                  {m.texto}
                </Boton>
              );
            })}
          </div>

          <div className="pago-modal-acciones">
            <Boton variante="fantasma" onClick={alCerrar}>
              Cancelar
            </Boton>
            {/* Sin nada marcado no hay nada que confirmar. Apagado y no
                escondido: el botón tiene que estar donde va a estar. */}
            <Boton
              variante="acento"
              peso="principal"
              disabled={elegidos.length === 0}
              onClick={() => alConfirmar(elegidos)}
            >
              {elegidos.length === 0
                ? 'Elegí al menos una'
                : elegidos.length === 1
                  ? 'Usar esta forma'
                  : `Repartir entre ${String(elegidos.length)}`}
            </Boton>
          </div>
        </div>
      </Panel>
    </div>
  );
}
