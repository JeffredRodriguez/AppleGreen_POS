/**
 * El presupuesto de blur, contado en vez de documentado.
 *
 * DESIGN_RULES -> Mapa de capas: 1 frontera en reposo, 2 solo con un modal
 * abierto, nunca 3. Escrito en un documento eso dura hasta que alguien tiene
 * apuro. Contado en tiempo de ejecucion, avisa el dia que pasa.
 *
 * Sin React a proposito: asi se prueba con una funcion y un expect.
 */

/** README 5.10: mas de esto y la PC del mostrador baja de 60 fps. */
export const PRESUPUESTO_BLUR = 2;

export interface Presupuesto {
  registrar(): number;
  olvidar(): number;
  readonly vivos: number;
}

export function creaPresupuesto(avisar: (vivos: number) => void): Presupuesto {
  let vivos = 0;
  return {
    registrar() {
      vivos += 1;
      if (vivos > PRESUPUESTO_BLUR) avisar(vivos);
      return vivos;
    },
    olvidar() {
      // Nunca baja de cero: un desmontaje doble no puede dejar el contador
      // negativo y esconder un exceso real mas adelante.
      vivos = Math.max(0, vivos - 1);
      return vivos;
    },
    get vivos() {
      return vivos;
    }
  };
}

export const presupuestoBlur: Presupuesto = creaPresupuesto((vivos) => {
  console.warn(
    `[ui-glass] ${vivos} superficies con cristal a la vez. El presupuesto es ` +
      `${PRESUPUESTO_BLUR} (DESIGN_RULES -> Mapa de capas). El cristal es del ` +
      `cromo: shell y modales. Dentro del contenido va <Panel>.`
  );
});
