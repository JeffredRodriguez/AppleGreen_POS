import type { ReactNode } from 'react';

export interface PanelProps {
  children?: ReactNode;
  /** Contraste, que es como se separa una superficie sin gastar blur. */
  nivel?: 'base' | 'panel' | 'elevada';
  className?: string;
}

/**
 * Superficie SOLIDA. Es lo que va dentro del area de contenido.
 *
 * Mapa de capas: el cristal es del cromo. Un panel de orden, una tarjeta de
 * producto y una fila de lista son esto, y se distinguen entre si por
 * contraste — no repitiendo el mismo efecto cinco veces.
 */
export function Panel({ children, nivel = 'panel', className }: PanelProps) {
  return (
    <div className={className ? `panel ${className}` : 'panel'} data-nivel={nivel}>
      {children}
    </div>
  );
}
