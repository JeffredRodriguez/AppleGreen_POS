import { useState } from 'react';
import { Boton, Campo, Estado } from '@agk/ui-glass';
import { formatearColones } from '@agk/core';
import type { DiscountReason } from '@agk/core';
import { Dialogo } from '../../shared/ui/index.js';
import { IconoEtiqueta } from './iconos.js';
import { descuentoDe2x1, lineasCon2x1, montoDelDescuento, totalDeLaLinea } from './carrito.js';
import type { Carrito, DescuentoAAplicar } from './carrito.js';

/**
 * EL DESCUENTO, EN UN TOQUE.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LA VERSION ANTERIOR PEDIA CUATRO DECISIONES PARA HACER UN 2x1.
 *
 * Tipo (monto o porcentaje), valor, motivo y sobre que — y el valor del 2x1
 * habia que sacarlo a mano: el precio de la unidad por cuantos pares hay en la
 * linea. Cuatro campos y una cuenta mental, con gente esperando en el
 * mostrador. Nadie lo iba a usar bien.
 *
 * Aca cada boton es un descuento entero, con SU MONTO YA CALCULADO ESCRITO
 * ENCIMA. Se ve lo que va a pasar antes de tocar, que es la diferencia entre
 * una pantalla que se entiende y una que hay que aprenderse.
 *
 * Y EL MOTIVO SALE DEL BOTON, no de un desplegable. El motivo es lo que hace
 * contable un descuento (README 7), y un desplegable con cuatro opciones se
 * queda en la primera todo el dia: tocar "Cortesía" YA dice que fue una
 * cortesia. Solo el camino a mano —el que no es ninguno de los casos
 * frecuentes— pregunta el motivo, porque ahi de verdad no se puede deducir.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ────────────────────────────────────────────────────────────────────────────
 * Y AHORA PREGUNTA EN UN DIALOGO, NO EN MEDIO DE LA ORDEN.
 *
 * Lo que estaba mal no eran los botones: era DONDE se abrian. Un boton de
 * ancho completo entre el nombre del cliente y el total —del mismo tamaño que
 * "Cobrar"— para algo que pasa en una de cada muchas ordenes; y al tocarlo,
 * cinco filas mas que empujaban el total y el cobro fuera de la vista. La
 * pregunta "¿cuanto le descuento?" se comia la pantalla donde se estaba
 * haciendo otra cosa.
 *
 * Cerrado es ahora una etiqueta chica pegada al subtotal, que es donde se mira
 * cuando se piensa en descontar. Abierto es un dialogo: tapa la orden mientras
 * se decide y la devuelve intacta al cerrar. Nada se mueve de sitio.
 * ────────────────────────────────────────────────────────────────────────────
 */

/** Los motivos son cerrados: con texto libre, "promo" y "promoción" son dos. */
const MOTIVOS: { valor: DiscountReason; texto: string }[] = [
  { valor: 'promo', texto: 'Promoción' },
  { valor: 'cortesia', texto: 'Cortesía' },
  { valor: '2x1', texto: '2x1' },
  { valor: 'ajuste', texto: 'Ajuste' }
];

/** Los porcentajes que se usan de verdad. Cualquier otro va por "Otro monto". */
const PORCENTAJES = [10, 25, 50];

export interface DescuentoProps {
  carrito: Carrito;
  /** Devuelve el motivo del rechazo, o `null` si se aplico. */
  alAplicar: (que: DescuentoAAplicar) => string | null;
}

