import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  carpetaDeSalida,
  dondeSePublica,
  loQueTieneQueEstar,
  nombreEnGithub,
  queFalta,
  queHacerAntes
} from './publicacion.mjs';

/**
 * PUBLICAR SIN CARRERA (TESTING capa 3).
 *
 * El bug que esto guarda se vio al publicar la 0.6.0: dos publicadores de
 * electron-builder creando el mismo release a la vez, uno choca con 422, y en
 * GitHub queda una version PUBLICADA con solo el .blockmap adentro. Ver la
 * cabecera de `publicacion.mjs`.
 *
 * Contra el yml DE VERDAD donde se puede: un yml de mentira probaria que el
 * regex lee lo que este test escribio, no lo que electron-builder va a usar.
 */
const YML = readFileSync(join('apps', 'kiosk', 'electron-builder.yml'), 'utf8');

describe('dondeSePublica', () => {
  /* El yml real tiene COMENTARIOS adentro del bloque `publish`. Un regex que
     corta en la primera linea que no es `clave: valor` pierde `releaseType` y
     todo lo que venga despues — y owner y repo estan antes, asi que el bug se
     esconderia hasta que alguien reordene el bloque. */
  it('lee el owner y el repo del yml de verdad', () => {
    expect(dondeSePublica(YML)).toEqual({ owner: 'ByJafetDG', repo: 'Apple-Green-Kiosk-Prod' });
  });

  it('sin bloque publish no inventa nada', () => {
    expect(dondeSePublica('appId: x\nproductName: y\n')).toBeNull();
  });

  it('un bloque sin repo no alcanza', () => {
    expect(dondeSePublica('publish:\n  provider: github\n  owner: alguien\n')).toBeNull();
  });

  /* `owner` de OTRO bloque no cuenta: si no, un `owner` suelto mas arriba en
     el yml mandaria la publicacion a otra cuenta. */
  it('no lee claves de otros bloques', () => {
    const yml = 'otro:\n  owner: equivocado\n  repo: equivocado\npublish:\n  provider: github\n';
    expect(dondeSePublica(yml)).toBeNull();
  });
});

describe('carpetaDeSalida', () => {
  it('resuelve el entorno y la version del yml de verdad', () => {
    expect(carpetaDeSalida(YML, '0.6.1', { LOCALAPPDATA: 'C:\\Local' })).toBe(
      'C:\\Local/AppleGreenKiosk/release/0.6.1'
    );
  });

  /* Sin la variable, la ruta quedaria "/AppleGreenKiosk/..." — la raiz del
     disco — y se compararia contra una carpeta que no es. */
  it('si falta la variable de entorno no devuelve una ruta a medias', () => {
    expect(carpetaDeSalida(YML, '0.6.1', {})).toBeNull();
    expect(carpetaDeSalida(YML, '0.6.1', { LOCALAPPDATA: '' })).toBeNull();
  });
});

describe('queHacerAntes', () => {
  const publicada = (tag: string, id = 1) => ({ id, tag_name: tag, draft: false });
  const borrador = (tag: string, id = 2) => ({ id, tag_name: tag, draft: true });

  it('sin release de esta version, se crea el borrador', () => {
    expect(queHacerAntes([], '0.6.1')).toEqual({ que: 'crear', tag: 'v0.6.1' });
  });

  it('los releases de otras versiones no cuentan', () => {
    expect(queHacerAntes([publicada('v0.6.0')], '0.6.1')).toEqual({ que: 'crear', tag: 'v0.6.1' });
  });

  it('un borrador de un intento anterior se reusa', () => {
    expect(queHacerAntes([borrador('v0.6.1', 77)], '0.6.1')).toEqual({
      que: 'usar',
      tag: 'v0.6.1',
      id: 77
    });
  });

  /* LA QUE MAS IMPORTA. Volver a subir sobre una version publicada cambia el
     archivo debajo de una descarga en curso: la PC leyo un sha512 y baja otro
     instalador. */
  it('una version ya publicada frena', () => {
    const plan = queHacerAntes([publicada('v0.6.1')], '0.6.1');
    expect(plan.que).toBe('frenar');
    expect(plan.que === 'frenar' && plan.motivo).toMatch(/subi el numero/);
  });

  /* electron-builder busca por las dos formas del nombre, asi que esto
     tambien. */
  it('reconoce la version aunque el tag no lleve la v', () => {
    expect(queHacerAntes([publicada('0.6.1')], '0.6.1').que).toBe('frenar');
    expect(queHacerAntes([borrador('0.6.1', 5)], '0.6.1')).toEqual({ que: 'usar', tag: 'v0.6.1', id: 5 });
  });

  it('un borrador al lado de la publicada no la salva', () => {
    expect(queHacerAntes([borrador('v0.6.1'), publicada('v0.6.1')], '0.6.1').que).toBe('frenar');
  });

  /* Con dos, electron-builder sube al primero que liste GitHub y este script
     podria publicar el otro: un release vacio. */
  it('dos borradores de la misma version frenan', () => {
    const plan = queHacerAntes([borrador('v0.6.1', 1), borrador('v0.6.1', 2)], '0.6.1');
    expect(plan.que).toBe('frenar');
    expect(plan.que === 'frenar' && plan.motivo).toMatch(/2 borradores/);
  });
});

