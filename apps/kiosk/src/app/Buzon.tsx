import { useEffect, useState } from 'react';
import { Boton, Campo, Estado, Panel } from '@agk/ui-glass';
import { Dialogo } from '../shared/ui/index.js';
import { descartarDelBuzon, reintentarElBuzon, verElBuzon } from './puente.js';
import type { ElementoDelBuzon } from './puente.js';

/**
 * EL BUZÓN, CON PUERTA DE SALIDA (README 5.11).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUÉ EXISTE ESTA PANTALLA.
 *
 * El motor del buzón está escrito y probado desde F2: guardar, reintentar,
 * marcar resuelto, descartar a mano. Lo único que faltaba era poder MIRARLO.
 * La reconciliación decía «Rechazadas: 14» y ahí terminaba — un número que no
 * se puede abrir no es un diagnóstico, es un reproche. Y como una sola fila
 * trabada deja el veredicto en «no cuadra» para siempre, a la semana nadie
 * vuelve a leer el informe: el aviso que nunca se apaga deja de ser un aviso.
 *
 * Las dos salidas fáciles siguen prohibidas. Descartar en silencio pierde una
 * venta sin que nadie se entere; reintentar en un bucle es una cola que no
 * vacía nunca. Acá hay exactamente dos botones, y hacen cosas distintas:
 *
 *   Reintentar — no descarta NADA. Cierra lo que ya está arriba, reenvía lo
 *                que guardó su carga, y lo que siga trabado lo dice con lo que
 *                contestó el servidor esta vez.
 *
 *   Descartar  — da una por perdida, de a una, con el motivo escrito a mano.
 *                No se borra nada: la fila queda con su carga, con el rechazo
 *                original y además con el motivo del descarte. Que el dueño
 *                pueda leer dentro de seis meses por qué aquella venta no está
 *                es todo el punto.
 * ────────────────────────────────────────────────────────────────────────────
 */

/** Lo que el empleado lee cuando no se pudo ni preguntar. */
const PORQUE_NO: Record<string, string> = {
  'sin-sesion': 'La sesión venció. Volvé a entrar con tu PIN.',
  'sin-configuracion': 'Falta configurar el servidor. Avisá a soporte.',
  'no-se-pudo': 'No se pudo hablar con el servidor. Probá cuando vuelva internet.',
  'sin-motivo': 'Hay que escribir por qué se descarta.'
};

/**
 * `rechazo:orders:PUT` → «Una venta».
 *
 * El `kind` es la clave técnica y se guarda así a propósito. Pero quien mira
 * esta pantalla necesita saber si lo que no subió es una VENTA o el precio de
 * un producto, porque de eso depende si hay que llamar a alguien hoy.
 */
const QUE_ES: Record<string, string> = {
  orders: 'Una venta',
  order_items: 'Una línea de una venta',
  order_payments: 'Un pago',
  order_discounts: 'Un descuento',
  order_status_history: 'Un cambio de estado',
  cash_shifts: 'Un turno de caja',
  cash_movements: 'Un movimiento de caja',
  products: 'Un producto',
  categories: 'Una categoría',
  variants: 'Una variante',
  variant_groups: 'Un grupo de variantes',
  promotions: 'Una promoción',
  employees: 'Un empleado'
};

export function queEs(kind: string): string {
  // `rechazo:orders:PUT` → `orders`. Un kind con otra forma se muestra tal
  // cual: inventarle un nombre bonito escondería justamente lo que no se
  // entendió.
  const tabla = kind.split(':')[1] ?? '';
  return QUE_ES[tabla] ?? (tabla === '' ? kind : tabla);
}

/**
 * El resumen de un reintento, en una frase.
 *
 * Se separa de la pantalla porque es la parte que se puede equivocar en
 * silencio: decir «se reenviaron 3» cuando fueron 0 es peor que no decir nada.
 */
export function comoFue(resumen: {
  yaEstaban: number;
  reenviados: number;
  siguenTrabados: readonly { id: string; motivo: string }[];
}): string {
  const partes: string[] = [];
  if (resumen.reenviados > 0) {
    partes.push(
      resumen.reenviados === 1 ? 'Se subió 1.' : `Se subieron ${String(resumen.reenviados)}.`
    );
  }
  if (resumen.yaEstaban > 0) {
    partes.push(
      resumen.yaEstaban === 1
        ? 'Otra ya estaba en el servidor y se dio por cerrada.'
        : `Otras ${String(resumen.yaEstaban)} ya estaban en el servidor y se dieron por cerradas.`
    );
  }
  if (resumen.siguenTrabados.length > 0) {
    partes.push(
      resumen.siguenTrabados.length === 1
        ? 'Queda 1 sin poder subir.'
        : `Quedan ${String(resumen.siguenTrabados.length)} sin poder subir.`
    );
  }
  // Ni una sola de las tres: el buzón ya estaba vacío cuando se tocó el botón.
  return partes.length === 0 ? 'No había nada para reintentar.' : partes.join(' ');
}

