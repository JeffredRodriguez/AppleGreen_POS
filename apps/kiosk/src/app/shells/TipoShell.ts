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
  /**
   * CUANTAS COSAS ESPERAN EN ESA VISTA, o nada.
   *
   * Cero y ausente son lo mismo y los dos se dibujan igual —sin insignia—
   * porque un "0" al lado de un nombre es ruido que hay que leer para
   * descartar.
   *
   * Es del CROMO y no de la vista: lo que la insignia hace es traer a alguien
   * que esta en otra pantalla, y una vista que no esta montada no puede pedir
   * atencion. Hoy la usa Recordatorios; el contrato no sabe cual.
   */
  insignia?: number;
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
