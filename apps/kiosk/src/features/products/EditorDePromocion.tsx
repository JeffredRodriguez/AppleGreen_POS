import { useState } from 'react';
import { Boton, Campo, Estado, Panel } from '@agk/ui-glass';
import {
  arranqueDelDia,
  cierreDelDia,
  diaCalendarioDe,
  estaEnElMenu,
  seMuestraLaCategoria
} from '@agk/core';
import type { Categoria, Producto, Promocion, PromotionRule, Scope } from '@agk/core';
import {
  COMBINACIONES,
  DIAS_DE_LA_SEMANA,
  TIPOS_DE_PROMO,
  comoSeLlaman,
  explicarLaRegla,
  explicarLaVigencia,
  loQueFalta,
  reglaEnBlanco,
  sinLimites,
  tieneLimites
} from './promociones.js';

/**
 * CONFIGURAR UNA PROMOCION.
 *
 * Es la pantalla que justifica que el motor sea una unión cerrada de cuatro
 * tipos y no un motor de reglas genérico (README 5.16): **el dueño no va a
 * escribir JSON**, necesita una pantalla, y una pantalla solo puede ofrecer lo
 * que sabe dibujar.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ARRIBA DE TODO, LA FRASE.
 *
 * Antes que cualquier campo, la promo se lee: "Lleve 2, pague 1 en Batido
 * verde, los martes de 14:00 a 17:00". Se rearma con cada toque.
 *
 * No es decoración. Configurar una promo es la única cosa de toda la app donde
 * alguien puede equivocarse **sin enterarse nunca**: un producto con el precio
 * mal se ve al cobrarlo, un 2x1 con el producto equivocado regala plata en
 * silencio hasta que alguien cuadre el mes. La frase es el lugar donde ese
 * error se ve antes de guardarlo.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ────────────────────────────────────────────────────────────────────────────
 * Y DEBAJO, LO MENOS POSIBLE.
 *
 * La primera versión mostraba doce controles a la vez: los dos números de un
 * 2x1, siete días, dos horas, dos fechas, dos formas de combinar y un número de
 * orden. Todos servían y casi ninguno hacía falta para la promo que el negocio
 * configura de verdad —"20% en bebidas"—, y una pantalla donde todo está
 * siempre abierto no dice qué es lo importante.
 *
 * Tres cosas cambian eso, y ninguna esconde nada que ya esté puesto:
 *
 *   1. LAS COMBINACIONES TIENEN NOMBRE. Se toca "2x1" en vez de escribir un 2
 *      en "se llevan" y un 1 en "se regalan". Los dos números siguen ahí, en
 *      "Otra", para lo que no tiene nombre.
 *
 *   2. "CUÁNDO" EMPIEZA CERRADO EN "SIEMPRE", que es lo que es la mayoría de
 *      las promos. Se abre entero —días, horas y fechas— al elegir "Solo a
 *      veces", y se abre SOLO si la promo ya tenía algún límite puesto, porque
 *      esconderle a alguien lo que configuró es peor que mostrarle de más.
 *
 *   3. EL ORDEN SE FUE. Era un número —"el 1 se evalúa primero"— para desempatar
 *      entre dos promos que no se juntan, que es un caso que casi no ocurre y
 *      que nadie puede predecir leyendo un formulario. Ahora todas pesan igual y
 *      el desempate es la fecha de creación: `PESO_DE_UNA_PROMO` en core lo
 *      explica entero.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * No sabe de IPC: recibe listas y devuelve la promo. La misma costura que los
 * otros dos editores de esta rebanada.
 */

export interface EditorDePromocionProps {
  promocion: Promocion;
  esNueva: boolean;
  productos: readonly Producto[];
  categorias: readonly Categoria[];
  aviso?: string;
  alGuardar: (promocion: Promocion) => void;
  alCancelar: () => void;
}

