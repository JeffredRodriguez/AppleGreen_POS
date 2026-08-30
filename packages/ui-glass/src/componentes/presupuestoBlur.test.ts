import { describe, expect, it, vi } from 'vitest';
import { creaPresupuesto, PRESUPUESTO_BLUR } from './presupuestoBlur.js';

describe('presupuesto de blur', () => {
  it('no avisa mientras se respeta el presupuesto', () => {
    const avisar = vi.fn();
    const p = creaPresupuesto(avisar);
    for (let i = 0; i < PRESUPUESTO_BLUR; i++) p.registrar();
    expect(p.vivos).toBe(PRESUPUESTO_BLUR);
    expect(avisar).not.toHaveBeenCalled();
  });

  it('avisa al pasarse, que es el caso de un modal sobre dos cristales', () => {
    const avisar = vi.fn();
    const p = creaPresupuesto(avisar);
    for (let i = 0; i <= PRESUPUESTO_BLUR; i++) p.registrar();
    expect(avisar).toHaveBeenCalledWith(PRESUPUESTO_BLUR + 1);
  });

  it('vuelve a callarse cuando el modal se cierra', () => {
    const avisar = vi.fn();
    const p = creaPresupuesto(avisar);
    for (let i = 0; i <= PRESUPUESTO_BLUR; i++) p.registrar();
    p.olvidar();
    avisar.mockClear();
    p.registrar();
    expect(avisar).toHaveBeenCalledTimes(1);
  });

  // Sin esto, un desmontaje doble deja el contador negativo y el aviso no
  // vuelve a saltar nunca: el guardia queda apagado sin que nadie lo note.
  it('nunca baja de cero', () => {
    const p = creaPresupuesto(() => {});
    p.olvidar();
    p.olvidar();
    expect(p.vivos).toBe(0);
    for (let i = 0; i < PRESUPUESTO_BLUR; i++) p.registrar();
    expect(p.vivos).toBe(PRESUPUESTO_BLUR);
  });
});

describe('a donde se reporta', () => {
  it('el reportero se puede cambiar, pero el contador no se puede apagar', async () => {
    const modulo = await import('./presupuestoBlur.js');
    const visto: number[] = [];
    modulo.reportarPresupuestoBlur((v) => visto.push(v));

    for (let i = 0; i <= PRESUPUESTO_BLUR; i++) modulo.presupuestoBlur.registrar();
    expect(visto).toEqual([PRESUPUESTO_BLUR + 1]);
    expect(modulo.presupuestoBlur.vivos).toBe(PRESUPUESTO_BLUR + 1);

    for (let i = 0; i <= PRESUPUESTO_BLUR; i++) modulo.presupuestoBlur.olvidar();
    expect(modulo.presupuestoBlur.vivos).toBe(0);
  });
});
