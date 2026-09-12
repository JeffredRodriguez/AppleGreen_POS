import { useState } from 'react';
import { Boton, Campo, Estado, Panel } from '@agk/ui-glass';
import { diaCalendarioDe, horaCalendarioDe, instanteLocal, uuidV7 } from '@agk/core';
import type { Recordatorio, RecordatorioParaGuardar } from '@agk/core';
import { armarLaLista, comoFalta, diasQueFaltan, laInsignia, urgencia } from './avisos.js';
// La hoja de la rebanada la trae la rebanada. Ver el comentario de main.tsx.
import './recordatorios.css';

/**
 * RECORDATORIOS: una nota con hora, y cuatro avisos antes.
 *
 * El alquiler, la patente, el agua, un salario, una deuda. Todo lo que tiene
 * fecha y no tiene dónde anotarse termina en la cabeza de alguien, y de ahí se
 * cae.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ES LA PANTALLA MÁS CHICA DEL PROYECTO, Y ESO ES EL DISEÑO.
 *
 * Un formulario de un renglón y una lista. No hay categorías, ni repeticiones,
 * ni prioridades, ni etiquetas: cada una de esas cosas es una decisión más que
 * tomar para anotar "pagar el agua el 22", y la pantalla que las pide es la que
 * nadie usa. Lo que sí hay es lo único que no se puede resolver a mano — que
 * la app avise sola.
 *
 * TAMPOCO SE EDITA. Si la fecha se corrió, se borra y se anota de nuevo: son
 * diez segundos, y un modo de edición son dos estados más en una pantalla que
 * existe para no tener ninguno.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * No sabe de IPC: recibe la lista y devuelve tres acciones. La misma costura
 * que `Mostrador`, `ListaDeCatalogo` y `Caja` — poder mirarla en el banco sin
 * levantar Electron.
 */

export interface RecordatoriosProps {
  recordatorios: readonly Recordatorio[];
  /** El reloj CORREGIDO: decide qué falta y qué se venció (README 5.5). */
  ahora: () => Date;
  aviso?: string;
  alGuardar: (recordatorio: RecordatorioParaGuardar) => void;
  alMarcar: (id: string, hecho: boolean) => void;
  alEliminar: (id: string) => void;
}

/** El mediodía: es la hora en que se pagan las cosas, y evita elegir dos veces. */
const HORA_POR_OMISION = '12:00';

