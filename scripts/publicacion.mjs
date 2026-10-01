/**
 * PUBLICAR UNA VERSION SIN CARRERA, Y SIN UN RATO A MEDIAS.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL BUG, TAL COMO SE VIO AL PUBLICAR LA 0.6.0.
 *
 * electron-builder levanta DOS publicadores de GitHub para el mismo release
 * —el log lo dice dos veces: "publishing publisher=Github"—, y cada uno, al no
 * encontrar el release, lo crea. Los dos a la vez:
 *
 *     creating GitHub release  reason=release doesn't exist tag=v0.6.0
 *     creating GitHub release  reason=release doesn't exist tag=v0.6.0
 *
 * Uno gana: crea el release Y el tag. El otro llega con el tag a medio crear y
 * GitHub le contesta 422 «Published releases must have a valid tag». Ese 422
 * no es el `already_exists` que electron-builder sabe perdonar, asi que aborta
 * TODO — y deja en GitHub un release PUBLICADO con solo el .blockmap adentro.
 * Sin el .exe y sin `latest.yml`, que es lo primero que baja la app.
 *
 * Y aun sin la carrera habia un rato malo: con `releaseType: release`,
 * electron-builder crea el release publicado y DESPUES sube 111 MB. Una PC que
 * busque actualizaciones en esos minutos encuentra la version nueva sin su
 * `latest.yml` y le muestra un error al empleado.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * EL ARREGLO ES CAMBIAR QUIEN CREA EL RELEASE.
 *
 *   1. Antes de empaquetar, este script crea el release como BORRADOR. Un
 *      borrador no crea tag —no hay nada a medio crear— y solo lo ven las
 *      cuentas con permiso de escritura: el token de LECTURA de la app no lo
 *      ve, asi que ninguna PC instalada se entera de que existe.
 *   2. electron-builder encuentra ese borrador y sube adentro. Con un borrador
 *      no crea nada (`if (release.draft) return release`), asi que sus dos
 *      publicadores van al mismo y no hay con quien competir.
 *   3. Recien cuando estan los TRES archivos —exe, blockmap y latest.yml— y
 *      cada uno pesa lo que pesa en disco, el borrador se publica. Ahi GitHub
 *      crea el tag.
 *
 * Si algo falla a la mitad, queda un borrador que nadie ve, y volver a correr
 * `pnpm release` lo reusa.
 *
 * Todo lo que DECIDE esta aca, puro. La red y los procesos viven en
 * `empaquetar.mjs`: son pegamento, y lo que decide algo tiene que poder
 * romperse a proposito en un test.
 */

/**
 * DONDE SE PUBLICA, leido del mismo yml que usa electron-builder.
 *
 * No se escribe otra vez aca: ya son dos las copias —el yml y `updater.ts`— y
 * `updater.test.ts` existe porque cuando no coinciden se publica en un repo y
 * la app busca en otro. Una tercera copia seria una tercera forma de fallar.
 */