export function EditorDePromocion({
  promocion,
  esNueva,
  productos,
  categorias,
  aviso = '',
  alGuardar,
  alCancelar
}: EditorDePromocionProps) {
  const [borrador, setBorrador] = useState<Promocion>(promocion);
  const [tocado, setTocado] = useState(false);

  /**
   * Si la sección de "cuándo" está abierta. Arranca abierta solo si la promo ya
   * traía algún límite: al editar una promo de los martes, cerrarla dejaría los
   * martes puestos y sin ninguna forma de verlos.
   */
  const [conLimites, setConLimites] = useState(tieneLimites(promocion));

  const como = comoSeLlaman(productos, categorias);
  const falta = loQueFalta(borrador);
  const frase = explicarLaRegla(borrador.regla, como);

  const cambiar = (parte: Partial<Promocion>): void => {
    setTocado(true);
    setBorrador((b) => ({ ...b, ...parte }));
  };
  const cambiarRegla = (regla: PromotionRule): void => cambiar({ regla });

  /**
   * UNA HORA VACIA SE BORRA, no se guarda en `undefined`.
   *
   * `exactOptionalPropertyTypes` esta puesto, y ademas las dos cosas no
   * significan lo mismo aguas abajo: `columnasDePromocion` escribe `null` si la
   * propiedad no esta, y una propiedad presente con `undefined` sobrevive a un
   * `JSON.stringify` como si nada.
   */
  const cambiarHora = (campo: 'horaDesde' | 'horaHasta', valor: string): void => {
    setTocado(true);
    setBorrador((b) => {
      const copia: Promocion = { ...b };
      if (valor === '') delete copia[campo];
      else copia[campo] = valor;
      return copia;
    });
  };

  /**
   * LAS FECHAS: SE ELIGE UN DIA Y SE GUARDA UN INSTANTE.
   *
   * El calendario devuelve '2026-09-30' y `estaVigente` compara instantes, así
   * que guardar el texto tal cual lo dejaría en medianoche **UTC** — las 6 de
   * la tarde del 29 en Bagaces. La promo "hasta el 30" se apagaría media tarde
   * antes, sin ningún error a la vista. `arranqueDelDia` y `cierreDelDia` son
   * la conversión, y viven en `@agk/core/time` junto al resto de la zona
   * horaria del negocio.
   *
   * La de inicio agarra el primer milisegundo del día y la de fin el último:
   * las dos fechas que se eligen están ADENTRO de la vigencia, que es lo que
   * cualquiera entiende al leer "del 10 al 30".
   */
  const cambiarFecha = (campo: 'desde' | 'hasta', dia: string): void => {
    setTocado(true);
    setBorrador((b) => {
      const copia: Promocion = { ...b };
      if (dia === '') delete copia[campo];
      else copia[campo] = campo === 'desde' ? arranqueDelDia(dia) : cierreDelDia(dia);
      return copia;
    });
  };

  /**
   * VOLVER A "SIEMPRE" BORRA LOS LIMITES, no los esconde.
   *
   * Una promo que en la pantalla dice "siempre" y por dentro guarda "solo los
   * martes" aplicaría los martes. Es la clase de error que esta pantalla existe
   * para no cometer, así que el estado y el dato se cambian juntos.
   */
  const siempre = (): void => {
    setConLimites(false);
    setTocado(true);
    setBorrador(sinLimites);
  };

  const delMenu = productos.filter(estaEnElMenu);
  const visibles = categorias.filter(seMuestraLaCategoria);

  return (
    <div className="promo-editor">
      <Panel>
        <section className="promo-forma">
          <header className="promo-titulo">
            <h1>{esNueva ? 'Nueva promoción' : 'Editar la promoción'}</h1>
          </header>

          {/* LA PROMO LEIDA, en su propia ficha y no como un renglón suelto
              debajo del título. Se rearma con cada toque, y ahora dice las dos
              mitades: qué le hace a la cuenta y cuándo. La segunda es la que
              contesta "configuré el 2x1 y no funciona". */}
          <div className="promo-lectura">
            <span className="promo-lectura-etiqueta">Así va a quedar</span>
            <p className="promo-frase">{frase}</p>
            <p className="promo-cuando">{explicarLaVigencia(borrador)}</p>
          </div>

          <Campo
            etiqueta="¿Cómo se llama?"
            value={borrador.nombre}
            maxLength={60}
            placeholder="2x1 en batidos"
            onChange={(e) => cambiar({ nombre: e.target.value })}
          />

          {/* --- Qué hace ------------------------------------------------- */}
          <fieldset className="promo-grupo">
            <legend>Qué hace</legend>
            <div className="promo-tipos">
              {TIPOS_DE_PROMO.map((t) => (
                <button
                  key={t.kind}
                  type="button"
                  className="promo-tipo"
                  data-puesto={borrador.regla.kind === t.kind ? 'si' : 'no'}
                  aria-pressed={borrador.regla.kind === t.kind}
                  onClick={() => cambiarRegla(reglaEnBlanco(t.kind))}
                >
                  <span className="promo-tipo-nombre">{t.texto}</span>
                  <span className="promo-tipo-ejemplo">{t.ejemplo}</span>
                </button>
              ))}
            </div>

            <CamposDeLaRegla
              key={borrador.regla.kind}
              regla={borrador.regla}
              productos={delMenu}
              categorias={visibles}
              alCambiar={cambiarRegla}
            />
          </fieldset>

          {/* --- Cuándo --------------------------------------------------- */}
          <fieldset className="promo-grupo">
            <legend>Cuándo aplica</legend>
            <div className="promo-combina">
              <Boton
                variante={conLimites ? 'fantasma' : 'normal'}
                aria-pressed={!conLimites}
                onClick={siempre}
              >
                Siempre
              </Boton>
              <Boton
                variante={conLimites ? 'normal' : 'fantasma'}
                aria-pressed={conLimites}
                onClick={() => setConLimites(true)}
              >
                Solo a veces
              </Boton>
            </div>

            {!conLimites ? (
              <p className="promo-ayuda">
                Mientras esté encendida se aplica todos los días, a toda hora.
              </p>
            ) : (
              <div className="promo-limites">
                {/*
                  NINGUN DIA ELEGIDO SIGNIFICA TODOS LOS DIAS, y se dice con
                  esas palabras. Sin el texto, un dueño que quiere "todos los
                  días" no sabe si tiene que marcar los siete o ninguno, y
                  marcar los siete produce exactamente el mismo resultado por un
                  camino más largo.
                */}
                <p className="promo-ayuda">
                  {borrador.dias.length === 0
                    ? 'Sin días marcados aplica todos los días.'
                    : 'Solo los días marcados.'}
                </p>
                <div className="promo-dias">
                  {DIAS_DE_LA_SEMANA.map((d) => (
                    <Boton
                      key={d.valor}
                      variante={borrador.dias.includes(d.valor) ? 'normal' : 'fantasma'}
                      aria-pressed={borrador.dias.includes(d.valor)}
                      onClick={() =>
                        cambiar({
                          dias: borrador.dias.includes(d.valor)
                            ? borrador.dias.filter((x) => x !== d.valor)
                            : [...borrador.dias, d.valor]
                        })
                      }
                    >
                      {d.corto}
                    </Boton>
                  ))}
                </div>

                <div className="promo-horas">
                  <Campo
                    etiqueta="De qué hora (opcional)"
                    type="time"
                    value={borrador.horaDesde ?? ''}
                    onChange={(e) => cambiarHora('horaDesde', e.target.value)}
                  />
                  <Campo
                    etiqueta="A qué hora (opcional)"
                    type="time"
                    value={borrador.horaHasta ?? ''}
                    onChange={(e) => cambiarHora('horaHasta', e.target.value)}
                  />
                </div>

                {/*
                  LAS FECHAS, que hasta hoy no tenían dónde escribirse.

                  Las columnas existían, el evaluador las respetaba y la lista
                  ya sabía imprimirlas —"hasta el 30/09/2026"— pero ninguna
                  pantalla las llenaba: una promo de temporada había que
                  acordarse de apagarla a mano. Es el mismo caso de los tres
                  cables sin interruptor del README 5.23.
                */}
                <p className="promo-ayuda">Sin fechas, la promoción no se vence.</p>
                <div className="promo-horas">
                  <Campo
                    etiqueta="Desde el día (opcional)"
                    type="date"
                    value={diaCalendarioDe(borrador.desde ?? '')}
                    onChange={(e) => cambiarFecha('desde', e.target.value)}
                  />
                  <Campo
                    etiqueta="Hasta el día (opcional)"
                    type="date"
                    value={diaCalendarioDe(borrador.hasta ?? '')}
                    onChange={(e) => cambiarFecha('hasta', e.target.value)}
                  />
                </div>
              </div>
            )}
          </fieldset>

          {/* --- Si hay otra promoción ------------------------------------ */}
          <fieldset className="promo-grupo">
            <legend>Si hay otra promoción</legend>
            <div className="promo-combina">
              <Boton
                variante={borrador.apilable ? 'normal' : 'fantasma'}
                aria-pressed={borrador.apilable}
                onClick={() => cambiar({ apilable: true })}
              >
                Se junta con otras
              </Boton>
              <Boton
                variante={borrador.apilable ? 'fantasma' : 'normal'}
                aria-pressed={!borrador.apilable}
                onClick={() => cambiar({ apilable: false })}
              >
                Va sola
              </Boton>
            </div>
            {/* LA CONSECUENCIA, DICHA. "Va sola" no explica que la que entra
                se lleva la orden entera, y esa es justamente la diferencia
                entre las dos. */}
            <p className="promo-ayuda">
              {borrador.apilable
                ? 'Se suma a las demás: una misma orden puede llevar esta y otra.'
                : 'Si esta entra, ninguna otra se aplica en esa orden.'}
            </p>
          </fieldset>

          {aviso === '' ? null : (
            <Estado forma="barra" tono="error">
              <span>{aviso}</span>
            </Estado>
          )}

          <div className="promo-acciones">
            <Boton variante="fantasma" onClick={alCancelar}>
              Cancelar
            </Boton>
            <Boton
              variante="acento"
              peso="principal"
              disabled={falta !== null}
              onClick={() => alGuardar({ ...borrador, nombre: borrador.nombre.trim() })}
            >
              {/* Lo que falta se dice EN el botón, como en los otros editores:
                  un botón apagado sin motivo es un callejón sin salida. */}
              {falta !== null && tocado ? falta : falta !== null ? 'Falta completarla' : 'Guardar'}
            </Boton>
          </div>
        </section>
      </Panel>
    </div>
  );
}

