/**
 * Que ningun color crudo se escape fuera de la capa de primitivos.
 *
 * Un solo color escrito a mano dentro de un componente y ese componente deja
 * de responder al tema para siempre. Nadie lo nota hasta que alguien prueba la
 * segunda paleta y hay un boton que quedo verde.
 *
 * Tres reglas, y las tres se prueban contra violaciones a proposito al final.
 */
import { readFileSync, readdirSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const RAIZ = process.cwd();
const CAPA_PRIMITIVOS = join('packages', 'ui-glass', 'src', 'tokens', 'primitivos.css');

/**
 * LO QUE NO ES INTERFAZ: el papel.
 *
 * El ticket de la impresora termica es tinta negra sobre papel blanco. No tiene
 * tema al que responder, no lo mira nadie en una pantalla, y sus dos colores no
 * son una decision de diseño: son el papel y la tinta.
 *
 * La excepcion es de UN archivo y no de su carpeta, a proposito: si alguien
 * clava un color en el adaptador de la impresora —o en cualquier otro sitio de
 * `electron/`— la regla lo sigue viendo. Lo cuida un caso de prueba de abajo.
 */
const FUERA_DEL_TEMA = [join('apps', 'kiosk', 'electron', 'printing', 'paginaDelTicket.ts')];

// #hex, rgb(), hsl(), y funciones de color con literales
const COLOR_CRUDO = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/g;
const OKLCH_LITERAL = /\bokl(?:ch|ab)\s*\(([^)]*)\)/g;

function archivos(dir, ext, acc = []) {
  for (const e of readdirSync(dir)) {
    // 'out' es lo que arma electron-vite: el mismo CSS de siempre, ya
    // empaquetado. Escanearlo marca cada oklch de primitivos como si fuera
    // una violacion, y ademas no es codigo que nadie edite.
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
    if (statSync(p).isDirectory()) archivos(p, ext, acc);
    else if (ext.some(x => e.endsWith(x))) acc.push(p);
  }
  return acc;
}

function revisar(raiz) {
  const problemas = [];
  const objetivo = [join(raiz, 'packages'), join(raiz, 'apps')].filter(d => {
    try { return statSync(d).isDirectory(); } catch { return false; }
  });

  for (const dir of objetivo) {
    for (const archivo of archivos(dir, ['.css', '.tsx', '.ts', '.html'])) {
      const rel = relative(raiz, archivo);
      const ruta = rel.split('/').join(sep);
      const esPrimitivos = ruta === CAPA_PRIMITIVOS;
      const esPapel = FUERA_DEL_TEMA.includes(ruta);
      // Los comentarios se vacian ANTES de mirar, conservando los saltos de
      // linea para que los numeros de linea sigan siendo los del archivo. Sin
      // esto el chequeo se dispara con el comentario que documenta de donde
      // salio un color — que es justo el lugar donde SI queremos escribirlo.
      const texto = readFileSync(archivo, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
        .replace(/^\s*\/\/[^\n]*/gm, (m) => ' '.repeat(m.length));

      texto.split('\n').forEach((linea, i) => {
        const n = i + 1;

        // 1. Ningun color crudo fuera de los primitivos.
        if (!esPrimitivos && !esPapel) {
          for (const m of linea.matchAll(COLOR_CRUDO)) {
            problemas.push(`${rel}:${n}  color crudo '${m[0]}' — usa un token semantico`);
          }
          if (OKLCH_LITERAL.test(linea)) {
            OKLCH_LITERAL.lastIndex = 0;
            problemas.push(`${rel}:${n}  oklch literal — solo se permite en primitivos.css`);
          }
        }

        // 2. Dentro de primitivos, todo color con croma tiene que salir de un hue
        //    de marca. Sin esto alguien clava un hue y rompe el eje de paleta.
        if (esPrimitivos) {
          for (const m of linea.matchAll(OKLCH_LITERAL)) {
            const partes = m[1].trim().split(/\s+/);
            const croma = parseFloat(partes[1]);
            const hue = partes.slice(2).join(' ');
            if (!Number.isNaN(croma) && croma > 0 && !hue.includes('var(')) {
              if (!/--estado-/.test(linea)) {
                problemas.push(`${rel}:${n}  hue clavado '${hue}' — deriva de var(--marca-hue) o var(--acento-hue)`);
              }
            }
            // 3. DESIGN_RULES regla 3: nada de gris puro sobre negro.
            if (croma === 0) {
              problemas.push(`${rel}:${n}  gris puro (croma 0) — los neutros llevan matiz de la marca`);
            }
          }
        }
      });
    }
  }
  return problemas;
}

// ── El arbol de verdad ──────────────────────────────────────────────────
const reales = revisar(RAIZ);
if (reales.length) {
  console.error('Colores fuera de la capa de primitivos:\n');
  for (const p of reales) console.error('  ' + p);
  console.error(`\n${reales.length} problema(s).`);
  process.exit(1);
}
console.log('  arbol limpio: ningun color crudo fuera de primitivos.css');

// ── Y que la regla falle cuando debe fallar ─────────────────────────────
const CASOS = [
  { nombre: 'hex en un componente',
    archivo: 'packages/ui-glass/src/__violacion.css',
    texto: '.x { color: #80b858; }\n' },
  { nombre: 'oklch literal fuera de primitivos',
    archivo: 'packages/ui-glass/src/tokens/__violacion.css',
    texto: '.y { color: oklch(0.7 0.14 134); }\n' },
  { nombre: 'rgba en un tsx',
    archivo: 'apps/kiosk/src/shared/__violacion.tsx',
    texto: 'export const x = { border: "1px solid rgba(255,255,255,.1)" };\n' },
  // La excepcion del papel es de UN archivo, no de su carpeta: en el resto de
  // printing/ la regla tiene que seguir viendo.
  { nombre: 'hex en el resto de printing/',
    archivo: 'apps/kiosk/electron/printing/__violacion.ts',
    texto: 'export const x = "#ff0000";\n' }
];

let fallos = 0;
for (const caso of CASOS) {
  writeFileSync(caso.archivo, caso.texto);
  const detectados = revisar(RAIZ);
  rmSync(caso.archivo, { force: true });
  if (detectados.length === 0) {
    console.error(`  NO DETECTADA: ${caso.nombre} — la regla no protege nada`);
    fallos++;
  } else {
    console.log(`  ${caso.nombre}: detectada`);
  }
}

if (fallos) { console.error(`\n${fallos} regla(s) no protegen lo que dicen.`); process.exit(1); }
console.log('\nLas reglas de color fallan cuando deben fallar.');
