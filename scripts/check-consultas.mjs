/**
 * Que las dos listas de consultas digan lo mismo.
 *
 * La lista existe dos veces y TIENE que existir dos veces: el renderer no puede
 * importar codigo del proceso principal —son dos procesos, y el preload es la
 * unica costura—, y los dos `tsconfig` ni siquiera se ven entre si. O sea que
 * un test de vitest tampoco puede compararlas sin romper esa separacion.
 *
 * Se compara acá, leyendo los dos archivos como texto. Es la misma solucion que
 * `check-shells.mjs` usa para el contrato de los shells, y por la misma razon:
 * la costura cruza un limite que el compilador no cruza.
 *
 * LO QUE PASA SIN ESTO tiene dos formas, y ninguna es un error de compilacion:
 *
 *   - un nombre en el renderer que el main no conoce compila perfecto y falla
 *     al ABRIR la pantalla, con un 'consulta-desconocida' y una vista vacia.
 *   - una consulta agregada al main y no al renderer no se puede usar, y quien
 *     la escribio se entera cuando intenta llamarla.
 *
 * El tipo `NombreDeConsulta` no ve ninguno de los dos casos: solo mira una de
 * las dos listas.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const RAIZ = process.cwd();
const DEL_MAIN = join('apps', 'kiosk', 'electron', 'datos', 'consultas.ts');
const DEL_RENDERER = join('apps', 'kiosk', 'src', 'shared', 'datos', 'puente.ts');

const sinComentarios = (t) =>
  t
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/[^\n]*/gm, (m) => ' '.repeat(m.length));

/**
 * Las claves de `CONSULTAS`, leidas del objeto.
 *
 * Solo las de primer nivel: un `sql:` o un `fila:` de adentro esta indentado
 * mas, y la sangria de dos espacios es lo que los separa. El archivo lo escribe
 * prettier con una sola forma, asi que la sangria es un dato estable.
 */
export function delMain(texto) {
  const cuerpo = /export const CONSULTAS = \{([\s\S]*?)\n\} as const/.exec(sinComentarios(texto));
  if (cuerpo === null) return [];
  return [...cuerpo[1].matchAll(/^ {2}([a-zA-Z][a-zA-Z0-9]*): \{/gm)].map((m) => m[1]);
}

/** Los nombres del arreglo del renderer. */
export function delRenderer(texto) {
  const cuerpo = /export const NOMBRES_DE_CONSULTA = \[([\s\S]*?)\] as const/.exec(
    sinComentarios(texto)
  );
  if (cuerpo === null) return [];
  return [...cuerpo[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

export function revisar(textoDelMain, textoDelRenderer) {
  const problemas = [];
  const main = delMain(textoDelMain);
  const renderer = delRenderer(textoDelRenderer);

  if (main.length === 0) problemas.push('consultas.ts: no se pudo leer CONSULTAS');
  if (renderer.length === 0) problemas.push('puente.ts: no se pudo leer NOMBRES_DE_CONSULTA');
  if (problemas.length > 0) return problemas;

  for (const n of renderer) {
    if (!main.includes(n)) {
      problemas.push(`'${n}' esta en el renderer y no en CONSULTAS: la pantalla va a quedar vacia`);
    }
  }
  for (const n of main) {
    if (!renderer.includes(n)) {
      problemas.push(`'${n}' esta en CONSULTAS y no en el renderer: no la puede llamar nadie`);
    }
  }
  const repetidos = renderer.filter((n, i) => renderer.indexOf(n) !== i);
  for (const n of new Set(repetidos)) problemas.push(`'${n}' esta dos veces en el renderer`);

  return problemas;
}

const TEXTO_MAIN = readFileSync(join(RAIZ, DEL_MAIN), 'utf8');
const TEXTO_RENDERER = readFileSync(join(RAIZ, DEL_RENDERER), 'utf8');

const reales = revisar(TEXTO_MAIN, TEXTO_RENDERER);
if (reales.length) {
  console.error('Las dos listas de consultas no dicen lo mismo:\n');
  for (const p of reales) console.error('  ' + p);
  console.error(`\n${reales.length} problema(s).`);
  process.exit(1);
}
console.log(
  `  las dos listas coinciden: ${String(delMain(TEXTO_MAIN).length)} consultas a los dos lados`
);

// ── Y que la regla falle cuando debe fallar ─────────────────────────────
const MAIN_DE_PRUEBA = `export const CONSULTAS = {
  categorias: {
    sql: 'SELECT id FROM categories',
    fila: x
  },
  productos: {
    sql: 'SELECT id FROM products',
    fila: x
  }
} as const satisfies Record<string, Consulta>;`;

const CASOS = [
  {
    nombre: 'un nombre que el main no conoce',
    main: MAIN_DE_PRUEBA,
    renderer: "export const NOMBRES_DE_CONSULTA = ['categorias', 'productos', 'turnos'] as const;"
  },
  {
    nombre: 'una consulta que el renderer no puede llamar',
    main: MAIN_DE_PRUEBA,
    renderer: "export const NOMBRES_DE_CONSULTA = ['categorias'] as const;"
  },
  {
    nombre: 'un nombre repetido en el renderer',
    main: MAIN_DE_PRUEBA,
    renderer:
      "export const NOMBRES_DE_CONSULTA = ['categorias', 'productos', 'productos'] as const;"
  },
  {
    nombre: 'el arreglo del renderer desapareció',
    main: MAIN_DE_PRUEBA,
    renderer: 'export type NombreDeConsulta = string;'
  }
];

let fallos = 0;
for (const caso of CASOS) {
  if (revisar(caso.main, caso.renderer).length === 0) {
    console.error(`  NO DETECTADO: ${caso.nombre} — la regla no protege nada`);
    fallos++;
  } else {
    console.log(`  ${caso.nombre}: detectado`);
  }
}

// Y que dos listas iguales no disparen nada, o la regla seria inservible.
if (
  revisar(MAIN_DE_PRUEBA, "export const NOMBRES_DE_CONSULTA = ['categorias', 'productos'] as const;")
    .length !== 0
) {
  console.error('  FALSO POSITIVO: dos listas iguales se marcan');
  fallos++;
} else {
  console.log('  dos listas iguales: aceptadas');
}

if (fallos) {
  console.error(`\n${String(fallos)} regla(s) no protegen lo que dicen.`);
  process.exit(1);
}
console.log('\nLa regla de las consultas falla cuando debe fallar.');