export interface PanelDelBuzonProps {
  elementos: readonly ElementoDelBuzon[];
  /** Lo que pasó en el último reintento, si hubo uno. */
  aviso?: string;
  /** Tono del aviso: un reintento que dejó cosas trabadas no es una buena noticia. */
  avisoMal?: boolean;
  ocupado?: boolean;
  alReintentar: () => void;
  /** Descarta una, con el motivo ya escrito. */
  alDescartar: (id: string, porque: string) => void;
}

/**
 * El panel solo, sin el puente. Se exporta para el banco: ahí se lo puede ver
 * lleno, vacío y con un elemento sin carga —los tres estados que en la app de
 * verdad hay que provocar rompiendo algo a propósito.
 */
export function PanelDelBuzon({
  elementos,
  aviso,
  avisoMal = false,
  ocupado = false,
  alReintentar,
  alDescartar
}: PanelDelBuzonProps) {
  /** Cuál se está descartando, si hay una. */
  const [descartando, setDescartando] = useState<ElementoDelBuzon | null>(null);
  const [porque, setPorque] = useState('');

  const cerrar = (): void => {
    setDescartando(null);
    setPorque('');
  };

  /* SE PUEDE REENVIAR SI GUARDÓ SU CARGA. Los rechazos viejos —anteriores a
     que el conector empezara a guardarla— no se pueden reenviar de ninguna
     manera, y ofrecer un botón que no va a funcionar es peor que no ofrecerlo:
     se toca, no pasa nada, y la próxima vez ya nadie confía en la pantalla. */
  const reenviables = elementos.filter((e) => e.rpc !== undefined).length;

  return (
    <section className="buzon">
      <div className="buzon-titulo">
        <h2>Rechazadas por el servidor</h2>
        {elementos.length === 0 ? null : (
          <Boton variante="fantasma" onClick={alReintentar} disabled={ocupado || reenviables === 0}>
            {ocupado ? 'Reintentando…' : 'Reintentar las que se pueda'}
          </Boton>
        )}
      </div>

      {aviso === undefined || aviso === '' ? null : (
        <Estado forma="barra" tono={avisoMal ? 'aviso' : 'ok'}>
          <span>{aviso}</span>
        </Estado>
      )}

      {elementos.length === 0 ? (
        <Panel>
          <p className="buzon-vacio">
            No hay nada rechazado. Todo lo que salió de esta computadora entró en el servidor.
          </p>
        </Panel>
      ) : (
        <>
          {/* CUÁNTAS Y DE QUÉ TIPO, antes de la lista. Con catorce filas
              iguales, el dato que decide si esto es urgente —¿hay ventas
              adentro?— se pierde entre los ids. */}
          <Estado forma="barra" tono="aviso">
            <span>
              {elementos.length === 1
                ? 'Hay 1 cosa que el servidor no aceptó.'
                : `Hay ${String(elementos.length)} cosas que el servidor no aceptó.`}{' '}
              {reenviables === 0
                ? 'Ninguna guardó lo que se iba a mandar, así que no se pueden reenviar: hay que rehacerlas o descartarlas con el motivo escrito.'
                : reenviables === elementos.length
                  ? 'Todas guardaron lo que se iba a mandar, así que se pueden reintentar.'
                  : `${String(reenviables)} se pueden reintentar; el resto hay que rehacerlas a mano.`}
            </span>
          </Estado>

          <ul className="buzon-lista">
            {elementos.map((e) => (
              <li key={e.id}>
                <Panel>
                  <div className="buzon-elemento">
                    <div className="buzon-que">
                      <span className="buzon-tipo">{queEs(e.kind)}</span>
                      <span className="buzon-id">{e.targetId}</span>
                    </div>

                    {/* LO QUE DIJO EL SERVIDOR, ENTERO Y SIN TRADUCIR. Es un
                        mensaje de Postgres y no se entiende de primeras, y aun
                        así va tal cual: es lo único que le sirve a quien tenga
                        que arreglar la causa, y resumirlo acá sería perder el
                        dato para ganar una línea. */}
                    <p className="buzon-motivo">{e.motivo}</p>

                    <div className="buzon-acciones">
                      {e.rpc === undefined ? (
                        <span className="buzon-sin-carga">
                          No quedó guardado lo que se iba a mandar: esta hay que rehacerla a mano.
                        </span>
                      ) : (
                        <span className="buzon-con-carga">
                          Se puede reenviar: {e.rpc.funcion}
                        </span>
                      )}
                      <Boton
                        variante="fantasma"
                        onClick={() => {
                          setPorque('');
                          setDescartando(e);
                        }}
                      >
                        Descartar
                      </Boton>
                    </div>
                  </div>
                </Panel>
              </li>
            ))}
          </ul>
        </>
      )}

      {descartando === null ? null : (
        <Dialogo
          titulo="Dar esta por perdida"
          ayuda="No se borra: queda anotada con tu motivo, para poder leerla dentro de seis meses."
          alCerrar={cerrar}
          acciones={
            <>
              <Boton variante="fantasma" onClick={cerrar}>
                Volver
              </Boton>
              {/* SIN MOTIVO NO HAY BOTÓN QUE FUNCIONE. Es lo único que separa
                  esto de un borrado, así que se exige acá, en el puente y en el
                  main — los tres, porque los tres se pueden saltar por
                  separado. */}
              <Boton
                variante="acento"
                disabled={porque.trim() === ''}
                onClick={() => {
                  alDescartar(descartando.id, porque.trim());
                  cerrar();
                }}
              >
                {porque.trim() === '' ? 'Escribí el motivo' : 'Descartar'}
              </Boton>
            </>
          }
        >
          <p className="buzon-descartando">
            {queEs(descartando.kind)} — {descartando.targetId}
          </p>
          <Campo
            etiqueta="¿Por qué se descarta?"
            value={porque}
            maxLength={200}
            autoFocus
            placeholder="Se rehízo a mano, se anuló, el cliente no vino…"
            onChange={(evento) => setPorque(evento.target.value)}
          />
        </Dialogo>
      )}
    </section>
  );
}

