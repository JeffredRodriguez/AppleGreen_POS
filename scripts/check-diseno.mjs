/**
 * Que la lista de revision de DESIGN_RULES.md no dependa de que alguien mire.
 *
 * DESIGN_RULES termina con una lista de 16 puntos que "se agrega al PR de
 * cualquier cambio visual". Una lista que se corre a mano se corre la primera
 * vez y despues no: es la misma clase de promesa que este repo ya rompio dos
 * veces —"aca no se copia ninguno" con once lineas copiadas debajo, "seis
 * vistas" con siete en navigation.ts—, y se arregla igual, en CI.
 *
 * Siete de los 16 puntos tienen una definicion mecanica. Estos son esos siete.
 * Los otros nueve necesitan ojos (¿este subtitulo gris es relleno o dice algo?)
 * y siguen siendo de la revision humana; la salida de abajo los nombra para que
 * nadie los lea como cubiertos.
 *
 * Varios de los siete ya se cumplen y nunca se rompieron —el radio jamas se
 * escribio crudo, nunca entro un emoji— y por eso mismo valen: lo que protegen
 * es el dia que alguien con prisa escriba el primero.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const RAIZ = process.cwd();
const PRIMITIVOS = 'packages/ui-glass/src/tokens/primitivos.css';

const normaliza = (p) => p.split(sep).join('/');

/* --- Regla 1: cero morado ---------------------------------------------------
   El morado de Tailwind es el delator numero uno. En OKLCH vive entre 275 y 345
   grados; la paleta 'carbon' esta en 250 y 230, que es azul y queda afuera con
   margen. La croma minima evita marcar un neutro casi gris que por casualidad
   cayo en ese hue. */
const MORADO_DESDE = 275;
const MORADO_HASTA = 345;
const CROMA_VISIBLE = 0.02;
const OKLCH = /\bokl(?:ch|ab)\s*\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)/g;
const HUE_DE_MARCA = /--(?:marca|acento)-hue:\s*([0-9.]+)/g;

/* --- Regla 3: ningun neutro con los tres canales iguales -------------------- */
const NEUTRO = /--n-\d+:\s*okl(?:ch|ab)\s*\(\s*[0-9.]+\s+([0-9.]+)/g;
const GRIS_PURO = /#([0-9a-fA-F]{2})\1\1\b|rgba?\(\s*(\d+)\s*,\s*\2\s*,\s*\2\s*[,)]/g;

/* --- Regla 5: sin tracking apretado en titulares ---------------------------- */
const TRACKING = /letter-spacing:\s*-/g;

/* --- Regla 13: sin emojis como iconos --------------------------------------- */
const EMOJI = /\p{Extended_Pictographic}/gu;

/* --- Regla 10: sin resplandor de color bajo los botones ---------------------
   "Resplandor" es una sombra hacia afuera teñida con un color de acento o de
   estado. La del cristal usa --cri-sombra y es un drop shadow neutro: esa si
   va. `inset` tampoco es resplandor — es el aro del punto hueco. */
const SOMBRA = /box-shadow:[^;}]*/g;
const TENIDA = /--(?:acc|a-\d+|estado-|ok|err|avi|dinero)/;

/* --- Regla 15: radios variados, no 16px en todo -----------------------------
   Un radio crudo es como se llega a "16px en todo": nadie lo decide, se copia
   del de al lado. La escala vive en primitivos, y ahi si son numeros. */
const RADIO_CRUDO = /border-radius:\s*[0-9.]+(?:px|rem|em)/g;

/* --- El cristal es del cromo ------------------------------------------------
   "Nada dentro del area de contenido lo lleva." El kit lo define, los dos
   shells y el login lo usan, y el banco lo exhibe porque para eso es un banco.
   Cualquier otro archivo que escriba backdrop-filter o monte un <Cristal> ya se
   lo llevo adentro del contenido. */