export function Descuento({ carrito, alAplicar }: DescuentoProps) {
  const [abierto, setAbierto] = useState(false);
  const [sobre, setSobre] = useState('');
  const [aMano, setAMano] = useState(false);
  const [valor, setValor] = useState('');
  const [motivo, setMotivo] = useState<DiscountReason>('ajuste');
  const [aviso, setAviso] = useState('');

  const cerrar = (): void => {
    setAbierto(false);
    setAMano(false);
    setValor('');
    setSobre('');
    setAviso('');
  };

  /*
   * CON LA ORDEN VACIA NO SE DIBUJA NADA. Antes era un boton de ancho completo
   * apagado: un control muerto ocupando un renglon del panel mas apretado,
   * para decir algo que la orden vacia ya dice sola.
   */
  if (carrito.lineas.length === 0) return null;

  /* EL ATAJO SE DIBUJA SIEMPRE, tambien con el dialogo abierto. Sacarlo del
     arbol mientras se pregunta correria una fila la orden que esta debajo del
     velo, y al cerrar todo volveria a saltar. El dialogo tapa; no reemplaza.

     Y YA NO TRAE SU PROPIO ENVOLTORIO. Desde que la nota de la orden vive al
     lado, la fila que los alinea es de los DOS y la pone el mostrador; si cada
     uno trajera el suyo, quedarian en dos renglones distintos el dia que el
     otro no se dibuje. */
  const atajo = (
    <button
      type="button"
      className="carrito-atajo"
      aria-expanded={abierto}
      onClick={() => setAbierto(true)}
    >
      <span className="carrito-atajo-icono" aria-hidden="true">
        <IconoEtiqueta />
      </span>
      Descuento
    </button>
  );

  if (!abierto) return atajo;

  const enLinea = sobre === '' ? undefined : sobre;
  const aplicar = (que: DescuentoAAplicar): void => {
    const problema = alAplicar(que);
    if (problema === null) cerrar();
    else setAviso(problema);
  };

  /*
   * EL 2x1 NECESITA UNA LINEA. "Dos por uno de toda la orden" no significa
   * nada: lo que se regala es una unidad de algo concreto. Con una sola linea
   * que tenga par no hace falta preguntar; con varias, si.
   */
  const candidatas = lineasCon2x1(carrito);
  const lineaDel2x1 =
    enLinea !== undefined && candidatas.some((l) => l.id === enLinea)
      ? enLinea
      : candidatas.length === 1
        ? candidatas[0]?.id
        : undefined;
  const el2x1 = lineaDel2x1 === undefined ? null : descuentoDe2x1(carrito, lineaDel2x1);

  const cuanto = (que: DescuentoAAplicar): number => montoDelDescuento(carrito, que);
  const porcentaje = (value: number, reason: DiscountReason): DescuentoAAplicar => ({
    ...(enLinea === undefined ? {} : { lineaId: enLinea }),
    kind: 'percent',
    value,
    reason
  });

  const escrito = Number(valor.replace(/[^\d]/g, ''));

  const elAviso =
    aviso === '' ? null : (
      <Estado forma="barra" tono="error">
        <span>{aviso}</span>
      </Estado>
    );

  /* A MANO ES OTRA PREGUNTA, ASI QUE ES OTRO DIALOGO. Mezclar el monto libre
     con los atajos fue lo que hacia que la version vieja se leyera como un
     formulario: seis controles a la vez para elegir uno. */
  if (aMano) {
    return (
      <>
        {atajo}
        <Dialogo
          titulo="Otro monto"
          ayuda="Se descuenta tal cual, en colones."
          alCerrar={cerrar}
          acciones={
            <>
              <Boton variante="fantasma" onClick={() => setAMano(false)}>
                Volver
              </Boton>
              <Boton
                variante="acento"
                disabled={!(escrito > 0)}
                onClick={() =>
                  aplicar({
                    ...(enLinea === undefined ? {} : { lineaId: enLinea }),
                    kind: 'amount',
                    value: escrito,
                    reason: motivo
                  })
                }
              >
                {escrito > 0 ? `Descontar ${formatearColones(escrito)}` : 'Escribí el monto'}
              </Boton>
            </>
          }
        >
          {elAviso}
          <div className="descuento-mano">
            <Campo
              etiqueta="Monto en colones"
              value={valor}
              inputMode="numeric"
              autoFocus
              /* Como en el cobro y en el catálogo: una letra en un monto se
                 frena al escribirla, no se avisa después. */
              onChange={(evento) => setValor(evento.target.value.replace(/[^\d]/g, ''))}
            />
            <label className="descuento-select">
              <span>Motivo</span>
              <select value={motivo} onChange={(e) => setMotivo(e.target.value as DiscountReason)}>
                {MOTIVOS.map((m) => (
                  <option key={m.valor} value={m.valor}>
                    {m.texto}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </Dialogo>
      </>
    );
  }

  return (
    <>
      {atajo}
      <Dialogo
        titulo="Descontar de esta orden"
        tamano="ancho"
        alCerrar={cerrar}
        acciones={
          <>
            <Boton variante="fantasma" onClick={cerrar}>
              Cancelar
            </Boton>
            <Boton variante="fantasma" onClick={() => setAMano(true)}>
              Otro monto…
            </Boton>
          </>
        }
      >
        {elAviso}

        {/* SOBRE QUE VA. Con una sola linea no hay nada que elegir: el descuento
            de la orden y el de la linea son el mismo numero. */}
        {carrito.lineas.length < 2 ? null : (
          <div className="descuento-sobre">
            <button
              type="button"
              className="descuento-chip"
              aria-pressed={sobre === ''}
              onClick={() => {
                setSobre('');
                setAviso('');
              }}
            >
              Toda la orden
            </button>
            {carrito.lineas.map((l) => (
              <button
                key={l.id}
                type="button"
                className="descuento-chip"
                aria-pressed={sobre === l.id}
                onClick={() => {
                  setSobre(l.id);
                  setAviso('');
                }}
              >
                {l.cantidad > 1 ? `${String(l.cantidad)}× ` : ''}
                {l.nombre}
              </button>
            ))}
          </div>
        )}

        {/* Lo que se esta descontando, dicho una vez y ARRIBA de los montos: con
            la linea elegida el porcentaje se calcula sobre ELLA y no sobre el
            subtotal, y esa es la diferencia que mas plata regala si nadie la ve.
            Debajo de los botones llegaba tarde — se leia despues de tocar. */}
        {enLinea === undefined ? null : (
          <p className="descuento-base">
            Sobre {formatearColones(baseVisible(carrito, enLinea))} de esa línea.
          </p>
        )}

        <div className="descuento-rapidos">
          <Boton
            variante="normal"
            disabled={el2x1 === null}
            onClick={() => {
              if (el2x1 === null) {
                setAviso('Elegí sobre cuál línea va el 2x1.');
                return;
              }
              aplicar(el2x1);
            }}
          >
            2x1
            <span className="descuento-cuanto">
              {el2x1 === null
                ? candidatas.length === 0
                  ? 'hace falta un par'
                  : 'elegí la línea'
                : `−${formatearColones(el2x1.value)}`}
            </span>
          </Boton>

          {PORCENTAJES.map((p) => {
            const que = porcentaje(p, 'promo');
            return (
              <Boton key={p} variante="normal" onClick={() => aplicar(que)}>
                {p} %<span className="descuento-cuanto">−{formatearColones(cuanto(que))}</span>
              </Boton>
            );
          })}

          <Boton variante="normal" onClick={() => aplicar(porcentaje(100, 'cortesia'))}>
            Cortesía
            <span className="descuento-cuanto">
              −{formatearColones(cuanto(porcentaje(100, 'cortesia')))}
            </span>
          </Boton>
        </div>
      </Dialogo>
    </>
  );
}

const baseVisible = (carrito: Carrito, lineaId: string): number => {
  const linea = carrito.lineas.find((l) => l.id === lineaId);
  return linea === undefined ? 0 : totalDeLaLinea(linea);
};
