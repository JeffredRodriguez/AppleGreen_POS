/**
 * LA CAMPANADA DEL ARRANQUE — sintetizada, sin archivo de audio.
 *
 * Es el `chime.ts` del demo, portado tal cual: un acorde de Do en ondas
 * sinusoidales con ATAQUE LENTO —el bloom gradual es lo que evita el susto— y
 * caída larga. Volumen bajo. Si el audio no está disponible o el navegador lo
 * bloquea, falla en silencio y no rompe nada.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUÉ SINTETIZADO Y NO UN .mp3.
 *
 * Un archivo de audio en el instalador es un archivo más que empaquetar,
 * versionar y cargar antes de que suene. Esto son 60 líneas que suenan igual y
 * no pesan nada — y sobre todo: no hay que esperar a que baje para que suene.
 * La cortina dura un segundo; un sonido que llega tarde no llega.
 *
 * NO SE ESPERA A QUE TERMINE. La campanada dura ~2,6 s y la cortina se va
 * cuando la app está lista, que suele ser antes. Es a propósito: la cola del
 * acorde sigue sonando sobre el login, como en el demo. Lo que NO puede pasar
 * es lo contrario —que el sonido demore la apertura de la caja—, y por eso esto
 * no es uno de los pasos que la cortina espera.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * El navegador puede negarse a arrancar el audio sin un gesto previo del
 * usuario: en `pnpm app` y en el banco, la primera vez suele no sonar hasta que
 * alguien tocó algo. En Electron, que es donde vive la app de verdad, arranca.
 * Las dos cosas terminan en el mismo `catch`.
 */

/** El acorde: Do grave para calidez, la tríada, y un Do agudo tenue de brillo. */
const VOCES: readonly { hz: number; volumen: number }[] = [
  { hz: 261.63, volumen: 0.35 }, // C4
  { hz: 523.25, volumen: 0.6 }, // C5
  { hz: 659.25, volumen: 0.5 }, // E5
  { hz: 783.99, volumen: 0.42 }, // G5
  { hz: 1046.5, volumen: 0.24 } // C6
];

/** Cuánto tarda en llegar a su punto más alto, y cuánto en apagarse del todo. */
const ATAQUE_S = 0.55;
const LARGO_S = 2.6;
/** Bajo a propósito: es un saludo, no un aviso. */
const VOLUMEN = 0.11;

/**
 * `fabrica` entra SOLO para poder probar esto. La app la llama sin argumentos y
 * toma el contexto del navegador; el test le pasa uno de mentira y así no hay
 * que inventar un `window` global — hacerlo revienta el proceso de vitest, que
 * decide si está en un navegador mirando justamente eso.
 */
export async function sonarLaCampanada(fabrica?: typeof AudioContext): Promise<void> {
  try {
    const Contexto: typeof AudioContext | undefined =
      fabrica ??
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Contexto === undefined) return;

    const ctx = new Contexto();
    if (ctx.state === 'suspended') await ctx.resume();

    const ahora = ctx.currentTime;

    /* La envolvente general. El ataque lento es lo que hace que se sienta como
       que la app se enciende y no como que algo se cayó. */
    const maestro = ctx.createGain();
    maestro.gain.setValueAtTime(0.0001, ahora);
    maestro.gain.exponentialRampToValueAtTime(VOLUMEN, ahora + ATAQUE_S);
    maestro.gain.exponentialRampToValueAtTime(0.0001, ahora + LARGO_S);
    maestro.connect(ctx.destination);

    /* Un filtro para redondear el timbre: sin esto los armónicos altos suenan
       a alarma de microondas. */
    const filtro = ctx.createBiquadFilter();
    filtro.type = 'lowpass';
    filtro.frequency.value = 2600;
    filtro.Q.value = 0.3;
    filtro.connect(maestro);

    VOCES.forEach(({ hz, volumen }, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = hz;

      /* Cada voz entra un poco después que la anterior —un arpegio muy corto—
         y con su propio micro-fundido: sin él, arrancar y parar un oscilador
         hace un clic. */
      const g = ctx.createGain();
      const empieza = ahora + i * 0.14;
      g.gain.setValueAtTime(0.0001, empieza);
      g.gain.linearRampToValueAtTime(volumen, empieza + 0.12);
      g.gain.setValueAtTime(volumen, ahora + LARGO_S - 0.2);
      g.gain.linearRampToValueAtTime(0.0001, ahora + LARGO_S);

      osc.connect(g);
      g.connect(filtro);
      osc.start(empieza);
      osc.stop(ahora + LARGO_S + 0.05);
    });

    /* El contexto se cierra solo: uno por arranque no molesta a nadie, pero
       dejarlo abierto es un dispositivo de audio tomado para siempre.

       `globalThis` y no `window`: es lo mismo en el navegador y además existe
       en el test, que corre en node. */
    globalThis.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, (LARGO_S + 0.3) * 1000);
  } catch {
    // Sin audio, sin campanada. La app abre igual.
  }
}
