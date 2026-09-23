import { can } from '@agk/core';
import type { Actualizaciones } from './puente.js';

/**
 * QUÉ HAY ADENTRO DE AJUSTES, Y CÓMO ESTÁ CADA COSA (TESTING capa 3).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * UN PANEL DE AJUSTES NO ES UNA PÁGINA LARGA: ES UNA PORTADA.
 *
 * Las cinco secciones estaban una debajo de otra en un solo scroll, así que
 * entrar a cambiar la impresora obligaba a pasar por la reconciliación entera,
 * y una PC con algo rechazado se veía igual que una PC sana hasta que alguien
 * bajara lo suficiente.
 *
 * Con una portada hay cuatro puertas, y —esta es la parte que la hace útil—
 * cada puerta dice cómo está lo de adentro ANTES de abrirla. Un panel que
 * obliga a abrir las cuatro para encontrar el problema no es mejor que el
 * scroll: es el mismo scroll con más clics.
 * ────────────────────────────────────────────────────────────────────────────
 */

export const SECCIONES_DE_AJUSTES = [
  'empleados',
  'impresora',
  'actualizaciones',
  'revision'
] as const;

export type SeccionDeAjustes = (typeof SECCIONES_DE_AJUSTES)[number];

export interface LaSeccion {
  id: SeccionDeAjustes;
  titulo: string;
  /** Qué se hace adentro, en una frase. Va debajo del título, en la portada. */
  explicacion: string;
  /** El permiso que hace falta. `null` si la ve cualquiera. */
  permiso: string | null;
}

const TODAS: readonly LaSeccion[] = [
  {
    id: 'empleados',
    titulo: 'Empleados',
    explicacion: 'Quién puede entrar, con qué PIN y quién es dueño.',
    // La ÚNICA celda de la matriz que separa a los dos roles (README 5.8).
    permiso: 'manage-employees'
  },
  {
    id: 'impresora',
    titulo: 'Impresora',
    explicacion: 'Por dónde salen los tickets de cada venta.',
    permiso: null
  },
  {
    id: 'actualizaciones',
    titulo: 'Actualizaciones',
    explicacion: 'La versión instalada y la que viene.',
    permiso: null
  },
  {
    id: 'revision',
    titulo: 'Revisión del día',
    explicacion: 'Comparar esta computadora con el servidor, y lo que quedó sin subir.',
    permiso: null
  }
];

/**
 * Las que ese rol puede abrir.
 *
 * Se decide con `can` y nunca con un `if (rol === 'owner')` suelto: es la misma
 * matriz que alimenta las policies del servidor, y repetirla a mano acá es
 * cómo las dos se separan sin que nadie se entere.
 */
export function seccionesQueVe(rol: string): LaSeccion[] {
  return TODAS.filter((s) => s.permiso === null || can(rol, s.permiso));
}

/* ==========================================================================
   CÓMO ESTÁ CADA UNA.
   ========================================================================== */

export type Tono = 'ok' | 'aviso' | 'neutro';

export interface ComoEsta {
  texto: string;
  tono: Tono;
}

/**
 * LO QUE SE PUEDE SABER SIN ABRIR NADA.
 *
 * `null` es "todavía no se sabe" y NO "no hay": la diferencia importa, porque
 * un buzón que todavía no contestó no puede decir "nada rechazado". Mientras
 * sea `null`, la puerta no afirma nada.
 */
export interface LoQueSeSabe {
  /** Cuántas personas dadas de alta y sin borrar. */
  empleados: number | null;
  /** Cuántas cosas rechazó el servidor y siguen sin resolver. */
  rechazadas: number | null;
  /** Cómo salen los tickets, ya dicho en palabras. */
  impresora: string | null;
  /** Cuántos tickets esperan a la impresora. */
  enLaCola: number | null;
  actualizacion: Actualizaciones['estado'] | null;
}

export const NADA_SE_SABE: LoQueSeSabe = {
  empleados: null,
  rechazadas: null,
  impresora: null,
  enLaCola: null,
  actualizacion: null
};

const COMO_VA_LA_ACTUALIZACION: Readonly<Record<Actualizaciones['estado'], ComoEsta>> = {
  unsupported: { texto: 'Corre desde el código, no desde el instalador', tono: 'neutro' },
  idle: { texto: 'Sin buscar todavía', tono: 'neutro' },
  checking: { texto: 'Buscando…', tono: 'neutro' },
  'up-to-date': { texto: 'Está al día', tono: 'ok' },
  available: { texto: 'Hay una versión nueva', tono: 'aviso' },
  downloading: { texto: 'Bajando la versión nueva', tono: 'neutro' },
  ready: { texto: 'Lista para instalarse', tono: 'aviso' },
  error: { texto: 'No se pudo buscar', tono: 'aviso' }
};

/**
 * La línea de estado de una puerta, o `null` si esa puerta todavía no sabe
 * nada de lo suyo.
 */
export function comoEsta(id: SeccionDeAjustes, datos: LoQueSeSabe): ComoEsta | null {
  switch (id) {
    case 'empleados':
      if (datos.empleados === null) return null;
      return {
        texto:
          datos.empleados === 1 ? '1 persona puede entrar' : `${String(datos.empleados)} personas pueden entrar`,
        tono: 'neutro'
      };

    case 'impresora': {
      if (datos.impresora === null) return null;
      // LO QUE ESPERA MANDA SOBRE LO ELEGIDO: una impresora bien configurada
      // con nueve tickets atorados no está "bien", y ese es justo el caso que
      // alguien tiene que ver sin abrir la puerta (README 5.7).
      const esperando = datos.enLaCola ?? 0;
      if (esperando > 0) {
        return {
          texto:
            esperando === 1
              ? '1 ticket esperando a la impresora'
              : `${String(esperando)} tickets esperando a la impresora`,
          tono: 'aviso'
        };
      }
      return { texto: datos.impresora, tono: 'neutro' };
    }

    case 'actualizaciones':
      if (datos.actualizacion === null) return null;
      return COMO_VA_LA_ACTUALIZACION[datos.actualizacion];

    case 'revision':
      if (datos.rechazadas === null) return null;
      if (datos.rechazadas === 0) return { texto: 'Nada rechazado', tono: 'ok' };
      return {
        texto:
          datos.rechazadas === 1
            ? '1 cosa rechazada sin resolver'
            : `${String(datos.rechazadas)} cosas rechazadas sin resolver`,
        tono: 'aviso'
      };
  }
}

/**
 * CUÁNTAS PUERTAS TIENEN ALGO QUE ATENDER.
 *
 * Es el número que va arriba del todo: entrar a Ajustes y leer "todo en orden"
 * —o "2 cosas que mirar"— es la respuesta que alguien viene a buscar, y las
 * cuatro tarjetas son el detalle.
 */
export function cuantoHayQueMirar(rol: string, datos: LoQueSeSabe): number {
  return seccionesQueVe(rol).filter((s) => comoEsta(s.id, datos)?.tono === 'aviso').length;
}
