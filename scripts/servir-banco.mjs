/** Servidor estatico minimo para ver el banco de pruebas. Sin dependencias. */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, '..', 'packages', 'ui-glass');
const PUERTO = 4321;
const TIPOS = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
                '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

createServer(async (req, res) => {
  let ruta = decodeURIComponent(req.url.split('?')[0]);
  // Redireccion de verdad, no reescritura interna: si el navegador cree estar
  // en la raiz, los href relativos del HTML resuelven un nivel mas arriba.
  if (ruta === '/') {
    res.writeHead(302, { Location: '/banco/' }).end();
    return;
  }
  if (ruta.endsWith('/')) ruta += 'index.html';
  // resolve + startsWith en vez de una regex: no se puede salir de RAIZ.
  const archivo = resolve(RAIZ, '.' + normalize(ruta));
  if (!archivo.startsWith(RAIZ)) {
    res.writeHead(403).end('fuera de la raiz');
    return;
  }
  try {
    const cuerpo = await readFile(archivo);
    res.writeHead(200, {
      'Content-Type': TIPOS[extname(archivo)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(cuerpo);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('no encontrado: ' + ruta);
  }
}).listen(PUERTO, () => console.log(`banco en http://localhost:${PUERTO}`));
