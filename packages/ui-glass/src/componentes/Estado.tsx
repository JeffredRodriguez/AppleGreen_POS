import type { ReactNode } from 'react';

export interface EstadoProps {
  children?: ReactNode;
  /**
   * `barra` para listas: todas caen en la misma columna y el ojo escanea la
   * columna, no fila por fila. `punto` para un indicador unico y ambiente.
   */
  forma: 'barra' | 'punto';
  tono?: 'neutro' | 'ok' | 'aviso' | 'error';
  /**
   * Fuerza el punto hueco. `error` ya lo es: hueco vs relleno se distingue sin
   * color, que importa si quien mira no separa verde de rojo.
   */
  hueco?: boolean;
}

/**
 * El kit no sabe que es una orden ni que es la cola de subida (README 3).
 * Quien lo usa elige la forma; el componente solo sabe dibujarla.
 */
export function Estado({ children, forma, tono = 'neutro', hueco = false }: EstadoProps) {
  return (
    <span className="estado" data-forma={forma} data-tono={tono} data-hueco={hueco ? 'si' : 'no'}>
      {children}
    </span>
  );
}