const CRISTAL = /backdrop-filter|<Cristal[\s/>]/g;
const PUEDE_CRISTAL = [
  'packages/ui-glass/',
  'apps/kiosk/src/app/shells/',
  'apps/kiosk/src/app/Login.tsx',
  'apps/kiosk/src/app/login.css',
  'apps/kiosk/banco/'
];

const sinComentarios = (t) =>
  t
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/[^\n]*/gm, (m) => ' '.repeat(m.length));

export function revisar(archivos) {
  const problemas = [];

  for (const { rel, texto: crudo } of archivos) {
    const p = normaliza(rel);
    const texto = sinComentarios(crudo);
    const esPrimitivos = p === PRIMITIVOS;
    const marcar = (i, msg) => problemas.push(`${p}:${texto.slice(0, i).split('\n').length}  ${msg}`);

    for (const m of texto.matchAll(OKLCH)) {
      const [, , c, h] = m;
      if (Number(c) >= CROMA_VISIBLE && Number(h) >= MORADO_DESDE && Number(h) <= MORADO_HASTA) {
        marcar(m.index, `morado (hue ${h}) — regla 1: cero morado`);
      }
    }
    for (const m of texto.matchAll(HUE_DE_MARCA)) {
      const h = Number(m[1]);
      if (h >= MORADO_DESDE && h <= MORADO_HASTA) {
        marcar(m.index, `hue de marca ${h} cae en morado — regla 1`);
      }
    }
    for (const m of texto.matchAll(NEUTRO)) {
      if (Number(m[1]) === 0) marcar(m.index, 'neutro sin matiz — regla 3: nada de gris puro');
    }
    for (const m of texto.matchAll(GRIS_PURO)) {
      marcar(m.index, `'${m[0]}' tiene los tres canales iguales — regla 3`);
    }
    for (const m of texto.matchAll(TRACKING)) {
      marcar(m.index, 'tracking negativo — regla 5');
    }
    for (const m of texto.matchAll(EMOJI)) {
      marcar(m.index, `emoji '${m[0]}' — regla 13: los iconos son iconos`);
    }
    for (const m of texto.matchAll(SOMBRA)) {
      if (!/inset/.test(m[0]) && TENIDA.test(m[0])) {
        marcar(m.index, 'sombra teñida de acento o estado — regla 10: sin resplandor');
      }
    }
    if (!esPrimitivos) {
      for (const m of texto.matchAll(RADIO_CRUDO)) {
        marcar(m.index, `'${m[0]}' — regla 15: usa un token de la escala de radios`);
      }
    }
    if (!PUEDE_CRISTAL.some((d) => p.startsWith(d))) {
      for (const m of texto.matchAll(CRISTAL)) {
        marcar(m.index, `'${m[0].trim()}' — el cristal es del cromo, no del contenido`);
      }
    }
  }
  return problemas;
}

function recolectar(dir, acc = []) {
  let entradas;
  try {
    entradas = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const e of entradas) {
    // 'release' es lo que arma electron-builder: 400 MB de binarios de
    // Chromium con sus licencias, donde cada '#def' de un HTML de terceros
    // se leia como un color crudo nuestro. Hoy la salida vive fuera del
    // repo, pero un build a medias deja restos aca y hay que ignorarlos.
    if (
      e === 'node_modules' ||
      e === 'dist' ||
      e === 'out' ||
      e === 'release' ||
      e === '.git'
    )
      continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) recolectar(p, acc);
    else if (/[.](css|tsx|ts)$/.test(e)) acc.push(p);
  }
  return acc;
}

// ── El arbol de verdad ──────────────────────────────────────────────────
const REALES = [join('apps'), join('packages')]
  .flatMap((d) => recolectar(join(RAIZ, d)))
  .map((f) => ({ rel: relative(RAIZ, f), texto: readFileSync(f, 'utf8') }));

