/**
 * EL SONIDO DE UN AVISO — sintetizado, sin archivo de audio.
 *
 * Dos notas que suben, una tercera mayor: Mi y Sol sostenido, con caída larga.
 * Suena una vez, dura menos de un segundo y no interrumpe nada.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUÉ NO ES LA CAMPANADA DEL ARRANQUE.
 *
 * La campanada es un acorde de cinco voces que dura 2,6 s: es un saludo, suena
 * con la pantalla tapada y nadie está haciendo nada. Esto suena **en medio de
 * una orden**, con un cliente enfrente. Un acorde largo ahí es una interrupción;
 * dos notas cortas y suaves son un golpecito en el hombro.
 *
 * Lo que las dos comparten son seis líneas de `AudioContext` y el `catch` que
 * las deja fallar en silencio. Subirlas a un módulo común costaría más de lo
 * que ahorra: lo que hace a un sonido lo que es son las notas y la envolvente,
 * y de eso no comparten nada.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * El navegador puede negarse a arrancar el audio sin un gesto previo del
 * usuario. En Electron —que es donde vive la app de verdad— arranca; en el
 * banco y en `pnpm app` suele no sonar hasta que alguien tocó algo. Las dos
 * cosas terminan en el mismo `catch`, y el aviso se ve igual.
 */

/** Mi5 y Sol#5: una tercera mayor hacia arriba, que se lee como "atendé esto". */
const NOTAS: readonly { hz: number; empieza: number }[] = [
  { hz: 659.25, empieza: 0 },
  { hz: 830.61, empieza: 0.11 }
];

const LARGO_S = 0.9;
/** Más bajo que la campanada: esto suena mientras alguien cobra. */
const VOLUMEN = 0.07;

/**
 * `fabrica` entra SOLO para poder probar esto. La app la llama sin argumentos y
 * toma el contexto del navegador; el test le pasa uno de mentira y así no hay
 * que inventar un `window` global — hacerlo revienta el proceso de vitest, que
 * decide si está en un navegador mirando justamente eso.
 */
export async function sonarElAviso(fabrica?: typeof AudioContext): Promise<void> {
  try {
    const Contexto: typeof AudioContext | undefined =
      fabrica ??
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Contexto === undefined) return;

    const ctx = new Contexto();
    if (ctx.state === 'suspended') await ctx.resume();

    const ahora = ctx.currentTime;

    const maestro = ctx.createGain();
    maestro.gain.setValueAtTime(VOLUMEN, ahora);
    // Caída exponencial y no lineal: es como se apaga algo que vibra, y es lo
    // que hace que no suene a pitido de electrodoméstico.
    maestro.gain.exponentialRampToValueAtTime(0.0001, ahora + LARGO_S);
    maestro.connect(ctx.destination);

    /* El mismo filtro que la campanada, y por el mismo motivo: sin él los
       armónicos altos de una onda sinusoidal pura suenan a alarma. */
    const filtro = ctx.createBiquadFilter();
    filtro.type = 'lowpass';
    filtro.frequency.value = 2400;
    filtro.Q.value = 0.3;
    filtro.connect(maestro);

    for (const { hz, empieza } of NOTAS) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = hz;

      /* Micro-fundido de entrada y de salida: arrancar y parar un oscilador en
         seco hace un clic, y un clic en un aviso suena a error. */
      const g = ctx.createGain();
      const desde = ahora + empieza;
      g.gain.setValueAtTime(0.0001, desde);
      g.gain.linearRampToValueAtTime(0.9, desde + 0.04);
      g.gain.linearRampToValueAtTime(0.0001, ahora + LARGO_S);

      osc.connect(g);
      g.connect(filtro);
      osc.start(desde);
      osc.stop(ahora + LARGO_S + 0.05);
    }

    /* El contexto se cierra solo: dejarlo abierto es un dispositivo de audio
       tomado para siempre, y de estos puede haber varios por día.

       `globalThis` y no `window`: es lo mismo en el navegador y además existe
       en el test, que corre en node. */
    globalThis.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, (LARGO_S + 0.3) * 1000);
  } catch {
    // Sin audio, sin sonido. El aviso se ve igual.
  }
}
