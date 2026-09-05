/**
 * LOS ICONOS DE LAS FORMAS DE PAGO.
 *
 * Viven junto a `METODOS`, que es la unica lista de formas de pago que hay: el
 * dia que entre una cuarta, el icono se agrega en el mismo renglon que su
 * nombre.
 *
 * Estan en `shared/ui` y no en una rebanada porque los usan DOS: el mostrador
 * —que cobra una orden nueva— y las cuentas —que cobran una vieja—. Vivian en
 * `features/take-order/iconos.tsx` hasta que aparecio el segundo cliente, que
 * es cuando la regla 1 del README 3 lo pide.
 *
 * Sin libreria y sin emojis. Un emoji cambia de forma en cada plataforma y no
 * toma el color del tema (DESIGN_RULES, regla 7, y lo verifica `check-diseno`);
 * una libreria de iconos por cuatro dibujos es una dependencia que hay que
 * mantener. `currentColor` es lo que los hace responder a la paleta y al boton
 * encendido sin una sola linea de CSS de color.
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
