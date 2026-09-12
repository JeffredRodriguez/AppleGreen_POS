import { useEffect, useRef, useState } from 'react';
import type { Recordatorio } from '@agk/core';
import { comoFalta, loQueFaltaAvisar } from '../features/reminders/index.js';
import { IconoRecordatorios } from './iconos.js';
import { sonarElAviso } from './avisoSonoro.js';
import './avisos.css';

/**
 * LOS AVISOS QUE FLOTAN.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * SON CROMO, NO UNA VISTA. Por eso viven acá.
 *
 * Un recordatorio avisa **mientras alguien está haciendo otra cosa** — tomando
 * una orden, contando la caja, mirando un reporte—. Una vista que no está
 * montada no puede avisar nada, así que esto no puede vivir en
 * `features/reminders/`: ahí vive la pantalla donde se anotan, que es la mitad
 * que sí es contenido. Y por eso esto puede usar `position: fixed`, que en una
 * vista lo rechaza `check-shells`.
 *
 * ARRIBA A LA IZQUIERDA, y es lo que se pidió con esas palabras: el contenido
 * de las ocho pantallas crece hacia la derecha y hacia abajo, así que esa
 * esquina es la única que no tapa nada que se esté usando. Se va solo a los
 * diez segundos y tiene su botón de cerrar; nada de lo que dice se pierde — la
 * lista sigue estando en su sección.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * CADA AVISO SE MUESTRA UNA VEZ Y NO MÁS. Lo que lo garantiza no es este
 * componente sino la columna `notified` de la fila: acá se muestra, se sube el
 * contador, y la próxima vez `loQueFaltaAvisar` ya no lo devuelve. Con una
 * bandera en memoria, cerrar la app y volver a abrirla repetiría los cuatro
 * avisos de todos los recordatorios pendientes, todas las mañanas.
 */

export interface AvisosDeRecordatorioProps {
  recordatorios: readonly Recordatorio[];
  /** El reloj CORREGIDO (README 5.5). */
  ahora: () => Date;
  /** Sube el contador de avisos ya mostrados de ese recordatorio. */
  alAvisar: (id: string, avisado: number) => void;
  /**
   * QUÉ SUENA. Existe para el banco, que muestra los avisos sin audio: sin
   * esto, mirarlos ahí dispararía un sonido cada vez que se recarga la página.
   */
  sonar?: () => void;
}

/** Cuánto se queda en pantalla. Lo suficiente para leer dos renglones. */
const DURACION_MS = 10_000;

/**
 * CADA CUÁNTO SE VUELVE A MIRAR EL RELOJ.
 *
 * Medio minuto. Lo que cambia con el tiempo es el cruce de un umbral —de "en 4
 * días" a "en 3"— y eso pasa a medianoche: llegar treinta segundos tarde no le
 * importa a nadie, y mirar el reloj cada segundo por un aviso que salta cuatro
 * veces en toda su vida es trabajo por nada.
 */
const CADA_MS = 30_000;

interface EnPantalla {
  /** id + cuántos avisos: el mismo recordatorio vuelve, el mismo aviso no. */
  clave: string;
  texto: string;
  falta: string;
  /** Cuándo se va solo, en milisegundos del reloj de la máquina. */
  hasta: number;
}

export function AvisosDeRecordatorio({
  recordatorios,
  ahora,
  alAvisar,
  sonar = () => void sonarElAviso()
}: AvisosDeRecordatorioProps) {
  const [mostrando, setMostrando] = useState<EnPantalla[]>([]);
  const [tic, setTic] = useState(0);
  /**
   * LOS QUE YA SE MOSTRARON EN ESTA SESIÓN.
   *
   * `notified` es lo que evita repetirlos entre arranques, pero tarda: entre
   * que se escribe y que la suscripción vuelve a emitir pasan milisegundos, y
   * en ese hueco este efecto puede correr otra vez con la fila vieja. Sin esto,
   * el mismo aviso saldría dos veces y sonaría dos veces.
   */
  const yaSalieron = useRef<Set<string>>(new Set());

  /* El reloj de pared. Sin esto, un aviso que cruza su umbral a medianoche no
     aparece hasta que alguien navegue a otra pantalla. */
  useEffect(() => {
    const t = globalThis.setInterval(() => setTic((n) => n + 1), CADA_MS);
    return () => globalThis.clearInterval(t);
  }, []);

  useEffect(() => {
    const pendientes = loQueFaltaAvisar(recordatorios, ahora());
    const nuevos = pendientes.filter(
      (p) => !yaSalieron.current.has(`${p.recordatorio.id}:${String(p.avisado)}`)
    );
    if (nuevos.length === 0) return;

    const cuando = Date.now();
    for (const p of nuevos) {
      yaSalieron.current.add(`${p.recordatorio.id}:${String(p.avisado)}`);
    }

    setMostrando((antes) => [
      ...antes,
      ...nuevos.map((p) => ({
        clave: `${p.recordatorio.id}:${String(p.avisado)}`,
        texto: p.recordatorio.texto,
        falta: comoFalta(p.faltan),
        hasta: cuando + DURACION_MS
      }))
    ]);

    // UNA VEZ, aunque entren tres juntos. Tres sonidos encimados no son tres
    // avisos: son un ruido.
    sonar();

    for (const p of nuevos) alAvisar(p.recordatorio.id, p.avisado);
  }, [recordatorios, tic, ahora, alAvisar, sonar]);

  /* Se van solos. Un solo temporizador para todos —y no uno por aviso— porque
     cada tarjeta ya sabe hasta cuándo dura. */
  useEffect(() => {
    if (mostrando.length === 0) return undefined;
    const t = globalThis.setInterval(() => {
      const cuando = Date.now();
      setMostrando((antes) => antes.filter((c) => c.hasta > cuando));
    }, 500);
    return () => globalThis.clearInterval(t);
  }, [mostrando.length]);

  if (mostrando.length === 0) return null;

  return (
    /* `role="status"` y no `alert`: un recordatorio no es una emergencia, y
       `alert` interrumpe al lector de pantalla en medio de lo que esté
       diciendo — que puede ser el total de una orden. */
    <div className="avisos" role="status" aria-live="polite">
      {mostrando.map((c) => (
        <article className="aviso" key={c.clave}>
          <span className="aviso-marca" aria-hidden="true">
            <IconoRecordatorios />
          </span>

          <div className="aviso-que">
            <span className="aviso-cuando">{c.falta}</span>
            <span className="aviso-texto">{c.texto}</span>
          </div>

          <button
            type="button"
            className="aviso-cerrar"
            aria-label="Cerrar el aviso"
            onClick={() => setMostrando((antes) => antes.filter((x) => x.clave !== c.clave))}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
              <path d="M7 7l10 10M17 7L7 17" />
            </svg>
          </button>

          {/* CUÁNTO LE QUEDA, dibujado. Un aviso que desaparece solo sin decir
              que se iba a ir se lee como un parpadeo raro; con la línea
              corriendo, irse es lo que se esperaba. */}
          <span
            className="aviso-tiempo"
            style={{ animationDuration: `${String(DURACION_MS)}ms` }}
            aria-hidden="true"
          />
        </article>
      ))}
    </div>
  );
}