const reales = revisar(REALES);
if (reales.length) {
  console.error('La revision de DESIGN_RULES no pasa:\n');
  for (const p of reales) console.error('  ' + p);
  console.error(`\n${reales.length} problema(s).`);
  process.exit(1);
}
console.log(`  la revision pasa: 7 puntos mecanicos sobre ${REALES.length} archivos`);
console.log('  siguen a ojo: subtitulo de relleno, pastilla sobre el titular, presupuesto');
console.log('  de blur, y que se vea bien en los dos shells y las dos variantes de cristal');

// ── Y que las reglas fallen cuando deben fallar ─────────────────────────
const CASOS = [
  {
    nombre: 'el morado de siempre',
    rel: 'packages/ui-glass/src/tokens/primitivos.css',
    texto: '  --a-50: oklch(0.6 0.23 295);'
  },
  {
    nombre: 'una paleta entera en morado',
    rel: 'packages/ui-glass/src/tokens/ejes.css',
    texto: "[data-paleta='mal'] { --marca-hue: 300; --acento-hue: 300; }"
  },
  {
    nombre: 'un neutro gris puro',
    rel: 'packages/ui-glass/src/tokens/primitivos.css',
    texto: '  --n-30: oklch(0.34 0 149);'
  },
  {
    nombre: 'un gris de tres canales iguales',
    rel: 'apps/kiosk/src/app/app.css',
    texto: '.x { color: #808080; }'
  },
  {
    nombre: 'tracking apretado en un titular',
    rel: 'apps/kiosk/src/app/app.css',
    texto: 'h1 { letter-spacing: -0.02em; }'
  },
  {
    nombre: 'un emoji de icono',
    rel: 'apps/kiosk/src/app/iconos.tsx',
    texto: 'export const Caja = () => <span>\u{1F4B0}</span>;'
  },
  {
    nombre: 'resplandor bajo un boton',
    rel: 'packages/ui-glass/src/componentes.css',
    texto: '.boton { box-shadow: 0 0 20px var(--acc); }'
  },
  {
    nombre: 'un radio escrito a mano',
    rel: 'apps/kiosk/src/app/login.css',
    texto: '.login-tarjeta { border-radius: 16px; }'
  },
  {
    nombre: 'una vista con cristal adentro',
    rel: 'apps/kiosk/src/features/orders/Tablero.tsx',
    texto: 'export const T = () => <Cristal>hola</Cristal>;'
  }
];

let fallos = 0;
for (const caso of CASOS) {
  if (revisar([caso]).length === 0) {
    console.error(`  NO DETECTADA: ${caso.nombre} — la regla no protege nada`);
    fallos++;
  } else {
    console.log(`  ${caso.nombre}: detectada`);
  }
}

// Y que lo que SI vale no se pueda marcar, o la regla seria inservible.
const ACEPTADOS = [
  {
    nombre: 'el azul de carbon',
    rel: 'packages/ui-glass/src/tokens/ejes.css',
    texto: "[data-paleta='carbon'] { --marca-hue: 250; --acento-hue: 230; }"
  },
  {
    nombre: 'el aro del punto hueco',
    rel: 'packages/ui-glass/src/componentes.css',
    texto: '.estado::before { box-shadow: inset 0 0 0 2px var(--estado-color); }'
  },
  {
    nombre: 'la sombra neutra del cristal',
    rel: 'packages/ui-glass/src/tokens/ejes.css',
    texto: '.cristal { box-shadow: 0 16px 40px var(--cri-sombra); }'
  },
  {
    nombre: 'el cristal en un shell',
    rel: 'apps/kiosk/src/app/shells/ShellNotch.tsx',
    texto: 'export const S = () => <Cristal como="header">x</Cristal>;'
  }
];
for (const caso of ACEPTADOS) {
  const p = revisar([caso]);
  if (p.length !== 0) {
    console.error(`  FALSO POSITIVO: ${caso.nombre} — ${p[0]}`);
    fallos++;
  } else {
    console.log(`  ${caso.nombre}: aceptado`);
  }
}

if (fallos) {
  console.error(`\n${fallos} regla(s) no protegen lo que dicen.`);
  process.exit(1);
}
console.log('\nLas reglas de diseño fallan cuando deben fallar.');