/* ==========================================================================
   LOS CAMPOS DE CADA TIPO.
   ========================================================================== */

function CamposDeLaRegla({
  regla,
  productos,
  categorias,
  alCambiar
}: {
  regla: PromotionRule;
  productos: readonly Producto[];
  categorias: readonly Categoria[];
  alCambiar: (regla: PromotionRule) => void;
}) {
  if (regla.kind === 'buy_x_get_y') {
    return <CamposDelLleve regla={regla} productos={productos} alCambiar={alCambiar} />;
  }

  if (regla.kind === 'combo_price') {
    return (
      <div className="promo-campos">
        <Campo
          etiqueta="Precio del combo (₡)"
          inputMode="numeric"
          maxLength={7}
          value={String(regla.price)}
          onChange={(e) => alCambiar({ ...regla, price: soloDigitos(e.target.value, 0) })}
        />
        <Eleccion
          etiqueta="Qué lleva el combo"
          opciones={productos.map((p) => ({ id: p.id, nombre: p.nombre }))}
          puestos={regla.productIds}
          alCambiar={(ids) => alCambiar({ ...regla, productIds: ids })}
        />
      </div>
    );
  }

  const cuanto =
    regla.kind === 'percent_off'
      ? { etiqueta: 'Cuánto se rebaja (%)', valor: regla.percent, max: 3 }
      : { etiqueta: 'Cuánto se descuenta (₡)', valor: regla.amount, max: 7 };

  return (
    <div className="promo-campos">
      <Campo
        etiqueta={cuanto.etiqueta}
        inputMode="numeric"
        maxLength={cuanto.max}
        value={String(cuanto.valor)}
        onChange={(e) => {
          const n = soloDigitos(e.target.value, 0);
          alCambiar(
            regla.kind === 'percent_off'
              ? { ...regla, percent: Math.min(100, n) }
              : { ...regla, amount: n }
          );
        }}
      />
      <AlcanceDeLaRegla
        scope={regla.scope}
        productos={productos}
        categorias={categorias}
        alCambiar={(scope) => alCambiar({ ...regla, scope })}
      />
    </div>
  );
}

