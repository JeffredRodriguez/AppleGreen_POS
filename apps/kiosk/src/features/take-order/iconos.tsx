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
