/**
 * Los iconos de esta rebanada.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE VIVEN ACA Y NO EN `app/iconos.tsx`.
 *
 * Los de allá son de NAVEGACIÓN: pertenecen al cromo, y el cromo lo dibuja el
 * shell. Estos son de la rebanada — dicen "efectivo", "tarjeta", "SINPE" y
 * "corregí el nombre", que son conceptos del mostrador y de ningún otro sitio.
 * Los tres de pago viven junto a `METODOS`, que es la única lista de formas de
 * pago que hay: el día que entre una cuarta, el icono se agrega en el mismo
 * renglón que su nombre.
 *
 * Es la misma frontera del README 3 aplicada a un dibujo: una vista dibuja
 * contenido, nunca cromo.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Sin librería y sin emojis. Un emoji cambia de forma en cada plataforma y no
 * toma el color del tema (DESIGN_RULES, regla 7, y lo verifica `check-diseno`);
 * una librería de iconos por tres dibujos es una dependencia que hay que
 * mantener. `currentColor` es lo que los hace responder a la paleta y a la
 * pestaña activa sin una sola línea de CSS de color.
 */
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const
};

/** Billetes: dos rectángulos corridos, que es como se ven en la mano. */
export const IconoEfectivo = () => (
  <svg {...base}>
    <rect x="2.5" y="7" width="15" height="10" rx="1.8" />
    <circle cx="10" cy="12" r="2.4" />
    <path d="M21.5 9.5v7.7a1.8 1.8 0 0 1-1.8 1.8H6.5" />
  </svg>
);

/** Tarjeta: la banda de arriba es lo que la separa de un rectángulo cualquiera. */
export const IconoTarjeta = () => (
  <svg {...base}>
    <rect x="2.5" y="5" width="19" height="14" rx="2.2" />
    <path d="M2.5 9.5h19" />
    <path d="M6 14.5h3.5" />
  </svg>
);

/**
 * SINPE: un teléfono con una flecha saliendo, porque el pago lo manda el
 * cliente desde el suyo. Un teléfono a secas se leería como "llamar".
 */
export const IconoSinpe = () => (
  <svg {...base}>
    <rect x="5" y="2.5" width="11" height="19" rx="2.2" />
    <path d="M10 18.5h1.5" />
    <path d="M18 7.5l3 3-3 3M21 10.5h-6.5" />
  </svg>
);

/**
 * MIXTO: una cuenta que se parte en dos.
 *
 * Una flecha que entra y se abre en dos salidas. No es un billete partido ni
 * dos iconos pegados: lo que distingue a este boton de los otros tres no es
 * CON QUE se paga —eso ya lo dicen ellos— sino que la cuenta se reparte.
 */
export const IconoMixto = () => (
  <svg {...base}>
    <path d="M3 12h5.5" />
    <path d="M8.5 12L14 6.5h6" />
    <path d="M8.5 12L14 17.5h6" />
    <path d="M17.5 4l2.5 2.5L17.5 9" />
    <path d="M17.5 15l2.5 2.5L17.5 20" />
  </svg>
);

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
