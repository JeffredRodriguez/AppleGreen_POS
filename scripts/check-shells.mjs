/**
 * Que la costura entre las dos estructuras aguante.
 *
 * DESIGN_RULES -> Shells: "una vista dibuja contenido, nunca cromo". Una vista
 * que escribe `margin-left: 240px` porque "ahi esta el sidebar" queda rota en
 * notch para siempre, y no se nota hasta que alguien cambia de shell — que
 * puede ser meses despues, en la maquina del cliente.
 *
 * Es la misma clase de fuga que un color escrito a mano, y se previene igual:
 * en CI, no en una revision.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const RAIZ = process.cwd();
const SHELLS = join('apps', 'kiosk', 'src', 'app', 'shells');
/** Donde viven las vistas. app/ es cromo por definicion; esto no. */
const VISTAS = [join('apps', 'kiosk', 'src', 'features'), join('apps', 'kiosk', 'src', 'shared')];

const normaliza = (p) => p.split(sep).join('/');
/** Limite de palabra sin barras, por lo de arriba. */
const NO_PALABRA = '[^A-Za-z0-9_]';
/** '.shell-x', '--shell-x' o "shell-x" en cualquier comilla. Los prefijos se
    arman con codigos de caracter para no escribir ni una barra. */
const PREFIJOS = '[.' + String.fromCharCode(39, 34, 96) + ']';
const CROMO = new RegExp(`(?:--|${PREFIJOS})(shell-[a-z-]+)`, 'g');
const sinComentarios = (t) =>
  t
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/[^\n]*/gm, (m) => ' '.repeat(m.length));

function archivos(dir, acc = []) {
  let entradas;
  try {
    entradas = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const e of entradas) {
    // 'out' es la salida de electron-vite: el CSS del shell, ya empaquetado,
    // se leeria como una vista nombrando clases del cromo.
// 'release' por lo mismo que en check-tokens: un build a medias deja
    // 400 MB de Chromium adentro del repo, y escanearlos tarda minutos.
    if (e === 'node_modules' || e === 'dist' || e === 'out' || e === 'release') continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) archivos(p, acc);
    else if (/[.](css|tsx|ts)$/.test(e)) acc.push(p);
  }
  return acc;
}

/** Los nombres de prop del contrato, leidos del contrato — no copiados aca. */
export function propsDelContrato(texto) {
  const m = texto.match(/export interface PropsShell\s*\{([\s\S]*?)\n\}/);
  if (!m) return [];
  return [...m[1].matchAll(/^\s{2}([a-zA-Z]+)\??:/gm)].map((x) => x[1]);
}

export function revisar(archivos, contrato) {
  const problemas = [];
  const props = propsDelContrato(contrato);
  if (props.length === 0) problemas.push('TipoShell.ts: no se pudo leer PropsShell');

  for (const { rel, texto: crudo } of archivos) {
    const p = normaliza(rel);
    const texto = sinComentarios(crudo);
    const esShell = p.startsWith(normaliza(SHELLS) + '/');
    const esVista = VISTAS.some((v) => p.startsWith(normaliza(v) + '/'));

    // 1. El vocabulario del cromo es del cromo. Si una vista nombra una clase
    //    del shell, ya se acoplo a un shell concreto.
    if (!esShell) {
      for (const m of texto.matchAll(CROMO)) {
        problemas.push(`${p}  usa '${m[1]}' fuera de app/shells/ — el cromo es del shell`);
      }
    }

    // 2. Una vista que se aduena de la ventana no cabe en el otro shell. En
    //    Electron ademas choca con la barra de titulo y el aviso del updater.
    if (esVista) {
      for (const m of texto.matchAll(/position:\s*fixed|100vw|100vh/g)) {
        problemas.push(`${p}  usa '${m[0]}' — una vista dibuja contenido, nunca cromo`);
      }
    }

    // 3. Un shell que ignora una prop del contrato compila igual y pierde la
    //    funcion en silencio: el otro shell la muestra y este no.
    const esImplementacion = /[/]Shell[A-Z][A-Za-z]*[.]tsx$/.test(p);
    if (esImplementacion) {
      for (const prop of props) {
        // Sin \b: escrito dentro de un template literal una sola barra es el
        // caracter backspace, y el chequeo no encuentra nada nunca. Paso de verdad.
        if (!new RegExp(`(^|${NO_PALABRA})${prop}($|${NO_PALABRA})`).test(texto)) {
          problemas.push(`${p}  no usa la prop '${prop}' del contrato PropsShell`);
        }
      }
    }
  }
  return problemas;
}

// ── El arbol de verdad ──────────────────────────────────────────────────
const CONTRATO = readFileSync(join(SHELLS, 'TipoShell.ts'), 'utf8');
const REALES = [join('apps'), join('packages')]
  .flatMap((d) => archivos(join(RAIZ, d)))
  .map((f) => ({ rel: relative(RAIZ, f), texto: readFileSync(f, 'utf8') }));

const reales = revisar(REALES, CONTRATO);
if (reales.length) {
  console.error('La costura entre shells esta rota:\n');
  for (const p of reales) console.error('  ' + p);
  console.error(`\n${reales.length} problema(s).`);
  process.exit(1);
}
console.log(`  la costura aguanta: contrato de ${propsDelContrato(CONTRATO).length} props, cumplido por los dos shells`);

// ── Y que las reglas fallen cuando deben fallar ─────────────────────────
const CASOS = [
  {
    nombre: 'una vista nombra una clase del shell',
    archivos: [{ rel: 'apps/kiosk/src/features/orders/Tablero.tsx', texto: 'export const x = <div className="shell-area" />;' }]
  },
  {
    nombre: 'una vista se aduena de la ventana',
    archivos: [{ rel: 'apps/kiosk/src/features/cash/caja.css', texto: '.panel { position: fixed; inset: 0; }' }]
  },
  {
    nombre: 'una vista asume el alto de la ventana',
    archivos: [{ rel: 'apps/kiosk/src/shared/ui/lista.css', texto: '.lista { height: 100vh; }' }]
  },
  {
    nombre: 'un shell ignora una prop del contrato',
    archivos: [{ rel: 'apps/kiosk/src/app/shells/ShellNotch.tsx', texto: 'export function ShellNotch({ items, activo, alNavegar, marca, children }) { return null; }' }]
  }
];

let fallos = 0;
for (const caso of CASOS) {
  if (revisar(caso.archivos, CONTRATO).length === 0) {
    console.error(`  NO DETECTADA: ${caso.nombre} — la regla no protege nada`);
    fallos++;
  } else {
    console.log(`  ${caso.nombre}: detectada`);
  }
}

// Y que el shell de verdad no dispare nada, o la regla seria inservible.
const LIMPIO = REALES.filter((f) => normaliza(f.rel).includes('app/shells/'));
if (revisar(LIMPIO, CONTRATO).length !== 0) {
  console.error('  FALSO POSITIVO: los shells reales se marcan a si mismos');
  fallos++;
} else {
  console.log('  los shells reales: aceptados');
}

if (fallos) { console.error(`\n${fallos} regla(s) no protegen lo que dicen.`); process.exit(1); }
console.log('\nLas reglas de shell fallan cuando deben fallar.');
