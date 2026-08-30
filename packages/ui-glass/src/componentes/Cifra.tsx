import type { ReactNode } from 'react';

export interface CifraProps {
  /** Ya formateada. Formatear colones es de @agk/core, no del kit. */
  children: ReactNode;
  tamano?: 'tenue' | 'normal' | 'total';
}

/**
 * Digitos de ancho fijo. Sin esto la columna de totales baila con cada
 * actualizacion, que es el requisito que decidio la tipografia (decision 1).
 */
export function Cifra({ children, tamano = 'normal' }: CifraProps) {
  return (
    <span className="cifra" data-tamano={tamano}>
      {children}
    </span>
  );
}
