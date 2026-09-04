import { usarAbiDe } from './abi.mjs';

/**
 * Deja el binario nativo listo para quien va a arrancar despues.
 *
 * Uso: node scripts/usar-abi.mjs node|electron
 *
 * Va delante de `dev` y de `test` en el package.json de la raiz. El por que
 * esta entero en `abi.mjs`, y se resume en que `better-sqlite3` tiene un solo
 * archivo para dos ABI incompatibles, y equivocarse no da un error visible:
 * da una app con el catalogo vacio.
 */

const destino = process.argv[2];

if (destino !== 'node' && destino !== 'electron') {
  console.error('uso: node scripts/usar-abi.mjs node|electron');
  process.exit(1);
}

try {
  usarAbiDe(destino);
} catch (causa) {
  console.error(`\n[abi] ${causa instanceof Error ? causa.message : String(causa)}\n`);
  process.exit(1);
}
