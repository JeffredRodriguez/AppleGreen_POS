import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  columnasDeCategoria,
  columnasDeGrupo,
  columnasDeProducto,
  columnasDeVariante,
  filaDeProductoSchema,
  uuidV7
} from '@agk/core';
import { agrupar } from '../sync/agrupar.js';
import type { OperacionCruda } from '../sync/agrupar.js';
import { peticionDeCrudo } from '../sync/conector.js';
import {
  GRACIA_MS,
  bajarSiFalta,
  borrarFoto,
  listarFotos,
  ponerAlDiaLasFotos,
  recolectarFotos,
  subirFoto,
  yaEstaEnElDisco
} from '../imagenes/almacen.js';

/**
 * EL CATALOGO, CONTRA EL SUPABASE DE DEV. Capa 7 de TESTING.
 *
 *   E2E=1 pnpm test apps/kiosk/electron/datos
 *
 * Lo que prueba y no se puede probar de otra forma:
 *
 *   1. que los booleanos de la replica —que son 0 y 1, porque el schema local
 *      de PowerSync no tiene boolean— los acepte una columna `boolean` de
 *      Postgres. Esto se DEDUJO mal una vez y se comprobo despues;
 *   2. que los CHECK nuevos de la migracion frenen de verdad;
 *   3. que una foto suba, baje y vuelva byte por byte con las policies del
 *      bucket puestas — que hasta esta fase no existian, y por eso NINGUNA
 *      foto se podia ni subir ni ver.
 */

const raw = readFileSync('.env', 'utf8');
const env = Object.fromEntries(
  [...raw.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [k, (v ?? '').trim()])
) as Record<string, string>;

const URL_ = env['SUPABASE_URL'] ?? '';
const ANON = env['SUPABASE_ANON_KEY'] ?? '';
const CONFIG = { supabaseUrl: URL_, anonKey: ANON, powersyncUrl: env['POWERSYNC_URL'] ?? '' };
const DESTINO = { supabaseUrl: URL_, anonKey: ANON };

/** Un webp de 1x1 de verdad: los bytes que Storage acepta como image/webp. */
const WEBP = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');

async function entrar(): Promise<string> {
  const r = await fetch(`${URL_}/functions/v1/auth-pin`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '483920' })
  });
  const { session } = (await r.json()) as { session: { access_token: string } };
  return session.access_token;
}

/** Sube una operacion por el MISMO camino que el conector. */
async function subir(operacion: OperacionCruda, token: string): Promise<Response> {
  const { url, init } = peticionDeCrudo(CONFIG, operacion, token);
  return fetch(url, init);
}

const leer = async (tabla: string, id: string, token: string): Promise<unknown[]> => {
  const r = await fetch(`${URL_}/rest/v1/${tabla}?id=eq.${id}&select=*`, {
    headers: { apikey: ANON, Authorization: `Bearer ${token}` }
  });
  return (await r.json()) as unknown[];
};

const carpeta = mkdtempSync(join(tmpdir(), 'agk-fotos-'));

/*
 * LO QUE ESTA PRUEBA CREA, ESTA PRUEBA LO APAGA.
 *
 * Cada corrida dejaba una categoria y un producto vivos en dev. Veinte
 * corridas despues, la pantalla de tomar orden del negocio mostraba tres filas
 * de "Prueba 1a06…" arriba de todo — y ahi es donde se vende. Una prueba que
 * ensucia la base con la que alguien trabaja esta mal escrita.
 *
 * Se APAGAN, no se borran: es el mismo borrado suave que hace la app, y no hay
 * policy de DELETE en ninguna tabla. Si alguna vez hace falta ver que quedo,
 * `deleted_at = null` las revive.
 */
const creadas = { categories: [] as string[], products: [] as string[] };

const recordar = (tabla: 'categories' | 'products', id: string): string => {
  creadas[tabla].push(id);
  return id;
};