/**
 * EL "LLEVE VARIOS, PAGUE MENOS", ELEGIDO POR SU NOMBRE.
 *
 * "2x1" es lo que dice el rótulo del mostrador y lo que la gente pide; "se
 * llevan 2, se regalan 1" es la misma cosa traducida a dos campos numéricos que
 * hay que llenar en el orden correcto. Los números siguen estando —hay negocios
 * con un 6x5— pero detrás de "Otra", que es donde va lo que casi nadie usa.
 */
function CamposDelLleve({
  regla,
  productos,
  alCambiar
}: {
  regla: Extract<PromotionRule, { kind: 'buy_x_get_y' }>;
  productos: readonly Producto[];
  alCambiar: (regla: PromotionRule) => void;
}) {
  const cual = COMBINACIONES.find(
    (c) => c.buyQty === regla.buyQty && c.freeQty === regla.freeQty
  );
  // A mano si lo que hay puesto no tiene nombre. Al editar un 6x5 la pantalla
  // abre con los números a la vista, que es donde está el dato.
  const [aMano, setAMano] = useState(cual === undefined);

  return (
    <div className="promo-campos">
      <div className="promo-eleccion">
        <span className="promo-eleccion-etiqueta">Qué combinación</span>
        <div className="promo-pastillas">
          {COMBINACIONES.map((c) => {
            const puesta = !aMano && cual?.texto === c.texto;
            return (
              <Boton
                key={c.texto}
                variante={puesta ? 'normal' : 'fantasma'}
                aria-pressed={puesta}
                onClick={() => {
                  setAMano(false);
                  alCambiar({ ...regla, buyQty: c.buyQty, freeQty: c.freeQty });
                }}
              >
                {c.texto}
              </Boton>
            );
          })}
          <Boton variante={aMano ? 'normal' : 'fantasma'} aria-pressed={aMano} onClick={() => setAMano(true)}>
            Otra
          </Boton>
        </div>
      </div>

      {!aMano ? null : (
        <div className="promo-numeros">
          <Campo
            etiqueta="Se llevan"
            inputMode="numeric"
            maxLength={2}
            value={String(regla.buyQty)}
            onChange={(e) => alCambiar({ ...regla, buyQty: soloDigitos(e.target.value, 2) })}
          />
          <Campo
            etiqueta="Se regalan"
            inputMode="numeric"
            maxLength={2}
            value={String(regla.freeQty)}
            onChange={(e) => alCambiar({ ...regla, freeQty: soloDigitos(e.target.value, 1) })}
          />
        </div>
      )}

      <Eleccion
        etiqueta="Sobre qué productos"
        opciones={productos.map((p) => ({ id: p.id, nombre: p.nombre }))}
        puestos={regla.productIds}
        alCambiar={(ids) => alCambiar({ ...regla, productIds: ids })}
      />
    </div>
  );
}

