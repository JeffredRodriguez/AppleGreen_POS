/**
 * Iconos de navegacion, a mano.
 *
 * Sin libreria: son siete y ninguna vale una dependencia. Sin emojis
 * tampoco — regla 7 de DESIGN_RULES: un emoji cambia de forma en cada
 * plataforma y no toma el color del tema.
 *
 * Todos usan `currentColor`, que es lo que los hace responder a la paleta.
 */
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const
};

export const IconoTablero = () => (
  <svg {...base}>
    <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
    <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
    <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
    <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
  </svg>
);

export const IconoTomarOrden = () => (
  <svg {...base}>
    <rect x="4" y="3" width="16" height="18" rx="2.5" />
    <path d="M12 9v6M9 12h6" />
  </svg>
);

export const IconoOrdenes = () => (
  <svg {...base}>
    <path d="M8 6h12M8 12h12M8 18h12" />
    <path d="M3.6 6h.01M3.6 12h.01M3.6 18h.01" />
  </svg>
);

export const IconoProductos = () => (
  <svg {...base}>
    <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z" />
    <path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" />
  </svg>
);

export const IconoCaja = () => (
  <svg {...base}>
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <circle cx="12" cy="12" r="2.6" />
    <path d="M6 9.5v5M18 9.5v5" />
  </svg>
);

export const IconoReportes = () => (
  <svg {...base}>
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  </svg>
);

/**
 * LA CAMPANA de los recordatorios.
 *
 * Una campana y no un calendario: lo que la seccion hace no es mostrar fechas,
 * es AVISAR. El calendario es como se anota; la campana es para que sirve.
 */
export const IconoRecordatorios = () => (
  <svg {...base}>
    <path d="M18 9a6 6 0 1 0-12 0c0 5-2 6.5-2 6.5h16S18 14 18 9z" />
    <path d="M13.7 20a2 2 0 0 1-3.4 0" />
  </svg>
);

export const IconoAjustes = () => (
  <svg {...base}>
    <path d="M3 7h18M3 17h18" />
    <circle cx="9" cy="7" r="2.3" />
    <circle cx="16" cy="17" r="2.3" />
  </svg>
);

/* El octavo, y no es de navegacion: la tecla de borrar del teclado de PIN.
   Es la forma que ya conoce cualquiera que haya usado un cajero. */
/* ==========================================================================
   LAS PUERTAS DE AJUSTES.

   Cuatro mas, del mismo trazo que las de navegacion: en la portada de Ajustes
   cada tarjeta es una puerta, y un renglon de texto solo se lee; un dibujo se
   reconoce de lejos. Sin recuadro de color detras (regla 12).
   ========================================================================== */

export const IconoEmpleados = () => (
  <svg {...base}>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
    <path d="M16.5 7.2a3 3 0 0 1 0 5.6M18 20c0-2.2-.8-3.9-2-5" />
  </svg>
);

export const IconoImpresora = () => (
  <svg {...base}>
    <path d="M7 8V3.5h10V8" />
    <rect x="3" y="8" width="18" height="8" rx="2" />
    <path d="M7 13h10v7.5H7z" />
  </svg>
);

export const IconoActualizaciones = () => (
  <svg {...base}>
    <path d="M12 3.5v10M8.5 10l3.5 3.5L15.5 10" />
    <path d="M4 16v2.5A2 2 0 0 0 6 20.5h12a2 2 0 0 0 2-2V16" />
  </svg>
);

export const IconoRevision = () => (
  <svg {...base}>
    <path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1" />
    <path d="M20.5 4v4.5H16" />
    <path d="M8.5 12.2 11 14.7l4.5-4.8" />
  </svg>
);

/** El chevron de volver. Nunca una flecha escrita: no toma el peso del trazo. */
export const IconoVolver = () => (
  <svg {...base}>
    <path d="M14.5 5.5 8 12l6.5 6.5" />
  </svg>
);

export const IconoBorrar = () => (
  <svg {...base}>
    <path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9L3 12z" />
    <path d="M12 9.5l5 5M17 9.5l-5 5" />
  </svg>
);
