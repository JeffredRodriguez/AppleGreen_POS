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
export const IconoBorrar = () => (
  <svg {...base}>
    <path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9L3 12z" />
    <path d="M12 9.5l5 5M17 9.5l-5 5" />
  </svg>
);