export function Recordatorios({
  recordatorios,
  ahora,
  aviso = '',
  alGuardar,
  alMarcar,
  alEliminar
}: RecordatoriosProps) {
  const [texto, setTexto] = useState('');
  const [dia, setDia] = useState('');
  const [hora, setHora] = useState(HORA_POR_OMISION);
  /** Los errores por campo aparecen al primer intento, no al abrir. */
  const [intentado, setIntentado] = useState(false);

  const cuando = ahora();
  const { pendientes, hechos } = armarLaLista(recordatorios);
  const insignia = laInsignia(recordatorios, cuando);

  const problemaTexto = texto.trim() === '' ? 'Escribí qué hay que recordar.' : '';
  const problemaDia = dia === '' ? 'Elegí el día.' : '';

  const anotar = (): void => {
    setIntentado(true);
    if (problemaTexto !== '' || problemaDia !== '') return;

    alGuardar({
      id: uuidV7(),
      texto: texto.trim(),
      cuando: instanteLocal(dia, hora === '' ? HORA_POR_OMISION : hora),
      // Nace sin avisar nada: los cuatro avisos están por delante.
      avisado: 0
    });
    setTexto('');
    setDia('');
    setHora(HORA_POR_OMISION);
    setIntentado(false);
  };

  return (
    <div className="recordatorios">
      <div className="recordatorios-encabezado">
        <h1>Recordatorios</h1>
        {/* La misma cuenta que lleva la insignia de la barra: acá se explica de
            dónde sale, que es lo que la barra no puede decir. */}
        {insignia === 0 ? null : (
          <span className="recordatorios-insignia">
            {insignia} {insignia === 1 ? 'aviso' : 'avisos'}
          </span>
        )}
      </div>

      <p className="recordatorios-como">
        Anotá algo con fecha y la app avisa cuatro veces: una semana antes, tres días antes,
        un día antes y el mismo día.
      </p>

      {aviso === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{aviso}</span>
        </Estado>
      )}

      <Panel>
        {/* UN RENGLÓN Y UN BOTÓN. Anotar algo tiene que costar menos que
            acordarse de ello. */}
        <div className="recordatorios-nuevo">
          <Campo
            etiqueta="¿Qué hay que recordar?"
            value={texto}
            maxLength={120}
            placeholder="Pagar el alquiler"
            {...(intentado && problemaTexto !== '' ? { error: problemaTexto } : {})}
            onKeyDown={(evento) => {
              if (evento.key === 'Enter') anotar();
            }}
            onChange={(evento) => setTexto(evento.target.value)}
          />
          <Campo
            etiqueta="Qué día"
            type="date"
            value={dia}
            {...(intentado && problemaDia !== '' ? { error: problemaDia } : {})}
            onChange={(evento) => setDia(evento.target.value)}
          />
          <Campo
            etiqueta="A qué hora"
            type="time"
            value={hora}
            onChange={(evento) => setHora(evento.target.value)}
          />
          <Boton variante="acento" onClick={anotar}>
            Anotar
          </Boton>
        </div>
      </Panel>

      {pendientes.length === 0 ? (
        <Panel>
          <p className="recordatorios-vacio">
            No hay nada anotado. Lo que se anote acá se avisa solo, sin internet.
          </p>
        </Panel>
      ) : (
        <Panel>
          <ul className="recordatorios-lista">
            {pendientes.map((r) => (
              <Fila
                key={r.id}
                recordatorio={r}
                ahora={cuando}
                alMarcar={() => alMarcar(r.id, true)}
                alEliminar={() => alEliminar(r.id)}
              />
            ))}
          </ul>
        </Panel>
      )}

      {/* LO HECHO NO DESAPARECE, y por eso esta sección existe: "¿ya pagué el
          agua?" es la otra mitad de para qué sirve anotarlo. Va abajo y
          apagada — se busca, no se mira. */}
      {hechos.length === 0 ? null : (
        <section className="recordatorios-hechos">
          <h2>Ya está</h2>
          <Panel>
            <ul className="recordatorios-lista">
              {hechos.map((r) => (
                <Fila
                  key={r.id}
                  recordatorio={r}
                  ahora={cuando}
                  alMarcar={() => alMarcar(r.id, false)}
                  alEliminar={() => alEliminar(r.id)}
                />
              ))}
            </ul>
          </Panel>
        </section>
      )}
    </div>
  );
}

function Fila({
  recordatorio,
  ahora,
  alMarcar,
  alEliminar
}: {
  recordatorio: Recordatorio;
  ahora: Date;
  alMarcar: () => void;
  alEliminar: () => void;
}) {
  const hecho = recordatorio.hechoEn !== null;
  const faltan = diasQueFaltan(recordatorio.cuando, ahora);
  const como = urgencia(recordatorio, ahora);

  return (
    <li className="recordatorio" data-urgencia={hecho ? 'hecho' : como}>
      <div className="recordatorio-que">
        <span className="recordatorio-texto">{recordatorio.texto}</span>
        <span className="recordatorio-cuando">{comoSeLee(recordatorio.cuando)}</span>
      </div>

      {/* CUÁNTO FALTA, en palabras. La fecha exacta ya está arriba; lo que se
          lee de un vistazo es la distancia. */}
      {hecho || faltan === null ? null : (
        <span className="recordatorio-falta">{comoFalta(faltan)}</span>
      )}

      <div className="recordatorio-acciones">
        <Boton variante={hecho ? 'fantasma' : 'normal'} onClick={alMarcar}>
          {hecho ? 'Deshacer' : 'Ya está'}
        </Boton>
        {/* Sin diálogo de confirmación, y es a propósito: lo que se pierde al
            borrar uno por error es una nota que se vuelve a escribir en diez
            segundos. Preguntar cuesta más que deshacer. */}
        <Boton variante="fantasma" onClick={alEliminar}>
          Eliminar
        </Boton>
      </div>
    </li>
  );
}

/**
 * "22 de setiembre, 12:00 md".
 *
 * Con la fecha entera y no solo el día: un recordatorio se anota una vez y se
 * mira semanas después, cuando ya nadie tiene el mes en la cabeza.
 */
function comoSeLee(instante: string): string {
  const dia = diaCalendarioDe(instante);
  const hora = horaCalendarioDe(instante);
  if (dia === '' || hora === '') return instante;

  const fecha = new Date(`${dia}T00:00:00.000Z`);
  const texto = fecha.toLocaleDateString('es-CR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC'
  });
  return `${texto}, ${hora}`;
}
