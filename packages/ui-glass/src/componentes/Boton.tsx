import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface BotonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  children?: ReactNode;
  /** `acento` es UNO por pantalla: si hay dos acentos, no hay ninguno. */
  variante?: 'normal' | 'acento' | 'fantasma' | 'peligro';
  ancho?: 'auto' | 'completo';
  /** `principal` es la accion de cobrar: mas alta y mas grande. */
  peso?: 'normal' | 'principal';
}

/**
 * La altura sale de `--d-toque`, del eje de densidad. El mismo boton mide
 * 38px en el mostrador y 64px en el kiosko sin que el componente se entere.
 */
export function Boton({
  children,
  variante = 'normal',
  ancho = 'auto',
  peso = 'normal',
  type = 'button',
  ...resto
}: BotonProps) {
  return (
    <button
      className="boton"
      type={type}
      data-variante={variante}
      data-ancho={ancho}
      data-peso={peso}
      {...resto}
    >
      {children}
    </button>
  );
}
