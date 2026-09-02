import { useState } from 'react';
import { Boton, Campo, Estado } from '@agk/ui-glass';
import { formatearColones } from '@agk/core';
import type { DiscountReason } from '@agk/core';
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

  if (!abierto) {
    return (
      <Boton
        variante="fantasma"
        ancho="completo"
        disabled={carrito.lineas.length === 0}
        onClick={() => setAbierto(true)}
      >
        Aplicar un descuento
      </Boton>
    );
  }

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

  return (
    <div className="descuento">
      {aviso === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{aviso}</span>
        </Estado>
      )}

      {/* SOBRE QUE VA. Con una sola linea no hay nada que elegir: el descuento
          de la orden y el de la linea son el mismo numero. */}
      {carrito.lineas.length < 2 ? null : (
        <div className="descuento-sobre">
          <Boton
            variante={sobre === '' ? 'normal' : 'fantasma'}
            onClick={() => {
              setSobre('');
              setAviso('');
            }}
          >
            Toda la orden
          </Boton>
          {carrito.lineas.map((l) => (
            <Boton
              key={l.id}
              variante={sobre === l.id ? 'normal' : 'fantasma'}
              onClick={() => {
                setSobre(l.id);
                setAviso('');
              }}
            >
              {l.cantidad > 1 ? `${String(l.cantidad)}× ` : ''}
              {l.nombre}
            </Boton>
          ))}
        </div>
      )}

      {aMano ? (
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
          <div className="descuento-acciones">
            <Boton variante="fantasma" onClick={() => setAMano(false)}>
              Volver
            </Boton>
            <Boton
              variante="normal"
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
          </div>
        </div>
      ) : (
        <>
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

            <Boton
              variante="normal"
              onClick={() => aplicar(porcentaje(100, 'cortesia'))}
            >
              Cortesía
              <span className="descuento-cuanto">
                −{formatearColones(cuanto(porcentaje(100, 'cortesia')))}
              </span>
            </Boton>
          </div>

          {/* Lo que se esta descontando, dicho una vez: con la linea elegida el
              porcentaje se calcula sobre ELLA y no sobre el subtotal, y esa es
              la diferencia que mas plata regala si nadie la ve. */}
          {enLinea === undefined ? null : (
            <p className="descuento-base">
              Sobre {formatearColones(baseVisible(carrito, enLinea))} de esa línea.
            </p>
          )}

          <div className="descuento-acciones">
            <Boton variante="fantasma" onClick={cerrar}>
              Cancelar
            </Boton>
            <Boton variante="fantasma" onClick={() => setAMano(true)}>
              Otro monto…
            </Boton>
          </div>
        </>
      )}
    </div>
  );
}

const baseVisible = (carrito: Carrito, lineaId: string): number => {
  const linea = carrito.lineas.find((l) => l.id === lineaId);
  return linea === undefined ? 0 : totalDeLaLinea(linea);
};
