/**
 * Prueba que dependency-cruiser FALLA cuando debe fallar.
 *
 * Una regla que nunca se probo contra una violacion real es una regla que
 * quiza no esta prendida. Este script escribe violaciones a proposito, corre
 * el chequeo, y exige que cada una sea detectada. Si alguna pasa, el CI se cae.
 *
 * Corre en cada PR, antes de que haya codigo que proteger.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';

const CASOS = [
  {
    regla: 'feature-no-importa-feature',
    archivo: 'apps/kiosk/src/features/orders/__violacion.ts',
    contenido: "import '../products/index.js';\nexport {};\n"
  },
  {
    regla: 'feature-solo-por-su-index',
    archivo: 'apps/kiosk/src/app/__violacion.ts',
    contenido: "import '../features/orders/queries.js';\nexport {};\n"
  },
  {
    regla: 'shared-no-importa-features',
    archivo: 'apps/kiosk/src/shared/__violacion.ts',
    contenido: "import '../features/orders/index.js';\nexport {};\n"
  }
];

function cruise() {
  try {
    execFileSync(
      process.execPath,
      [
        'node_modules/dependency-cruiser/bin/dependency-cruise.mjs',
        'apps',
        'packages',
        '--config',
        '.dependency-cruiser.cjs'
      ],
      { encoding: 'utf8', stdio: 'pipe' }
    );
    return { ok: true, salida: '' };
  } catch (e) {
    return { ok: false, salida: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

const limpio = cruise();
if (!limpio.ok) {
  console.error('El arbol limpio YA viola las reglas. Arregla eso primero:\n');
  console.error(limpio.salida);
  process.exit(1);
}
console.log('  arbol limpio: sin violaciones');

let fallos = 0;
for (const caso of CASOS) {
  mkdirSync(caso.archivo.replace(/\/[^/]+$/, ''), { recursive: true });
  writeFileSync(caso.archivo, caso.contenido);
  const r = cruise();
  rmSync(caso.archivo, { force: true });

  if (r.ok) {
    console.error(`  NO DETECTADA: ${caso.regla} — la regla no esta protegiendo nada`);
    fallos++;
  } else if (!r.salida.includes(caso.regla)) {
    console.error(`  detectada por OTRA regla: ${caso.regla}`);
    console.error(r.salida);
    fallos++;
  } else {
    console.log(`  ${caso.regla}: detectada`);
  }
}

if (fallos > 0) {
  console.error(`\n${fallos} regla(s) no protegen lo que dicen proteger.`);
  process.exit(1);
}
console.log('\nLas reglas fallan cuando deben fallar.');