export function dondeSePublica(yml) {
  const bloque = /^publish:[ \t]*\n((?:[ \t]+.*\n|[ \t]*#.*\n|[ \t]*\n)*)/m.exec(yml);
  if (bloque === null) return null;
  const leer = (clave) =>
    new RegExp(`^[ \\t]+${clave}:[ \\t]*([^\\s#]+)`, 'm').exec(bloque[1])?.[1] ?? null;
  const owner = leer('owner');
  const repo = leer('repo');
  if (owner === null || repo === null) return null;
  return { owner, repo };
}

/**
 * LA CARPETA DONDE QUEDAN EL INSTALADOR Y SU `latest.yml`.
 *
 * Es `directories.output` del yml con sus dos variables resueltas: el entorno
 * (`${env.LOCALAPPDATA}`) y la version. Hace falta para comparar lo que se subio
 * contra lo que hay en disco, archivo por archivo.
 */
export function carpetaDeSalida(yml, version, entorno) {
  const linea = /^directories:[ \t]*\n(?:[ \t]+.*\n)*?[ \t]+output:[ \t]*(.+)$/m.exec(yml);
  if (linea === null) return null;
  let faltaAlgo = false;
  const resuelta = linea[1]
    .trim()
    .replace(/\$\{env\.([A-Z_]+)\}/g, (_, nombre) => {
      const valor = entorno[nombre];
      if (valor === undefined || valor === '') faltaAlgo = true;
      return valor ?? '';
    })
    .replace(/\$\{version\}/g, version);
  return faltaAlgo ? null : resuelta;
}

/**
 * QUE HACER CON EL RELEASE DE ESTA VERSION ANTES DE EMPAQUETAR.
 *
 * electron-builder busca por las dos formas del nombre —`v0.6.1` y `0.6.1`—, y
 * aca se mira igual: un release viejo con la otra forma tambien es "esta
 * version".
 *
 * TRES SALIDAS, Y LA QUE FRENA ES A PROPOSITO:
 *
 *   - no hay ninguno      -> crear el borrador;
 *   - hay UN borrador     -> usarlo: es un intento anterior que no termino;
 *   - ya esta publicada   -> frenar. Volver a subir sobre una version que las
 *     PCs ya pueden estar bajando cambia el archivo debajo de una descarga, y
 *     el sha512 que leyeron deja de coincidir. Una version publicada no se
 *     toca: se sube el numero.
 *
 * Dos borradores de la misma version tambien frenan: electron-builder subiria
 * al primero que liste GitHub, y este script publicaria quiza el otro.
 */
export function queHacerAntes(releases, version) {
  const tag = `v${version}`;
  const suyos = releases.filter((r) => r.tag_name === tag || r.tag_name === version);

  if (suyos.length === 0) return { que: 'crear', tag };

  if (suyos.some((r) => !r.draft)) {
    return {
      que: 'frenar',
      motivo:
        `${tag} ya esta publicada. Una version publicada no se vuelve a subir: ` +
        'subi el numero en apps/kiosk/package.json.'
    };
  }

  if (suyos.length > 1) {
    return {
      que: 'frenar',
      motivo: `Hay ${suyos.length} borradores de ${tag} en GitHub. Borra los de mas y deja uno.`
    };
  }

  return { que: 'usar', tag, id: suyos[0].id };
}

/**
 * COMO SE LLAMA EN GITHUB UN ARCHIVO DEL DISCO.
 *
 * electron-builder cambia los espacios por guiones al subir: en disco es
 * `Apple Green Setup 0.6.0.exe` y en el release `Apple-Green-Setup-0.6.0.exe`.
 * Va en esta direccion —del disco a GitHub— y no al reves, porque al reves un
 * guion que ya estaba en el nombre se volveria un espacio que nunca existio.
 */
export const nombreEnGithub = (enDisco) => enDisco.replace(/ /g, '-');

/**
 * LOS TRES ARCHIVOS QUE LA APP NECESITA, con el peso que tienen en disco.
 *
 * Salen del `latest.yml` y no de una lista escrita a mano: es el unico lugar
 * que dice como quedo el nombre del instalador, y es ademas el que va a leer la
 * app.
 *
 * `enDisco` es lo que hay en la carpeta de salida —`{ nombre, peso }`, con el
 * nombre como esta en el disco—. Si falta alguno de los tres no hay nada que
 * comparar, y se devuelve `null`: publicar sin poder comprobar es publicar a
 * ciegas.
 */
export function loQueTieneQueEstar(latestYml, enDisco) {
  const ruta = /^path:[ \t]*(.+)$/m.exec(latestYml)?.[1]?.trim();
  if (ruta === undefined || ruta === '') return null;

  const esperados = [ruta, `${ruta}.blockmap`, 'latest.yml'].map((nombre) => ({
    nombre,
    peso: enDisco.find((a) => nombreEnGithub(a.nombre) === nombre)?.peso ?? null
  }));
  return esperados.some((e) => e.peso === null) ? null : esperados;
}

/**
 * LO QUE TODAVIA NO ESTA ARRIBA, o esta y no pesa lo que tiene que pesar.
 *
 * El peso no es un detalle: una subida cortada deja el asset con su nombre y
 * menos bytes, y GitHub lo lista igual. Publicar eso es publicar un instalador
 * que el updater baja, compara contra el sha512 y rechaza — en cada PC, en
 * cada intento.
 *
 * Solo cuenta lo `uploaded`: un asset `new` es una subida que no termino.
 */
export function queFalta(assets, esperados) {
  return esperados
    .filter((e) => {
      const arriba = assets.find((a) => a.name === e.nombre && a.state === 'uploaded');
      return arriba === undefined || arriba.size !== e.peso;
    })
    .map((e) => e.nombre);
}
