import { useEffect, useState } from 'react';
import { Boton, Cifra, Estado, Panel } from '@agk/ui-glass';
import { can, formatearColones } from '@agk/core';
import { Buzon } from './Buzon.js';
import { Empleados } from './Empleados.js';
import {
  alCambiarLaActualizacion,
  buscarActualizacion,
  descargarActualizacion,
  estadoDeLaActualizacion,
  instalarActualizacion,
  reconciliarElDia
} from './puente.js';
import type { Actualizaciones, Informe, ResultadoReconciliacion } from './puente.js';
import { PORQUE_FALLO, comoVaLaBajada, cuandoSeBusco, enMegas } from './actualizacion.js';
import {
  abrirLosTickets,
  elegirImpresora,
  estadoDeImpresion
} from '../shared/datos/index.js';
import type { EstadoDeImpresion } from '../shared/datos/index.js';

/**
 * AJUSTES — y por ahora, la reconciliación del día.
 *
 * README 8: "Acá nace el panel de Ajustes, porque diagnóstico y reconciliación
 * necesitan dónde vivir". Nació con la reconciliación en F2 y en F4 se le sumó
 * la impresora. Las actualizaciones llegan en F6 y la gestión de empleados en
 * F5, cada una con su feature.
 *
 * La reconciliación es la única pieza que DEMUESTRA que no se perdió nada
 * (§5.19). Sin esta pantalla el motor existiría y nadie podría mirarlo, que es
 * lo mismo que no existir.
 */

/** Lo que el empleado lee cuando la comparación no se pudo hacer. */
const PORQUE_NO: Record<string, string> = {
  'sin-replica': 'La sincronización no está encendida. Salí y volvé a entrar.',
  'sin-sesion': 'La sesión venció. Volvé a entrar con tu PIN.',
  'sin-configuracion': 'Falta configurar el servidor. Avisá a soporte.',
  'no-se-pudo': 'No se pudo hablar con el servidor. Probá cuando vuelva internet.'
};

const VEREDICTO = {
  cuadra: {
    tono: 'ok' as const,
    texto: 'Cuadra. Todo lo de esta computadora está en el servidor.'
  },
  'en-camino': {
    tono: 'neutro' as const,
    texto: 'Falta subir algo todavía. Volvé a comparar en un rato.'
  },
  'no-cuadra': {
    tono: 'error' as const,
    texto: 'No cuadra. Abajo está exactamente qué falta.'
  }
};

/** Una fila de la comparación: el nombre, lo de acá y lo del servidor. */
function Renglon({
  que,
  local,
  servidor,
  dinero = false
}: {
  que: string;
  local: number;
  servidor: number | null;
  dinero?: boolean;
}) {
  const escribir = (n: number): string => (dinero ? formatearColones(n) : String(n));

  // Se marca la fila que está mal, no solo el total de abajo: es lo que permite
  // ver de un vistazo CUÁL de los seis renglones se rompió.
  //
  // Y "mal" quiere decir dos cosas distintas según la fila. Las tres de arriba
  // se comparan contra el servidor; las tres de abajo son de esta PC nada más
  // —pendientes, rechazadas, sin turno— y ahí lo que está mal es que no sean
  // cero. Marcando solo las primeras, un buzón con algo adentro se leía como
  // una fila tranquila aunque sea justo lo que impide el visto.
  const bien = servidor === null ? local === 0 : local === servidor;

  return (
    <div className="reconciliacion-fila" data-bien={bien ? 'si' : 'no'}>
      <span className="reconciliacion-que">{que}</span>
      <Cifra>{escribir(local)}</Cifra>
      <Cifra tamano={servidor === null ? 'tenue' : 'normal'}>
        {servidor === null ? '—' : escribir(servidor)}
      </Cifra>
    </div>
  );
}

