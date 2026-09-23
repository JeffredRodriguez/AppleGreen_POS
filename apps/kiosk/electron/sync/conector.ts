/**
 * EL CONECTOR: lo que junta la sesion, la cola y el RPC.
 *
 * PowerSync pide dos cosas y nada mas:
 *
 *   fetchCredentials()  -> a donde y con que token
 *   uploadData(db)      -> subi lo que haya en la cola
 *
 * Todo lo dificil ya esta escrito y probado en otros archivos. Aca solo se
 * conectan, y por eso este archivo es corto a proposito: si crece, algo que
 * deberia ser una decision propia se esta escondiendo adentro del pegamento.
 */
import type { AbstractPowerSyncDatabase, PowerSyncBackendConnector } from '@powersync/node';
import { sesionUtilizable } from '../auth/refrescar.js';
import { agrupar } from './agrupar.js';
import type { OperacionCruda, Rechazo } from './agrupar.js';
import {
  anotarEspera,
  borrarEspera,
  loQueFalta,
  ordenesEnElServidor,
  ordenesLocalesDelTurno,
  sePuedeCerrar
} from './cierreDiferido.js';

export interface ConfiguracionSync {
  supabaseUrl: string;
  anonKey: string;
  powersyncUrl: string;
}

/** Lo que se hace con lo que NO se puede subir. Inyectado para poder probarlo. */
export type GuardarEnBuzon = (rechazos: readonly Rechazo[]) => Promise<void>;

/**
 * LA PETICION QUE SUBE UNA FILA DE CATALOGO, sin mandarla.
 *
 * Se separa por la misma razon por la que `agrupar` es puro: lo que decide algo
 * tiene que poder probarse con un `expect`. Aca lo que decide es la FORMA —un
 * PUT va a la tabla y un PATCH a la fila, y el id viaja en el cuerpo aunque ya
 * este en la URL— y equivocarse produce una fila nueva en vez de una editada,
 * que nadie mira hasta que hay dos productos iguales con precios distintos.
 *
 * `resolution=merge-duplicates` es lo que hace que reenviar un PUT que ya
 * entro no vuelva con 409. El id lo pone el cliente (README 5.17), asi que el
 * reenvio y el original son la misma fila.
 */
export interface PeticionCruda {
  url: string;
  init: { method: string; headers: Record<string, string>; body: string };
}

export function peticionDeCrudo(
  config: ConfiguracionSync,
  operacion: OperacionCruda,
  token: string
): PeticionCruda {
  const base = `${config.supabaseUrl}/rest/v1/${operacion.table}`;
  return {
    url: operacion.op === 'PUT' ? base : `${base}?id=eq.${operacion.id}`,
    init: {
      method: operacion.op === 'PUT' ? 'POST' : 'PATCH',
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates'
      },
      body: JSON.stringify({
        ...desempacarLaFila(operacion.table, operacion.opData ?? null),
        id: operacion.id
      })
    }
  };
}

/**
 * LAS COLUMNAS QUE DEL OTRO LADO NO SON TEXTO.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LA REPLICA SOLO SABE DE text, integer Y real.
 *
 * PowerSync no tiene mas tipos, asi que un `integer[]` y un `jsonb` de Postgres
 * bajan SERIALIZADOS —`"[2]"`, `"{\"kind\":…}"`— y volvian a subir igual, o
 * sea como texto. Y Postgres trata a los dos de forma distinta, las dos malas:
 *
 *   days_of_week (integer[]) — lo RECHAZA con 400 «malformed array literal».
 *   rule (jsonb)             — lo ACEPTA, y guarda la CADENA. Sin error, con
 *                              el dato equivocado, que es la peor de las dos:
 *                              la promocion entra y lo que quedo guardado no
 *                              es el objeto, asi que la otra PC se la baja
 *                              rota.
 *
 * Medido en dev: la tabla `promotions` del servidor estaba VACIA, y en el buzon
 * habia un «2x1 En Mangosta» rechazado con ese 400. O sea que ninguna promocion
 * con dias de la semana habia subido nunca.
 * ────────────────────────────────────────────────────────────────────────────
 */
const NO_SON_TEXTO: Readonly<Record<string, Readonly<Record<string, 'arreglo' | 'json'>>>> = {
  promotions: { days_of_week: 'arreglo', rule: 'json' }
};

