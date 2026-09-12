import { Cristal } from '@agk/ui-glass';
import type { PropsShell } from './TipoShell.js';

/**
 * El shell del kiosko.
 *
 * MINIMO a proposito en F0: la pastilla que se desliza, el dropdown de
 * desborde y las alas SVG se terminan en F5, cuando ya se sepa como se ven
 * las siete vistas adentro. Lo que tiene que probar hoy es que la costura
 * aguanta: las mismas props, las mismas vistas, sin tocar ninguna.
 *
 * No se copio el componente de referencia: es Tailwind + shadcn con los
 * colores incrustados, trae framer-motion por un solo efecto, y la mitad es
 * responsive para movil (DESIGN_RULES -> Shells, las cinco razones).
 *
 * Con data-densidad="kiosko" este mismo shell ES la pantalla de autoservicio.
 */
export function ShellNotch({ items, activo, alNavegar, marca, acciones, children }: PropsShell) {
  return (
    <div className="shell shell-notch">
      <Cristal como="header" className="shell-notch-barra">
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
