import { Cristal } from '@agk/ui-glass';
import type { PropsShell } from './TipoShell.js';

/**
 * El shell del mostrador.
 *
 * Un notch bar es mas lindo pero MENOS usable para alguien tomando ordenes
 * ocho horas: menos etiquetas visibles y mas clics para lo mismo. Este es el
 * que gana en la caja (DESIGN_RULES -> Shells).
 *
 * Un solo <Cristal>: es la unica frontera de blur en reposo, que es todo el
 * presupuesto (mapa de capas).
 */
export function ShellSidebar({ items, activo, alNavegar, marca, acciones, children }: PropsShell) {
  return (
    <div className="shell shell-sidebar">
      <Cristal como="aside" className="shell-barra">
        <div className="shell-marca">{marca}</div>

        <nav className="shell-nav" aria-label="Principal">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="shell-item"
              aria-current={item.id === activo ? 'page' : undefined}
              /* Late mientras haya algo esperando. Es lo que trae a alguien que
                 esta en otra pantalla; el numero solo dice cuanto. */
              data-avisa={item.insignia !== undefined && item.insignia > 0 ? 'si' : 'no'}
              onClick={() => alNavegar(item.id)}
            >
              <span className="shell-icono" aria-hidden="true">
                {item.icono}
              </span>
              <span className="shell-etiqueta">{item.etiqueta}</span>
              {item.insignia === undefined || item.insignia === 0 ? null : (
                <span className="shell-insignia">{item.insignia}</span>
              )}
            </button>
          ))}
        </nav>

        {acciones === undefined ? null : <div className="shell-acciones">{acciones}</div>}
      </Cristal>

      <main className="shell-area">{children}</main>
    </div>
  );
}