const ALCANCES: readonly { on: Scope['on']; texto: string }[] = [
  { on: 'order', texto: 'Toda la orden' },
  { on: 'categories', texto: 'Unas categorías' },
  { on: 'products', texto: 'Unos productos' }
];

function AlcanceDeLaRegla({
  scope,
  productos,
  categorias,
  alCambiar
}: {
  scope: Scope;
  productos: readonly Producto[];
  categorias: readonly Categoria[];
  alCambiar: (scope: Scope) => void;
}) {
  return (
    <div className="promo-alcance">
      <div className="promo-alcance-tipos">
        {ALCANCES.map((a) => (
          <Boton
            key={a.on}
            variante={scope.on === a.on ? 'normal' : 'fantasma'}
            aria-pressed={scope.on === a.on}
            onClick={() =>
              alCambiar(a.on === 'order' ? { on: 'order' } : { on: a.on, ids: [] })
            }
          >
            {a.texto}
          </Boton>
        ))}
      </div>

      {scope.on === 'order' ? null : (
        <Eleccion
          etiqueta={scope.on === 'products' ? 'Cuáles productos' : 'Cuáles categorías'}
          opciones={(scope.on === 'products' ? productos : categorias).map((x) => ({
            id: x.id,
            nombre: x.nombre
          }))}
          puestos={scope.ids}
          alCambiar={(ids) => alCambiar({ on: scope.on, ids })}
        />
      )}
    </div>
  );
}

/**
 * ELEGIR VARIOS DE UNA LISTA.
 *
 * Pastillas y no un `<select multiple>`: con un select hay que saber que se
 * mantiene Ctrl, y en una pantalla táctil directamente no se puede. Acá cada
 * cosa es un botón que se prende y se apaga.
 */
function Eleccion({
  etiqueta,
  opciones,
  puestos,
  alCambiar
}: {
  etiqueta: string;
  opciones: readonly { id: string; nombre: string }[];
  puestos: readonly string[];
  alCambiar: (ids: string[]) => void;
}) {
  return (
    <div className="promo-eleccion">
      <span className="promo-eleccion-etiqueta">{etiqueta}</span>
      {opciones.length === 0 ? (
        <p className="promo-ayuda">No hay nada en el menú todavía.</p>
      ) : (
        <div className="promo-pastillas">
          {opciones.map((o) => {
            const puesto = puestos.includes(o.id);
            return (
              <Boton
                key={o.id}
                variante={puesto ? 'normal' : 'fantasma'}
                aria-pressed={puesto}
                onClick={() =>
                  alCambiar(
                    puesto ? puestos.filter((x) => x !== o.id) : [...puestos, o.id]
                  )
                }
              >
                {o.nombre}
              </Boton>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Solo dígitos, y un piso: un campo vacío vale el mínimo, no `NaN`. */
const soloDigitos = (texto: string, piso: number): number => {
  const limpio = texto.replace(/[^\d]/g, '');
  return limpio === '' ? piso : Number(limpio);
};