describe('nombreEnGithub', () => {
  it('los espacios del disco son guiones en el release', () => {
    expect(nombreEnGithub('Apple Green Setup 0.6.1.exe')).toBe('Apple-Green-Setup-0.6.1.exe');
  });

  it('lo que ya tenia guiones no cambia', () => {
    expect(nombreEnGithub('latest.yml')).toBe('latest.yml');
    expect(nombreEnGithub('a-b c.exe')).toBe('a-b-c.exe');
  });
});

/* El latest.yml con la forma exacta del que arma electron-builder. */
const LATEST = [
  'version: 0.6.1',
  'files:',
  '  - url: Apple-Green-Setup-0.6.1.exe',
  '    sha512: abc==',
  '    size: 1000',
  'path: Apple-Green-Setup-0.6.1.exe',
  'sha512: abc==',
  "releaseDate: '2026-10-01T22:59:36.132Z'",
  ''
].join('\n');

const DISCO = [
  { nombre: 'Apple Green Setup 0.6.1.exe', peso: 1000 },
  { nombre: 'Apple Green Setup 0.6.1.exe.blockmap', peso: 50 },
  { nombre: 'latest.yml', peso: 300 },
  { nombre: 'builder-debug.yml', peso: 7000 }
];

describe('loQueTieneQueEstar', () => {
  it('los tres, con el nombre de GitHub y el peso del disco', () => {
    expect(loQueTieneQueEstar(LATEST, DISCO)).toEqual([
      { nombre: 'Apple-Green-Setup-0.6.1.exe', peso: 1000 },
      { nombre: 'Apple-Green-Setup-0.6.1.exe.blockmap', peso: 50 },
      { nombre: 'latest.yml', peso: 300 }
    ]);
  });

  /* Sin el blockmap no hay actualizacion diferencial, y la PC del local baja
     los 111 MB enteros. Se frena, no se publica sin el. */
  it('si falta uno en el disco, no hay contra que comparar', () => {
    const sinBlockmap = DISCO.filter((a) => !a.nombre.endsWith('.blockmap'));
    expect(loQueTieneQueEstar(LATEST, sinBlockmap)).toBeNull();
  });

  it('un latest.yml sin path no dice cual es el instalador', () => {
    expect(loQueTieneQueEstar('version: 0.6.1\n', DISCO)).toBeNull();
  });
});

describe('queFalta', () => {
  const esperados = [
    { nombre: 'Apple-Green-Setup-0.6.1.exe', peso: 1000 },
    { nombre: 'Apple-Green-Setup-0.6.1.exe.blockmap', peso: 50 },
    { nombre: 'latest.yml', peso: 300 }
  ];
  const subido = (name: string, size: number, state = 'uploaded') => ({ name, size, state });
  const todos = esperados.map((e) => subido(e.nombre, e.peso));

  it('con los tres arriba y enteros, no falta nada', () => {
    expect(queFalta(todos, esperados)).toEqual([]);
  });

  /* Es exactamente como quedo la 0.6.0 despues de la carrera. */
  it('el release de la carrera: solo el blockmap', () => {
    expect(queFalta([subido('Apple-Green-Setup-0.6.1.exe.blockmap', 50)], esperados)).toEqual([
      'Apple-Green-Setup-0.6.1.exe',
      'latest.yml'
    ]);
  });

  /* Una subida cortada deja el asset con su nombre y menos bytes. El updater
     lo bajaria, compararia el sha512 y lo rechazaria en cada PC. */
  it('un archivo con el nombre bien y el peso mal falta igual', () => {
    const cortado = [subido('Apple-Green-Setup-0.6.1.exe', 400), ...todos.slice(1)];
    expect(queFalta(cortado, esperados)).toEqual(['Apple-Green-Setup-0.6.1.exe']);
  });

  it('un asset que no termino de subir no cuenta', () => {
    const aMedias = [subido('latest.yml', 300, 'new'), ...todos.slice(0, 2)];
    expect(queFalta(aMedias, esperados)).toEqual(['latest.yml']);
  });
});
