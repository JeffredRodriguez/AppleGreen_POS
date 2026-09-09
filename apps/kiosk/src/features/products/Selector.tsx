import { useId } from 'react';
import { IconoFlecha } from './iconos.js';

/**
 * UNA LISTA DESPLEGABLE QUE SE PARECE AL RESTO DE LA PANTALLA.
 *
 * El `<select>` del sistema trae su propia flecha y su propio alto, y ninguno
 * de los dos responde a un token: al lado de un `<Campo>` del kit queda un
 * control de Windows pegado a uno de Apple Green. Acá el elemento sigue siendo
 * un `<select>` —el desplegable nativo es el que funciona con teclado, con
 * lector de pantalla y con un dedo en una pantalla táctil— y lo único que se
 * cambia es cómo se ve la caja cerrada.
 *
 * Vive en la rebanada y no en `@agk/ui-glass` porque hoy lo usan tres sitios y
 * los tres son Productos: los dos filtros del catálogo y la categoría del
 * editor. Sube al kit el día que lo pida otra rebanada (README 3, regla 1).
 */
export interface SelectorProps<V extends string> {
  etiqueta: string;
  value: V;
  opciones: readonly { valor: V; texto: string }[];
  onChange: (valor: V) => void;
}

export function Selector<V extends string>({
  etiqueta,
  value,
  opciones,
  onChange
}: SelectorProps<V>) {
  const id = useId();

  return (
    <div className="selector">
      <label htmlFor={id}>{etiqueta}</label>
      <div className="selector-caja">
        <select id={id} value={value} onChange={(evento) => onChange(evento.target.value as V)}>
          {opciones.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.texto}
            </option>
          ))}
        </select>
        <span className="selector-flecha">
          <IconoFlecha />
        </span>
      </div>
    </div>
  );
}
