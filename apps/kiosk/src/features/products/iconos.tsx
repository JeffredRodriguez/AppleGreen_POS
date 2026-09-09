/**
 * Los tres dibujos de esta rebanada.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE VIVEN ACA Y NO EN `app/iconos.tsx`.
 *
 * Los de allá son de NAVEGACIÓN: pertenecen al cromo, y el cromo lo dibuja el
 * shell. Estos son del catálogo —la papelera, el hueco de la foto, el desplegable
 * de la categoría— y no significan nada fuera de esta pantalla. Es la frontera
 * del README 3 aplicada a un dibujo.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Sin librería y sin emojis: un emoji cambia de forma en cada plataforma y no
 * toma el color del tema (DESIGN_RULES regla 13, y lo verifica `check-diseno`).
 * `currentColor` es lo que los hace responder a la paleta sin una línea de CSS
 * de color.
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
 * EL BASURERO: lo eliminado.
 *
 * Reemplaza a la casilla "Ver lo eliminado", que estaba al lado del buscador
 * —donde se busca lo que SÍ se vende— y prendía filas tachadas en medio de la
 * lista del día a día. Ahora es una puerta a otra pantalla, arriba con las
 * demás acciones. Un basurero es de los pocos dibujos que se reconocen sin
 * etiqueta: la tapa y el cuerpo se leen a cualquier tamaño. El `aria-label` del
 * botón dice lo que hace, que es lo que oye quien no lo ve.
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
 * EL HUECO DE LA FOTO.
 *
 * Va adentro del cuadro punteado del editor, encima de la palabra "Sin foto".
 * El cuadro solo se leía como un error de carga; con el dibujo de una foto
 * adentro se lee como lo que es: el sitio donde va una, todavía vacío.
 */
export const IconoFoto = () => (
  <svg {...base}>
    <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
    <circle cx="8.5" cy="10" r="1.6" />
    <path d="M4 17.5l4.7-4.4a2 2 0 0 1 2.7 0l4.1 3.9M14.5 15l1.7-1.6a2 2 0 0 1 2.7 0L21 15.4" />
  </svg>
);

/**
 * LA FLECHA DEL DESPLEGABLE.
 *
 * El `<select>` del sistema dibuja la suya, y esa no responde a ningún token:
 * en la paleta oscura queda un triángulo gris de Windows pegado a un campo
 * verde noche. Se apaga con `appearance: none` y se pone esta, que es la misma
 * forma en `currentColor`.
 */
export const IconoFlecha = () => (
  <svg {...base} aria-hidden="true">
    <path d="M6 9.5l6 6 6-6" />
  </svg>
);