/** El panel con el puente puesto. Lo que usa Ajustes. */
export function Buzon() {
  const [elementos, setElementos] = useState<readonly ElementoDelBuzon[]>([]);
  const [sinPuente, setSinPuente] = useState(false);
  const [problema, setProblema] = useState('');
  const [aviso, setAviso] = useState('');
  const [avisoMal, setAvisoMal] = useState(false);
  const [ocupado, setOcupado] = useState(true);

  const mirar = (): void => {
    setOcupado(true);
    void verElBuzon()
      .then((r) => {
        setSinPuente(r === undefined);
        if (r === undefined) return;
        if (r.ok) {
          setElementos(r.elementos);
          setProblema('');
        } else {
          // Y NO se vacía la lista: si venció la sesión, lo que se veía hace un
          // minuto sigue siendo cierto. Borrarla diría «ya no hay nada», que es
          // exactamente lo contrario de lo que pasó.
          setProblema(PORQUE_NO[r.motivo] ?? 'No se pudo leer el buzón.');
        }
      })
      .finally(() => setOcupado(false));
  };

  useEffect(mirar, []);

  if (sinPuente) {
    return (
      <section className="buzon">
        <h2>Rechazadas por el servidor</h2>
        <Panel>
          <p>El buzón necesita la aplicación de escritorio.</p>
        </Panel>
      </section>
    );
  }

  return (
    <>
      {problema === '' ? null : (
        <Estado forma="barra" tono="aviso">
          <span>{problema}</span>
        </Estado>
      )}
      <PanelDelBuzon
        elementos={elementos}
        aviso={aviso}
        avisoMal={avisoMal}
        ocupado={ocupado}
        alReintentar={() => {
          setOcupado(true);
          setAviso('');
          void reintentarElBuzon()
            .then((r) => {
              if (r === undefined) return;
              if (!r.ok) {
                setAvisoMal(true);
                setAviso(PORQUE_NO[r.motivo] ?? 'No se pudo reintentar.');
                return;
              }
              setAvisoMal(r.resumen.siguenTrabados.length > 0);
              setAviso(comoFue(r.resumen));
              // Se vuelve a leer: lo que entró ya no está, y la lista tiene que
              // decirlo sin que nadie tenga que salir y volver a Ajustes.
              mirar();
            })
            .finally(() => setOcupado(false));
        }}
        alDescartar={(id, porque) => {
          setOcupado(true);
          void descartarDelBuzon(id, porque)
            .then((r) => {
              if (r === undefined) return;
              if (r.ok) {
                setAvisoMal(false);
                setAviso('Se descartó, con el motivo anotado.');
                mirar();
              } else {
                setAvisoMal(true);
                setAviso(PORQUE_NO[r.motivo] ?? 'No se pudo descartar.');
              }
            })
            .finally(() => setOcupado(false));
        }}
      />
    </>
  );
}