export function desempacarLaFila(
  table: string,
  opData: Record<string, unknown> | null
): Record<string, unknown> | null {
  const columnas = NO_SON_TEXTO[table];
  if (opData === null || columnas === undefined) return opData;

  const salida: Record<string, unknown> = { ...opData };
  for (const [columna, forma] of Object.entries(columnas)) {
    const valor = salida[columna];
    // Lo que no es texto ya esta como tiene que ir, o es null.
    if (typeof valor !== 'string') continue;
    if (valor === '') {
      salida[columna] = null;
      continue;
    }
    try {
      const leido: unknown = JSON.parse(valor);
      // Un arreglo tiene que quedar arreglo. Si lo que habia adentro no lo era,
      // se manda como estaba: inventarle un `[]` seria perder el dato en
      // silencio, y el buzon prefiere el motivo de verdad del servidor.
      if (forma === 'arreglo' && !Array.isArray(leido)) continue;
      salida[columna] = leido;
    } catch {
      // Texto que no es JSON. Se manda tal cual, por lo mismo de arriba.
      continue;
    }
  }
  return salida;
}

export class ConectorDeSync implements PowerSyncBackendConnector {
  constructor(
    private readonly config: ConfiguracionSync,
    private readonly alBuzon: GuardarEnBuzon
  ) {}

  /**
   * El motor llama a esto cada vez que necesita hablar con el servicio, asi que
   * es el lugar natural para renovar: no hace falta un temporizador que
   * refresque en segundo plano y que haya que apagar al salir.
   */
  async fetchCredentials(): Promise<{ endpoint: string; token: string } | null> {
    const sesion = await sesionUtilizable(this.config.supabaseUrl, this.config.anonKey);
    if (sesion === null) {
      // Sin sesion no se sincroniza. Devolver null es lo que el SDK espera:
      // deja de intentar hasta que alguien vuelva a entrar.
      return null;
    }
    return { endpoint: this.config.powersyncUrl, token: sesion.accessToken };
  }

