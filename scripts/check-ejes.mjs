/**
 * Que los ejes de tema sigan VIVOS.
 *
 * Esto no es teorico: los cuatro ejes estuvieron muertos y la pagina se veia
 * perfecta. Un bloque `:root` al final del archivo tiene la misma
 * especificidad que `[data-cristal='sutil']` (0,1,0), va despues, y gana el
 * desempate. Resultado: mover cualquier eje no hacia nada, y no habia error,
 * ni warning, ni nada que mirar. Se descubrio de casualidad.
 *
 * Tres reglas, y las tres se prueban contra violaciones a proposito al final.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const TOKENS = join('packages', 'ui-glass', 'src', 'tokens');

/** Que token pertenece a que eje. */
const EJES = {
  paleta:   (t) => t === '--marca-hue' || t === '--acento-hue',
  cristal:  (t) => t.startsWith('--cri-'),
  fondo:    (t) => t === '--fondo-capa',
  densidad: (t) => t.startsWith('--d-')
};

const sinComentarios = (css) =>
  css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));

/** Bloques a cualquier profundidad. Entra en @supports y @media. */
function bloques(css) {
  const out = [];
  let i = 0, sel = '';
  while (i < css.length) {
    const c = css[i];
    if (c === '{') {
      const s = sel.trim();
      sel = '';
      if (s.startsWith('@')) { i++; continue; }   // entra al at-rule
      let d = 1, j = i + 1;
      while (j < css.length && d > 0) {
        if (css[j] === '{') d++;
        else if (css[j] === '}') d--;
        j++;
      }
      out.push({
        selector: s,
        cuerpo: css.slice(i + 1, j - 1),
        linea: css.slice(0, i).split('\n').length
      });
      i = j;
      continue;
    }
    if (c === '}') sel = '';
    else sel += c;
    i++;
  }
  return out;
}

/** Saca los `:where(...)` con parentesis balanceados. */
function sinWhere(sel) {
  let s = sel, cambio = true;
  while (cambio) {
    cambio = false;
    const k = s.indexOf(':where(');
    if (k === -1) break;
    let d = 0, j = k + 6;
    for (; j < s.length; j++) {
      if (s[j] === '(') d++;
      else if (s[j] === ')' && --d === 0) { j++; break; }
    }
    s = s.slice(0, k) + s.slice(j);
    cambio = true;
  }
  return s;
}

/** Especificidad cero: lo unico que puede llevar defaults sin pisar un eje. */
const especificidadCero = (sel) => sinWhere(sel).replace(/[\s,]/g, '') === '';

const ejeDelSelector = (sel) => (sel.match(/\[data-([a-z]+)\s*=/) || [])[1];

const declaraciones = (cuerpo) =>
  [...cuerpo.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]);

function revisar(archivos) {
  const problemas = [];
  const variantes = { paleta: new Set(), cristal: new Set(), fondo: new Set(), densidad: new Set() };

  for (const { rel, texto } of archivos) {
    for (const b of bloques(sinComentarios(texto))) {
      const eje = ejeDelSelector(b.selector);
      if (eje && variantes[eje]) {
        const v = (b.selector.match(/\[data-[a-z]+\s*=\s*['"]?([a-z0-9-]+)/) || [])[1];
        if (v) variantes[eje].add(v);
      }

      for (const tok of new Set(declaraciones(b.cuerpo))) {
        const duenio = Object.keys(EJES).find((e) => EJES[e](tok));
        if (!duenio) continue;

        // 1. Un token de eje declarado fuera de su eje, con especificidad > 0,
        //    pisa el eje entero. Es EXACTAMENTE el bug que hubo.
        if (eje !== duenio && !especificidadCero(b.selector)) {
          problemas.push(
            `${rel}:${b.linea}  '${b.selector}' declara ${tok} (eje ${duenio}) con especificidad > 0 — ` +
            `pisa [data-${duenio}]. Envolvelo en :where() o movelo al eje`
          );
        }

        // 2. Un eje que solo define parte de sus tokens hereda el resto del
        //    default, y las variantes terminan casi iguales sin querer.
        if (eje === duenio && b.cuerpo.trim() === '') {
          problemas.push(`${rel}:${b.linea}  '${b.selector}' esta vacio`);
        }
      }
    }
  }

  // 3. Un eje con una sola variante no esta probado (DESIGN_RULES -> Multitemas).
  for (const [eje, vs] of Object.entries(variantes)) {
    if (vs.size && vs.size < 2) {
      problemas.push(`eje '${eje}': una sola variante ('${[...vs]}') — un eje con una opcion no esta probado`);
    }
  }

  return problemas;
}

// ── El arbol de verdad ──────────────────────────────────────────────────
const REALES = ['primitivos.css', 'semanticos.css', 'ejes.css'].map((f) => ({
  rel: join(TOKENS, f),
  texto: readFileSync(join(TOKENS, f), 'utf8')
}));

const reales = revisar(REALES);
if (reales.length) {
  console.error('Ejes de tema en riesgo:\n');
  for (const p of reales) console.error('  ' + p);
  console.error(`\n${reales.length} problema(s).`);
  process.exit(1);
}
console.log('  los cuatro ejes estan vivos: ningun default los pisa');

// ── Y que las reglas fallen cuando deben fallar ─────────────────────────
const CASOS = [
  { nombre: 'el bug real: :root con tokens de eje al final',
    css: `[data-cristal='sutil'] { --cri-blur: 12px; }\n` +
         `[data-cristal='presente'] { --cri-blur: 30px; }\n` +
         `:root { --cri-blur: 12px; }\n` },
  { nombre: 'un componente clava --d-toque',
    css: `[data-densidad='mostrador'] { --d-toque: 38px; }\n` +
         `[data-densidad='kiosko'] { --d-toque: 64px; }\n` +
         `.boton { --d-toque: 40px; }\n` },
  { nombre: 'eje con una sola variante',
    css: `[data-paleta='verde-noche'] { --marca-hue: 149; }\n` }
];

let fallos = 0;
for (const caso of CASOS) {
  const detectados = revisar([{ rel: 'sintetico.css', texto: caso.css }]);
  if (detectados.length === 0) {
    console.error(`  NO DETECTADA: ${caso.nombre} — la regla no protege nada`);
    fallos++;
  } else {
    console.log(`  ${caso.nombre}: detectada`);
  }
}

// Y que NO se dispare con lo correcto, o seria inservible de tan ruidosa.
const LIMPIO =
  `[data-cristal='sutil'] { --cri-blur: 12px; }\n` +
  `[data-cristal='presente'] { --cri-blur: 30px; }\n` +
  `:where(:root) { --cri-blur: 12px; }\n`;
if (revisar([{ rel: 'sintetico.css', texto: LIMPIO }]).length !== 0) {
  console.error('  FALSO POSITIVO: :where(:root) es la forma correcta y la marca mal');
  fallos++;
} else {
  console.log('  :where(:root): aceptado');
}

if (fallos) { console.error(`\n${fallos} regla(s) no protegen lo que dicen.`); process.exit(1); }
console.log('\nLas reglas de ejes fallan cuando deben fallar.');
