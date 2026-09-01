/**
 * Publicar `auth-pin` SIN duplicar el hash.
 *
 * La funcion necesita el mismo codigo de hash que corre en Electron sin red. Si
 * ese codigo se copiara al lado de la funcion, tendriamos dos: el dia que
 * alguien suba las iteraciones en uno y no en el otro, el login con red
 * aceptaria un PIN que el login sin red rechaza — o al reves. Y eso no se nota
 * hasta que se corta el internet, que es el peor momento.
 *
 * Por eso `supabase/functions/auth-pin/hash.ts` NO EXISTE en el repositorio:
 * este script lo arma leyendo packages/core/src/auth/hash.ts y lo sube junto
 * con la funcion. La copia vive solo dentro del paquete publicado.
 *
 *   node scripts/deploy-auth-pin.mjs
 *
 * Necesita el CLI de Supabase con el proyecto enlazado.
 */
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const FUENTE = join('packages', 'core', 'src', 'auth', 'hash.ts');
const DESTINO = join('supabase', 'functions', 'auth-pin', 'hash.ts');

const ENCABEZADO = `// GENERADO — NO EDITAR.
// Copia exacta de ${FUENTE.split('\\').join('/')}, puesta aca por
// scripts/deploy-auth-pin.mjs al publicar. Existe para que el hash que calcula
// la edge function y el que calcula Electron sin red sean el MISMO codigo.
// Se borra al terminar; si lo estas viendo versionado, algo salio mal.

`;

writeFileSync(DESTINO, ENCABEZADO + readFileSync(FUENTE, 'utf8'), 'utf8');

try {
  console.log('publicando auth-pin (sin verify_jwt: el login pasa antes del JWT)...');
  execFileSync(
    'npx',
    ['supabase', 'functions', 'deploy', 'auth-pin', '--no-verify-jwt'],
    { stdio: 'inherit', shell: process.platform === 'win32' }
  );
} finally {
  // Pase lo que pase, la copia no queda.
  rmSync(DESTINO, { force: true });
  console.log(`\n${DESTINO} borrado: la unica copia vive en el paquete publicado.`);
}
