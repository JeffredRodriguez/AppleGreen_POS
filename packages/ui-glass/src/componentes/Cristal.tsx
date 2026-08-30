import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { presupuestoBlur } from './presupuestoBlur.js';

/** Las unicas etiquetas que tiene sentido que floten sobre el fondo. */
type Etiqueta = 'div' | 'aside' | 'nav' | 'header' | 'section' | 'dialog';

export interface CristalProps {
  children?: ReactNode;
  /** Etiqueta real. Un sidebar es <aside>, un modal es <dialog>. */
  como?: Etiqueta;
  className?: string;
}

/**
 * La UNICA forma de poner cristal.
 *
 * Ningun otro componente escribe `backdrop-filter`, y por eso el eje funciona
 * y el presupuesto se puede contar. Si algo dentro del area de contenido
 * quiere verse elevado, la respuesta es <Panel>, no esto.
 */
export function Cristal({ children, como = 'div', className }: CristalProps) {
  useEffect(() => {
    presupuestoBlur.registrar();
    return () => {
      presupuestoBlur.olvidar();
    };
  }, []);

  const Tag = como;
  return <Tag className={className ? `cristal ${className}` : 'cristal'}>{children}</Tag>;
}