  /**
   * UNA TRANSACCION POR VEZ, y se completa solo si TODO salio bien.
   *
   * Tres salidas y ninguna se parece a las otras:
   *
   *   - todo bien           -> se escribe el buzon y se completa;
   *   - fallo transitorio   -> se vuelve SIN completar, y se reintenta entera;
   *   - cierre sin sus ventas -> igual que el transitorio, pero por una razon
   *     de negocio y no de red (README 5.6).
   *
   * Si algo falla a la mitad no se llama a `complete()`: la transaccion queda
   * en la cola y se reintenta entera. Es lo que hace que un corte de red no
   * parta una orden — y es la razon por la que `agrupar` rearma el agregado
   * antes de tocar la red, en vez de ir subiendo fila por fila.
   */
  async uploadData(db: AbstractPowerSyncDatabase): Promise<void> {
    const tx = await db.getNextCrudTransaction();
    if (tx === null) return;

    const operaciones: OperacionCruda[] = tx.crud.map((op) => ({
      op: op.op as OperacionCruda['op'],
      table: op.table,
      id: op.id,
      opData: op.opData ?? null
    }));

    const { trabajos, rechazos } = agrupar(operaciones);

    const sesion = await sesionUtilizable(this.config.supabaseUrl, this.config.anonKey);
    if (sesion === null) {
      // Sin token no se sube nada, y NO se completa: la transaccion espera.
      // Tampoco es un rechazo permanente — el PIN vuelve y esto sigue.
      return;
    }

    for (const trabajo of trabajos) {
      if (trabajo.tipo === 'crudo') {
        const ok = await this.subirCrudo(trabajo.operacion, sesion.accessToken, rechazos);
        // Sin buzon: la transaccion vuelve entera, y con ella sus rechazos.
        if (!ok) return;
        continue;
      }

      // --- EL CIERRE DE CAJA ESPERA A SUS VENTAS (README 5.6) --------------
      // La unica dependencia de negocio que ningun motor de sync conoce. Va
      // aca y no en agrupar porque necesita preguntarle al servidor, y agrupar
      // es pura a proposito.
      if (trabajo.funcion === 'close_shift') {
        const faltan = loQueFalta(
          await ordenesLocalesDelTurno(db, trabajo.id),
          await ordenesEnElServidor(this.config, sesion.accessToken, trabajo.id)
        );

        if (!sePuedeCerrar(faltan)) {
          anotarEspera(trabajo.id, faltan ?? []);
          console.error(
            '[caja] el cierre del turno',
            trabajo.id,
            'espera a',
            faltan === null ? 'que se pueda comprobar' : `${faltan.length} venta(s): ${faltan.join(', ')}`
          );
          // SE DIFIERE: ni se completa ni va al buzon. La transaccion vuelve
          // entera a la cola y el motor la reintenta sola; cuando suba la
          // ultima venta, este mismo camino la deja pasar.
          //
          // Lo que ya se subio de esta misma transaccion se reenvia con ella y
          // NO duplica: los cuatro RPC son idempotentes por el id del cliente.
          return;
        }

        // Deja de esperar pase lo que pase con la llamada: si el servidor la
        // rechaza, el problema ya no es que falten ventas.
        borrarEspera();
      }

      const respuesta = await fetch(
        `${this.config.supabaseUrl}/rest/v1/rpc/${trabajo.funcion}`,
        {
          method: 'POST',
          headers: {
            apikey: this.config.anonKey,
            Authorization: `Bearer ${sesion.accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ payload: trabajo.payload })
        }
      );

      if (!respuesta.ok) {
        const cuerpo = await respuesta.text();
        if (esPermanente(respuesta.status)) {
          // No se reintenta en un bucle: va al buzon y la transaccion se
          // completa igual, para que una operacion rota no bloquee a las que
          // vienen detras (README 5.11).
          rechazos.push({
            operacion: { op: 'PUT', table: trabajo.tabla, id: trabajo.id },
            motivo: `el servidor la rechazo con ${respuesta.status}: ${cuerpo.slice(0, 300)}`,
            // CON LA CARGA. La orden salio de la cola rearmada en un agregado;
            // si aca solo fuera el id, no quedaria en ninguna parte y el buzon
            // no podria hacer lo unico que existe para hacer.
            rpc: { funcion: trabajo.funcion, payload: trabajo.payload }
          });
          continue;
        }
        // Error transitorio: se corta SIN completar y se reintenta entera.
        //
        // Y SIN escribir el buzon. La transaccion sigue en la cola, asi que el
        // proximo intento vuelve a derivar los mismos rechazos; escribirlos
        // aca los duplicaria una vez por reintento, con un id nuevo cada vez.
        // El buzon se escribe donde se completa, y en ningun otro lado.
        console.error('[sync] fallo transitorio en', trabajo.funcion, respuesta.status);
        return;
      }

      // `alreadyExisted: true` viene con 200 y es EXITO: es un reenvio, y
      // tratarlo como error es lo que traba la cola para siempre (TESTING,
      // lista corta n.o 9).
    }

    await this.alBuzon(rechazos);
    // Solo aca: todo lo que se podia subir se subio, y lo que no, quedo escrito.
    await tx.complete();
  }

  /**
   * Catalogo y demas, por PostgREST normal.
   *
   * SOLO PUT Y PATCH. El DELETE ni llega: `agrupar` lo manda al buzon, porque
   * ninguna tabla tiene policy de borrado y PostgREST responde 204 sin haber
   * borrado nada — un exito que no hizo nada, que es la peor forma de fallar.
   */
  private async subirCrudo(
    operacion: OperacionCruda,
    token: string,
    rechazos: Rechazo[]
  ): Promise<boolean> {
    const { url, init } = peticionDeCrudo(this.config, operacion, token);
    const respuesta = await fetch(url, init);

    if (respuesta.ok) return true;

    if (esPermanente(respuesta.status)) {
      rechazos.push({
        operacion,
        motivo: `el servidor la rechazo con ${respuesta.status}: ${(await respuesta.text()).slice(0, 300)}`
      });
      return true; // permanente: no bloquea, ya quedo en el buzon
    }

    console.error('[sync] fallo transitorio subiendo', operacion.table, respuesta.status);
    return false;
  }
}

/**
 * QUE SE REINTENTA Y QUE NO.
 *
 * Es la decision que separa "una cola que nunca vacia" de "una venta perdida en
 * silencio" (README 5.11). Las dos son malas.
 *
 * La regla base: un 4xx es "esto no va a funcionar nunca" —el dato esta mal, o
 * el permiso no existe— y va al buzon. Un 5xx o un corte de red es "todavia
 * no", y se reintenta.
 *
 * DOS EXCEPCIONES, y las dos son 4xx que significan "despues":
 *
 *   429 — el freno. Mandarlo al buzon seria descartar una venta buena por
 *         haber preguntado muy seguido.
 *
 *   401 — el token vencio o lo revocaron. Esto lo arregla un refresco o el
 *         proximo PIN, no una correccion del dato. Tratarlo como permanente
 *         manda una VENTA COBRADA al buzon y la saca de la cola, y entonces
 *         esa venta solo existe como un elemento para reintentar a mano.
 *         Es exactamente lo que el buzon NO tiene que contener.
 *
 * El 403 SI es permanente: es RLS diciendo que no, y reintentarlo no va a
 * abrir la puerta.
 */
const TRANSITORIOS_QUE_PARECEN_PERMANENTES = new Set([401, 429]);

export function esPermanente(status: number): boolean {
  if (TRANSITORIOS_QUE_PARECEN_PERMANENTES.has(status)) return false;
  return status >= 400 && status < 500;
}