afterAll(async () => {
  try {
    rmSync(carpeta, { recursive: true, force: true });
  } catch {
    /* en Windows el antivirus a veces todavia tiene el archivo */
  }

  if (process.env['E2E'] !== '1') return;
  try {
    const token = await entrar();
    // Los productos primero: una categoria apagada con productos vivos adentro
    // los deja fuera de toda pantalla (`huerfanos` en products/catalogo.ts).
    for (const tabla of ['products', 'categories'] as const) {
      for (const id of creadas[tabla]) {
        await subir(
          {
            op: 'PATCH',
            table: tabla,
            id,
            opData: { is_active: 0, deleted_at: new Date().toISOString() }
          },
          token
        );
      }
    }
  } catch (causa) {
    console.error('[e2e] no se pudo limpiar lo que creo la prueba', causa);
  }
});

describe.skipIf(process.env['E2E'] !== '1')('el catalogo contra dev', () => {
  it('una categoria y un producto suben con los booleanos como 0 y 1', async () => {
    const token = await entrar();

    const categoria = {
      id: recordar('categories', uuidV7()),
      nombre: `Prueba ${Date.now().toString(16)}`,
      orden: 90,
      activa: true,
      eliminada: false
    };
    const producto = {
      id: recordar('products', uuidV7()),
      categoriaId: categoria.id,
      nombre: 'Café de prueba',
      precio: 1500,
      foto: null,
      disponible: true,
      activo: true,
      eliminado: false
    };

    // Tal como sale de la replica: columnas, y los booleanos como enteros.
    const cola: OperacionCruda[] = [
      {
        op: 'PUT',
        table: 'categories',
        id: categoria.id,
        opData: columnasDeCategoria(categoria) as unknown as Record<string, unknown>
      },
      {
        op: 'PUT',
        table: 'products',
        id: producto.id,
        opData: columnasDeProducto(producto) as unknown as Record<string, unknown>
      }
    ];

    // `agrupar` las deja pasar como crudas: el catalogo no es dinero.
    const { trabajos, rechazos } = agrupar(cola);
    expect(rechazos).toEqual([]);
    expect(trabajos.every((t) => t.tipo === 'crudo')).toBe(true);

    for (const trabajo of trabajos) {
      if (trabajo.tipo !== 'crudo') continue;
      const r = await subir(trabajo.operacion, token);
      expect(r.status, await r.text()).toBe(201);
    }

    // Y del otro lado son booleanos de verdad.
    const [fila] = (await leer('products', producto.id, token)) as {
      is_available: boolean;
      is_active: boolean;
      price: number;
    }[];
    expect(fila?.is_available).toBe(true);
    expect(fila?.is_active).toBe(true);
    expect(fila?.price).toBe(1500);

    // Y vuelven a leerse como dominio sin que nadie traduzca a mano.
    expect(filaDeProductoSchema.parse(fila).disponible).toBe(true);
  });

  it('un precio negativo lo frena la base, no solo el formulario', async () => {
    const token = await entrar();
    const categorias = await fetch(`${URL_}/rest/v1/categories?select=id&limit=1`, {
      headers: { apikey: ANON, Authorization: `Bearer ${token}` }
    });
    const [alguna] = (await categorias.json()) as { id: string }[];

    const r = await subir(
      {
        op: 'PUT',
        table: 'products',
        id: uuidV7(),
        opData: { category_id: alguna?.id, name: 'Negativo', price: -1500 }
      },
      token
    );

    expect(r.status).toBe(400);
    expect(await r.text()).toContain('products_precio_no_negativo');
  });

  it('un nombre de puros espacios tambien', async () => {
    const token = await entrar();
    const categorias = await fetch(`${URL_}/rest/v1/categories?select=id&limit=1`, {
      headers: { apikey: ANON, Authorization: `Bearer ${token}` }
    });
    const [alguna] = (await categorias.json()) as { id: string }[];

    const r = await subir(
      {
        op: 'PUT',
        table: 'products',
        id: uuidV7(),
        opData: { category_id: alguna?.id, name: '   ', price: 100 }
      },
      token
    );

    expect(r.status).toBe(400);
    expect(await r.text()).toContain('products_nombre_no_vacio');
  });

  /**
   * EL BORRADO SUAVE ES UN UPDATE. Un DELETE de verdad vuelve con 204 sin
   * haber borrado nada —RLS lo filtra, no lo rechaza— y por eso `agrupar` ni
   * lo deja salir.
   */
  it('borrar es apagar dos columnas, y el DELETE ni sale', async () => {
    const token = await entrar();

    const categoria = {
      id: recordar('categories', uuidV7()),
      nombre: `Borrable ${Date.now().toString(16)}`,
      orden: 91,
      activa: true,
      eliminada: false
    };
    await subir(
      {
        op: 'PUT',
        table: 'categories',
        id: categoria.id,
        opData: columnasDeCategoria(categoria) as unknown as Record<string, unknown>
      },
      token
    );

    const cuando = new Date().toISOString();
    const r = await subir(
      {
        op: 'PATCH',
        table: 'categories',
        id: categoria.id,
        opData: { is_active: 0, deleted_at: cuando }
      },
      token
    );
    expect(r.status).toBe(204);

    const [fila] = (await leer('categories', categoria.id, token)) as {
      is_active: boolean;
      deleted_at: string | null;
    }[];
    expect(fila?.is_active).toBe(false);
    expect(fila?.deleted_at).not.toBeNull();

    // Y la fila SIGUE EXISTIENDO: es lo que hace que el borrado le llegue a una
    // PC que estaba desconectada.
    expect(fila).toBeDefined();

    // El DELETE ni se encola.
    const { trabajos } = agrupar([{ op: 'DELETE', table: 'categories', id: categoria.id }]);
    expect(trabajos).toEqual([]);
  });

  /* ======================================================================
     LAS FOTOS.
     ====================================================================== */

  it('una foto sube, baja y vuelve byte por byte', async () => {
    const token = await entrar();

    const subida = await subirFoto(DESTINO, token, new Uint8Array(WEBP));
    expect(subida.ok, subida.ok ? '' : subida.motivo).toBe(true);
    if (!subida.ok) return;

    expect(subida.llave).toMatch(/^products\/[0-9a-f-]{36}\.webp$/);
    expect(await yaEstaEnElDisco(carpeta, subida.llave)).toBe(false);

    expect(await bajarSiFalta(DESTINO, token, carpeta, subida.llave)).toBe(true);
    expect(await yaEstaEnElDisco(carpeta, subida.llave)).toBe(true);

    const enDisco = readFileSync(join(carpeta, subida.llave.split('/')[1] as string));
    expect(Buffer.compare(enDisco, WEBP)).toBe(0);

    // Se limpia lo que este test dejo: dev es el bucket de todos.
    await borrarFoto(DESTINO, token, subida.llave);
  });

  it('lo que ya esta bajado no se vuelve a pedir', async () => {
    const token = await entrar();
    const subida = await subirFoto(DESTINO, token, new Uint8Array(WEBP));
    if (!subida.ok) throw new Error(subida.motivo);

    const primera = await ponerAlDiaLasFotos(DESTINO, token, carpeta, [subida.llave]);
    expect(primera).toEqual({ bajadas: 1, fallaron: 0 });

    // La segunda vuelta no baja nada: el archivo ya esta.
    const segunda = await ponerAlDiaLasFotos(DESTINO, token, carpeta, [subida.llave]);
    expect(segunda).toEqual({ bajadas: 0, fallaron: 0 });

    await borrarFoto(DESTINO, token, subida.llave);
  });

  it('lo que no es un webp no sale de esta computadora', async () => {
    const token = await entrar();
    const r = await subirFoto(DESTINO, token, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]));
    expect(r).toEqual({ ok: false, motivo: 'Eso no es una imagen webp.' });
  });

  /**
   * LAS FOTOS SI SE BORRAN. El plan de Supabase da poco almacenamiento y
   * cambiarle la foto a un producto no puede dejar la anterior ocupando
   * espacio para siempre (migracion `las_fotos_si_se_borran`).
   */
  it('una foto se puede borrar, y despues ya no esta', async () => {
    const token = await entrar();
    const subida = await subirFoto(DESTINO, token, new Uint8Array(WEBP));
    if (!subida.ok) throw new Error(subida.motivo);

    expect(await borrarFoto(DESTINO, token, subida.llave)).toBe(true);

    const r = await fetch(`${URL_}/storage/v1/object/menu/${subida.llave}`, {
      headers: { apikey: ANON, Authorization: `Bearer ${token}` }
    });
    expect(r.ok).toBe(false);
  });

  it('una llave con forma rara no se borra ni se intenta', async () => {
    const token = await entrar();
    expect(await borrarFoto(DESTINO, token, '../../otra-cosa.webp')).toBe(false);
  });

  /**
   * LA RECOLECCION, que es como se borra de verdad la foto anterior de un
   * producto: se pregunta al SERVIDOR cuales llaves siguen en uso y se saca lo
   * que no aparece en ninguna.
   */
  it('recolectar saca la foto que ya no usa nadie y deja la que si', async () => {
    const token = await entrar();

    const sobrante = await subirFoto(DESTINO, token, new Uint8Array(WEBP));
    const enUso = await subirFoto(DESTINO, token, new Uint8Array(WEBP));
    if (!sobrante.ok || !enUso.ok) throw new Error('no se pudieron subir las fotos');

    // Se adelanta el reloj de la recoleccion en vez de esperar la gracia de
    // verdad: lo que se prueba es la decision, no la paciencia.
    //
    // Y el margen es GENEROSO a proposito. `created_at` lo pone el SERVIDOR y
    // `Date.now()` es de esta PC: con `gracia + 1` alcanzaba con que el reloj
    // local fuera medio segundo mas lento —que es exactamente el desfase que
    // mide el README 5.5— para que la foto quedara protegida y el test fallara
    // sin que nada estuviera mal. Paso de verdad la primera vez.
    const despues = Date.now() + GRACIA_MS * 2;

    const r = await recolectarFotos(DESTINO, token, carpeta, [enUso.llave], despues);
    expect(r.borradas).toBeGreaterThanOrEqual(1);

    const quedan = await listarFotos(DESTINO, token);
    expect(quedan?.map((f) => f.llave)).toContain(enUso.llave);
    expect(quedan?.map((f) => f.llave)).not.toContain(sobrante.llave);

    // Limpieza: la que quedo en uso era de mentira.
    await borrarFoto(DESTINO, token, enUso.llave);
  });

  /**
   * FALLA CERRADA. No poder preguntar no es lo mismo que "no la usa nadie", y
   * confundirlos borra el menu entero.
   */
  it('si no se sabe que esta en uso, no borra nada', async () => {
    const token = await entrar();
    const subida = await subirFoto(DESTINO, token, new Uint8Array(WEBP));
    if (!subida.ok) throw new Error(subida.motivo);

    const despues = Date.now() + GRACIA_MS * 2;
    const r = await recolectarFotos(DESTINO, token, carpeta, null, despues);
    expect(r.borradas).toBe(0);

    const quedan = await listarFotos(DESTINO, token);
    expect(quedan?.map((f) => f.llave)).toContain(subida.llave);

    await borrarFoto(DESTINO, token, subida.llave);
  });

  /** Y la que se acaba de subir tampoco se toca, aunque nadie la nombre. */
  it('la gracia protege una subida que todavia no escribio su fila', async () => {
    const token = await entrar();
    const recien = await subirFoto(DESTINO, token, new Uint8Array(WEBP));
    if (!recien.ok) throw new Error(recien.motivo);

    const r = await recolectarFotos(DESTINO, token, carpeta, [], Date.now());
    expect(r.borradas).toBe(0);

    await borrarFoto(DESTINO, token, recien.llave);
  });

  it('una llave con .. no escribe fuera de la carpeta', async () => {
    const token = await entrar();
    expect(await bajarSiFalta(DESTINO, token, carpeta, '../../fuera.webp')).toBe(false);
    expect(await bajarSiFalta(DESTINO, token, carpeta, 'products/../../fuera.webp')).toBe(false);
  });

  /* ==========================================================================
     LOS TAMAÑOS Y LOS AGREGADOS.

     Las tablas existen desde F1 y sus policies desde `arreglos_de_la_revision`,
     pero NADIE las habia escrito nunca: hasta F4 no habia pantalla. Un camino
     que no se recorrio no esta probado — es exactamente lo que le paso al
     bucket de fotos, que tenia cero policies y nadie lo sabia.
     ========================================================================== */

  it('un grupo y sus variantes suben por el mismo camino que el conector', async () => {
    const token = await entrar();

    const cat = recordar('categories', uuidV7());
    const prod = recordar('products', uuidV7());
    const grupo = uuidV7();
    const variante = uuidV7();

    await subir(
      {
        op: 'PUT',
        table: 'categories',
        id: cat,
        opData: columnasDeCategoria({
          id: cat,
          nombre: 'Sonda de variantes',
          orden: 97,
          activa: true,
          eliminada: false
        }) as unknown as Record<string, unknown>
      },
      token
    );
    await subir(
      {
        op: 'PUT',
        table: 'products',
        id: prod,
        opData: columnasDeProducto({
          id: prod,
          categoriaId: cat,
          nombre: 'Sonda de variantes',
          precio: 1000,
          foto: null,
          disponible: true,
          activo: true,
          eliminado: false
        }) as unknown as Record<string, unknown>
      },
      token
    );

    const puesto = await subir(
      {
        op: 'PUT',
        table: 'variant_groups',
        id: grupo,
        opData: columnasDeGrupo({
          id: grupo,
          productoId: prod,
          nombre: 'Tamaño',
          min: 1,
          max: 1,
          eliminado: false
        }) as unknown as Record<string, unknown>
      },
      token
    );
    expect(puesto.status).toBeLessThan(300);

    // Un delta NEGATIVO es legitimo: "sin queso −200" baja el precio.
    const puesta = await subir(
      {
        op: 'PUT',
        table: 'variants',
        id: variante,
        opData: columnasDeVariante({
          id: variante,
          grupoId: grupo,
          nombre: 'Sin queso',
          delta: -200,
          eliminado: false
        }) as unknown as Record<string, unknown>
      },
      token
    );
    expect(puesta.status).toBeLessThan(300);

    const guardada = (await leer('variants', variante, token)) as { price_delta: number }[];
    expect(guardada[0]?.price_delta).toBe(-200);

    // EL BORRADO SUAVE. Es la razon de la migracion: sin `deleted_at` un tamaño
    // cargado por error se quedaba para siempre en el selector del mostrador.
    const apagado = await subir(
      {
        op: 'PATCH',
        table: 'variant_groups',
        id: grupo,
        opData: { deleted_at: new Date().toISOString() }
      },
      token
    );
    expect(apagado.status).toBeLessThan(300);

    const despues = (await leer('variant_groups', grupo, token)) as {
      deleted_at: string | null;
    }[];
    expect(despues[0]?.deleted_at).not.toBeNull();
  });

  /** El CHECK de la migracion, contra el servidor y no contra el schema de Zod. */
  it('el servidor frena un grupo que pide mas de lo que deja elegir', async () => {
    const token = await entrar();
    const cat = recordar('categories', uuidV7());
    const prod = recordar('products', uuidV7());
    const grupo = uuidV7();

    await subir(
      {
        op: 'PUT',
        table: 'categories',
        id: cat,
        opData: columnasDeCategoria({
          id: cat,
          nombre: 'Sonda de rango',
          orden: 96,
          activa: true,
          eliminada: false
        }) as unknown as Record<string, unknown>
      },
      token
    );
    await subir(
      {
        op: 'PUT',
        table: 'products',
        id: prod,
        opData: columnasDeProducto({
          id: prod,
          categoriaId: cat,
          nombre: 'Sonda de rango',
          precio: 1000,
          foto: null,
          disponible: true,
          activo: true,
          eliminado: false
        }) as unknown as Record<string, unknown>
      },
      token
    );

    const rechazado = await subir(
      {
        op: 'PUT',
        table: 'variant_groups',
        id: grupo,
        opData: { product_id: prod, name: 'Imposible', min: 3, max: 1 }
      },
      token
    );

    expect(rechazado.status).toBe(400);
    expect(await rechazado.text()).toMatch(/variant_groups_rango_sano/);
  });
});
