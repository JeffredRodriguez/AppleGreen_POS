import type { ReactNode } from 'react';
import type { ViewId } from '../navigation.js';

/**
 * EL CONTRATO DE SHELL.
 *
 * Dos estructuras —barra lateral y notch— con la MISMA interfaz. No son un
 * tema: un tema pinta y nunca reordena, y cambiar de una a otra mueve la
 * navegacion de sitio (DESIGN_RULES -> Shells).
 *
 * La regla que hace que esto no explote:
 *
 *   Una vista dibuja contenido, nunca cromo.
 *
 * Una vista no sabe que existe una barra lateral, no sabe su ancho, y no pone
 * margenes para esquivarla. Si escribe `margin-left: 240px` porque "ahi esta
 * el sidebar", queda rota en notch para siempre. Lo cuida
 * scripts/check-shells.mjs.
 */

export interface ItemNavegacion {
  id: ViewId;
  etiqueta: string;
  icono: ReactNode;
}

export interface PropsShell {
  items: readonly ItemNavegacion[];
  activo: ViewId;
  alNavegar: (id: ViewId) => void;
  /** La marca del negocio. */
  marca: ReactNode;
  /** Estado de sincronizacion, turno de caja, usuario. */
  acciones?: ReactNode;
  /** La vista. Recibe un area y no sabe nada mas. */
  children: ReactNode;
}

/** Cualquier shell es esto y nada mas. */
export type Shell = (props: PropsShell) => ReactNode;

export const TIPOS_SHELL = ['sidebar', 'notch'] as const;
export type TipoShell = (typeof TIPOS_SHELL)[number];
