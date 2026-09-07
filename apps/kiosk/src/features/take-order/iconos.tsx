/**
 * Los iconos de esta rebanada.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE VIVEN ACA Y NO EN `app/iconos.tsx`.
 *
 * Los de allá son de NAVEGACIÓN: pertenecen al cromo, y el cromo lo dibuja el
 * shell. Este es de la rebanada — dice "corregí el nombre", que es un concepto
 * del mostrador y de ningún otro sitio.
 *
 * Es la misma frontera del README 3 aplicada a un dibujo: una vista dibuja
 * contenido, nunca cromo.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * LOS TRES DE PAGO YA NO ESTAN ACA. Se fueron a `shared/ui/iconosDePago.tsx`
 * con el panel de cobro, porque desde que las cuentas abiertas también se
 * cobran los usan dos rebanadas. El lápiz se quedó: lo usa el mostrador y
 * nadie más.
 *
 * Sin librería y sin emojis. Un emoji cambia de forma en cada plataforma y no
 * toma el color del tema (DESIGN_RULES, regla 7, y lo verifica `check-diseno`);
 * una librería de iconos por un dibujo es una dependencia que hay que
 * mantener. `currentColor` es lo que lo hace responder a la paleta sin una
 * sola línea de CSS de color.
 */
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const
};

/**
 * EL LAPIZ DE CORREGIR EL NOMBRE.
 *
 * Un lápiz y no una palabra: va pegado al nombre del cliente en la cabecera de
 * la orden, donde el espacio es de una línea y "Editar" al lado de "Conrad"
 * pesa más que el nombre.
 */
export const IconoLapiz = () => (
  <svg {...base}>
    <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
    <path d="M13.5 6.5l4 4" />
  </svg>
);

/**
 * EL BASURERO: vaciar la orden entera.
 *
 * Va solo, sin palabra al lado, porque vive en la cabecera de la orden — donde
 * el título ya ocupa la línea. Un basurero es de los pocos dibujos que no
 * necesitan etiqueta: la tapa y el cuerpo se reconocen a cualquier tamaño. El
 * `aria-label` del botón dice lo que hace, que es lo que lee quien no lo ve.
 */
export const IconoBasurero = () => (
  <svg {...base}>
    <path d="M4 7h16" />
    <path d="M10 4h4" />
    <path d="M6 7l1 12.5A1.5 1.5 0 0 0 8.5 21h7a1.5 1.5 0 0 0 1.5-1.5L18 7" />
    <path d="M10 11v6M14 11v6" />
  </svg>
);

/**
 * LA ETIQUETA DEL DESCUENTO.
 *
 * Reemplaza al botón de ancho completo que decía "Aplicar un descuento" en
 * medio de la orden. Es el dibujo de una etiqueta de precio con su agujero, que
 * es lo que se le cuelga a algo para decir cuánto cuesta — y acá, cuánto menos.
 */
export const IconoEtiqueta = () => (
  <svg {...base}>
    <path d="M3.5 12.8V4.5a1 1 0 0 1 1-1h8.3a1 1 0 0 1 .7.3l7 7a1 1 0 0 1 0 1.4l-8.3 8.3a1 1 0 0 1-1.4 0l-7-7a1 1 0 0 1-.3-.7z" />
    <path d="M7.5 7.5h.01" />
  </svg>
);

/**
 * SUMAR UNA NOTA. Un signo de mas, del mismo trazo que los demas, para que
 * "Agregar una nota" se vea como un control y no como texto tenue suelto.
 */
export const IconoMas = () => (
  <svg {...base}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/**
 * LA NOTA DE TODA LA ORDEN.
 *
 * Una hoja con renglones, que es lo que se le cuelga a un pedido para decir
 * algo que los productos no dicen. Se distingue de la etiqueta del descuento
 * —el otro atajo de la misma fila— por la silueta: rectangulo con renglones
 * contra rombo con agujero, dos formas que no se confunden ni a 13px.
 */
export const IconoNota = () => (
  <svg {...base}>
    <path d="M5.5 3.5h13a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" />
    <path d="M8 8h8M8 12h8M8 16h5" />
  </svg>
);