/** Los ids que faltan, cuando faltan. Sin lista vacía dibujada al pedo. */
function Faltantes({ titulo, ids }: { titulo: string; ids: readonly string[] }) {
  if (ids.length === 0) return null;
  return (
    <div className="reconciliacion-faltantes">
      <h3>{titulo}</h3>
      {/* Se pueden seleccionar: el <body> tiene user-select en none porque un
          POS no se arrastra con el dedo, y acá justamente hace falta poder
          copiar un id para buscarlo. */}
      <ul>
        {ids.map((id) => (
          <li key={id}>{id}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * La comparacion sola, sin la consulta. Se exporta para el banco: ahi se la
 * puede mirar en los dos shells y con las cuatro variantes de tema, que es lo
 * que `check-diseno` deja explicitamente "a ojo" y no se puede automatizar.
 */
export function Comparacion({ informe }: { informe: Informe }) {
  const { tono, texto } = VEREDICTO[informe.veredicto];

  return (
    <>
      <Estado forma="barra" tono={tono}>
        <span>{texto}</span>
      </Estado>

      <Panel>
        <div className="reconciliacion-tabla">
          <div className="reconciliacion-encabezado">
            <span />
            <span>Esta PC</span>
            <span>Servidor</span>
          </div>
          <Renglon que="Órdenes" local={informe.ordenes.local} servidor={informe.ordenes.servidor} />
          <Renglon
            que="Suma de totales"
            local={informe.totales.local}
            servidor={informe.totales.servidor}
            dinero
          />
          <Renglon que="Pagos" local={informe.pagos.local} servidor={informe.pagos.servidor} />
          {/* Los tres de abajo son de esta PC nada más: no hay con qué
              comparar un pendiente contra el servidor. */}
          <Renglon que="Sin subir" local={informe.enLaCola} servidor={null} />
          <Renglon que="Rechazadas" local={informe.enElBuzon} servidor={null} />
          <Renglon que="Sin turno de caja" local={informe.sinTurno.length} servidor={null} />
        </div>
      </Panel>

      {informe.cierreEsperando !== null ? (
        <Estado forma="barra" tono="aviso">
          <span>
            Un cierre de caja está esperando {informe.cierreEsperando.faltan.length} venta(s)
            desde las {new Date(informe.cierreEsperando.desde).toLocaleTimeString('es-CR')}.
            Mientras tanto no sube nada más.
          </span>
        </Estado>
      ) : null}

      <Faltantes titulo="Están acá y no llegaron al servidor" ids={informe.faltanEnElServidor} />
      <Faltantes titulo="Están en el servidor y no bajaron" ids={informe.faltanEnLocal} />
      <Faltantes titulo="Sin turno de caja" ids={informe.sinTurno} />

      {informe.totalesDistintos.length > 0 ? (
        <div className="reconciliacion-faltantes">
          <h3>El mismo pedido con distinto monto</h3>
          <ul>
            {informe.totalesDistintos.map((d) => (
              <li key={d.id}>
                {d.id} — acá {formatearColones(d.local)}, en el servidor{' '}
                {formatearColones(d.servidor)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

export interface AjustesProps {
  /**
   * El rol de quien está mirando.
   *
   * La sección de Empleados es la ÚNICA celda de la matriz que separa a los dos
   * roles (README 5.8), y el gating se decide con `can` —nunca con un
   * `if (rol === 'owner')` suelto—. Es la misma matriz que alimenta las
   * policies RLS: acá se repite para que el empleado no vea un formulario que
   * el servidor va a rechazar.
   */
  rol: string;
}

export function Ajustes({ rol }: AjustesProps) {
  const [resultado, setResultado] = useState<ResultadoReconciliacion | undefined>(undefined);
  const [ocupado, setOcupado] = useState(true);
  const [sinPuente, setSinPuente] = useState(false);

  const comparar = (): void => {
    setOcupado(true);
    void reconciliarElDia()
      .then((r) => {
        setSinPuente(r === undefined);
        setResultado(r);
      })
      .finally(() => setOcupado(false));
  };

  // Se compara al abrir la pantalla: quien entra a Ajustes viene a mirar esto.
  useEffect(comparar, []);

  return (
    <div className="ajustes">
      <h1>Ajustes</h1>

      <section className="reconciliacion">
        <div className="reconciliacion-titulo">
          <h2>Reconciliación{resultado?.ok === true ? ` — ${resultado.informe.dia}` : ''}</h2>
          <Boton variante="fantasma" onClick={comparar} disabled={ocupado}>
            {ocupado ? 'Comparando…' : 'Comparar de nuevo'}
          </Boton>
        </div>

        {sinPuente ? (
          <Panel>
            <p>La reconciliación necesita la aplicación de escritorio.</p>
          </Panel>
        ) : resultado === undefined ? null : resultado.ok ? (
          <Comparacion informe={resultado.informe} />
        ) : (
          <Estado forma="barra" tono="aviso">
            <span>{PORQUE_NO[resultado.motivo] ?? 'No se pudo comparar.'}</span>
          </Estado>
        )}
      </section>

      {/* EL BUZON, PEGADO A LA RECONCILIACION Y NO AL FINAL.

          La fila «Rechazadas» de la tabla de arriba es el único sitio del
          sistema que dice que esto existe, y hasta ahora terminaba en un
          número. Acá abajo está lo que ese número quiere decir, y los dos
          botones que lo bajan a cero. */}
      <Buzon />

      <Impresora />

      <Actualizacion />

      {can(rol, 'manage-employees') ? <Empleados /> : null}
    </div>
  );
}

/**
 * LA IMPRESORA SE ELIGE ACÁ, nunca hardcodeada (README 5.7).
 *
 * Dos opciones hoy porque hay dos adaptadores: ninguna —el `NoopPrinter`, que
 * registra el ticket y sigue— y la vista previa en PDF, que existe para poder
 * mirar hoy el papel que la térmica va a escribir cuando llegue. El
 * `EscPosPrinter` se suma a esta lista y a nada más el día que compren el
 * hardware; el resto del sistema no se entera.
 */
const IMPRESORAS: { valor: string; texto: string; explicacion: string }[] = [
  {
    valor: 'sistema',
    texto: 'La que tenga la PC',
    explicacion:
      'Imprime solo si hay una impresora instalada, sin preguntar nada. Si no hay, no pasa nada: el ticket queda guardado igual.'
  },
  {
    valor: 'ninguna',
    texto: 'Sin impresora',
    explicacion: 'El ticket queda guardado con la orden y se puede reimprimir después.'
  },
  {
    valor: 'pdf',
    texto: 'Vista previa PDF',
    explicacion:
      'Guarda cada ticket como PDF, del ancho del rollo, sin abrir nada. Para probar sin la térmica.'
  }
];

function Impresora() {
  const [estado, setEstado] = useState<EstadoDeImpresion | undefined>(undefined);
  const [sinPuente, setSinPuente] = useState(false);
  const [aviso, setAviso] = useState('');

  const mirar = (): void => {
    void estadoDeImpresion().then((r) => {
      setSinPuente(r === undefined);
      setEstado(r);
    });
  };

  useEffect(mirar, []);

  if (sinPuente) {
    return (
      <section className="impresora">
        <h2>Impresora</h2>
        <Panel>
          <p>La impresión necesita la aplicación de escritorio.</p>
        </Panel>
      </section>
    );
  }

  return (
    <section className="impresora">
      <h2>Impresora</h2>

      {aviso === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{aviso}</span>
        </Estado>
      )}

      <Panel>
        <div className="impresora-cuerpo">
          {IMPRESORAS.map((i) => (
            <label className="impresora-opcion" key={i.valor}>
              <input
                type="radio"
                name="impresora"
                checked={estado?.tipo === i.valor}
                onChange={() => {
                  setAviso('');
                  void elegirImpresora(i.valor).then((r) => {
                    if (r.ok) mirar();
                    else setAviso(r.motivo);
                  });
                }}
              />
              <span>
                <strong>{i.texto}</strong>
                <span className="impresora-explicacion">{i.explicacion}</span>
              </span>
            </label>
          ))}

          {/*
            QUE IMPRESORAS VE LA PC. Sin esto, "La que tenga la PC" elegida y
            nada saliendo es indistinguible de un problema de la app — y la
            respuesta casi siempre es que no hay ninguna instalada.
          */}
          {estado === undefined || estado.tipo !== 'sistema' ? null : estado.impresoras.length ===
            0 ? (
            <Estado forma="barra" tono="aviso">
              <span>
                La PC no tiene ninguna impresora instalada. Los tickets se guardan igual y salen
                solos cuando se conecte una.
              </span>
            </Estado>
          ) : (
            <p className="impresora-explicacion">
              La PC ve: {estado.impresoras.join(', ')}. Se usa la predeterminada.
            </p>
          )}

          {/* Cuántos esperan: impresora apagada ≠ ticket perdido (README 5.7),
              y esta es la única forma de ver que la cola está haciendo algo. */}
          {estado === undefined || estado.esperando === 0 ? null : (
            <Estado forma="barra" tono="aviso">
              <span>
                {estado.esperando === 1
                  ? 'Hay 1 ticket esperando a la impresora.'
                  : `Hay ${String(estado.esperando)} tickets esperando a la impresora.`}
              </span>
            </Estado>
          )}

          {estado?.tipo === 'pdf' ? (
            <Boton variante="fantasma" onClick={abrirLosTickets}>
              Abrir la carpeta de tickets
            </Boton>
          ) : null}
        </div>
      </Panel>
    </section>
  );
}

/* ============================================================================
   LAS ACTUALIZACIONES (README 5.9).

   Tres botones como mucho, y nunca los tres a la vez: en cada estado hay UNA
   cosa que hacer. Un panel con "buscar", "descargar" e "instalar" siempre
   visibles obliga a saber en qué orden van; con uno solo, el orden lo dice la
   pantalla.
   ============================================================================ */

/**
 * La sección sola, sin el puente. Se exporta para el banco: ahí se la puede
 * mirar en los ocho estados sin tener que publicar un release de verdad — que
 * es la única otra forma de ver `downloading` y `ready`.
 */
export function PanelDeActualizacion({
  estado,
  ahora,
  ocupado = false,
  alBuscar,
  alDescargar,
  alInstalar
}: {
  estado: Actualizaciones;
  /** El reloj, pasado: `cuandoSeBusco` se prueba sin congelar nada. */
  ahora: number;
  ocupado?: boolean;
  alBuscar: () => void;
  alDescargar: () => void;
  alInstalar: () => void;
}) {
  const buscando = estado.estado === 'checking';
  const bajando = estado.estado === 'downloading';

  return (
    <section className="actualizacion">
      <div className="actualizacion-titulo">
        <h2>Actualizaciones</h2>
        {/* Buscar a mano existe porque la búsqueda automática es cada seis
            horas: quien acaba de recibir "ya está publicada" por teléfono no
            va a esperar seis horas. */}
        {estado.estado === 'unsupported' ? null : (
          <Boton
            variante="fantasma"
            onClick={alBuscar}
            disabled={ocupado || buscando || bajando || estado.estado === 'ready'}
          >
            {buscando ? 'Buscando…' : 'Buscar ahora'}
          </Boton>
        )}
      </div>

      <Panel>
        <div className="actualizacion-cuerpo">
          {/* La versión instalada, SIEMPRE. Es el primer dato que pide
              cualquiera que llame por un problema, y la única forma de saber
              si la actualización de ayer entró. */}
          <p className="actualizacion-version">
            Versión instalada <strong>{estado.versionActual}</strong>
          </p>

          {estado.estado === 'unsupported' ? (
            <p className="actualizacion-nota">
              Esta copia corre desde el código, no desde el instalador. Las
              actualizaciones funcionan en la app instalada.
            </p>
          ) : estado.estado === 'error' && estado.motivo !== null ? (
            <Estado
              forma="barra"
              tono={estado.motivo === 'network' ? 'aviso' : 'error'}
            >
              <span>{PORQUE_FALLO[estado.motivo]}</span>
            </Estado>
          ) : estado.estado === 'up-to-date' ? (
            <Estado forma="barra" tono="ok">
              <span>Está al día.</span>
            </Estado>
          ) : estado.estado === 'available' ? (
            <>
              <Estado forma="barra" tono="neutro">
                <span>
                  Hay una versión nueva: {estado.version}
                  {enMegas(estado.bytes) === '' ? '' : ` · ${enMegas(estado.bytes)}`}
                </span>
              </Estado>
              {estado.notas === null ? null : (
                /* Texto plano y en un <p>: las notas vienen de GitHub, o sea
                   de la red, y el main ya les sacó el marcado. Acá no se
                   vuelve a interpretar nada. */
                <p className="actualizacion-notas">{estado.notas}</p>
              )}
              <Boton variante="acento" peso="principal" onClick={alDescargar}>
                Descargar
              </Boton>
              <p className="actualizacion-nota">
                Se descarga ahora y se instala cuando cierres la app. No
                interrumpe una venta.
              </p>
            </>
          ) : bajando ? (
            <>
              <div className="actualizacion-avance">
                <span
                  className="actualizacion-barra"
                  style={{ width: `${String(Math.round(estado.porcentaje))}%` }}
                  aria-hidden="true"
                />
              </div>
              <p className="actualizacion-nota">
                Bajando — {comoVaLaBajada(estado)}
              </p>
            </>
          ) : estado.estado === 'ready' ? (
            <>
              <Estado forma="barra" tono="ok">
                <span>La versión {estado.version} está lista para instalarse.</span>
              </Estado>
              <Boton variante="acento" peso="principal" onClick={alInstalar}>
                Cerrar la app e instalar
              </Boton>
              <p className="actualizacion-nota">
                O no hagas nada: se instala sola la próxima vez que cierres la
                app. Nunca en medio de un turno.
              </p>
            </>
          ) : null}

          {estado.estado === 'unsupported' ? null : (
            <p className="actualizacion-nota">
              {cuandoSeBusco(estado.buscadoEn, ahora)} Se busca sola cada seis
              horas.
            </p>
          )}
        </div>
      </Panel>
    </section>
  );
}

function Actualizacion() {
  const [estado, setEstado] = useState<Actualizaciones | undefined>(undefined);
  const [sinPuente, setSinPuente] = useState(false);

  useEffect(() => {
    void estadoDeLaActualizacion().then((e) => {
      setSinPuente(e === undefined);
      setEstado(e);
    });
    /* Y después llega solo. El avance de la descarga se emite varias veces por
       segundo desde el main: preguntarlo con un temporizador desde acá sería
       una barra que salta o una que va tarde. */
    return alCambiarLaActualizacion(setEstado);
  }, []);

  if (sinPuente || estado === undefined) {
    return (
      <section className="actualizacion">
        <h2>Actualizaciones</h2>
        <Panel>
          <p>Las actualizaciones necesitan la aplicación de escritorio.</p>
        </Panel>
      </section>
    );
  }

  return (
    <PanelDeActualizacion
      estado={estado}
      ahora={Date.now()}
      alBuscar={() => void buscarActualizacion()}
      alDescargar={() => void descargarActualizacion()}
      alInstalar={() => void instalarActualizacion()}
    />
  );
}
