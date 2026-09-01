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

export interface ConfiguracionSync {
  supabaseUrl: string;
  anonKey: string;
  powersyncUrl: string;
}

/** Lo que se hace con lo que NO se puede subir. Inyectado para poder probarlo. */
export type GuardarEnBuzon = (rechazos: readonly Rechazo[]) => Promise<void>;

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
      if (trabajo.tipo === 'orden') {
        const respuesta = await fetch(`${this.config.supabaseUrl}/rest/v1/rpc/create_order`, {
          method: 'POST',
          headers: {
            apikey: this.config.anonKey,
            Authorization: `Bearer ${sesion.accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ payload: trabajo.payload })
        });

        if (!respuesta.ok) {
          const cuerpo = await respuesta.text();
          if (esPermanente(respuesta.status)) {
            // No se reintenta en un bucle: va al buzon y la transaccion se
            // completa igual, para que una orden rota no bloquee a las que
            // vienen detras (README 5.11).
            rechazos.push({
              operacion: { op: 'PUT', table: 'orders', id: trabajo.ordenId },
              motivo: `el servidor la rechazo con ${respuesta.status}: ${cuerpo.slice(0, 300)}`
            });
            continue;
          }
          // Error transitorio: se corta SIN completar y se reintenta entera.
          console.error('[sync] fallo transitorio subiendo una orden', respuesta.status);
          await this.alBuzon(rechazos);
          return;
        }
        // `alreadyExisted: true` viene con 200 y es EXITO: es un reenvio, y
        // tratarlo como error es lo que traba la cola para siempre (TESTING,
        // lista corta n.o 9).
        continue;
      }

      const ok = await this.subirCrudo(trabajo.operacion, sesion.accessToken, rechazos);
      if (!ok) {
        await this.alBuzon(rechazos);
        return;
      }
    }

    await this.alBuzon(rechazos);
    // Solo aca: todo lo que se podia subir se subio, y lo que no, quedo escrito.
    await tx.complete();
  }

  /** Catalogo y demas, por PostgREST normal. */
  private async subirCrudo(
    operacion: OperacionCruda,
    token: string,
    rechazos: Rechazo[]
  ): Promise<boolean> {
    const base = `${this.config.supabaseUrl}/rest/v1/${operacion.table}`;
    const headers = {
      apikey: this.config.anonKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates'
    };

    const respuesta =
      operacion.op === 'DELETE'
        ? await fetch(`${base}?id=eq.${operacion.id}`, { method: 'DELETE', headers })
        : await fetch(
            operacion.op === 'PUT' ? base : `${base}?id=eq.${operacion.id}`,
            {
              method: operacion.op === 'PUT' ? 'POST' : 'PATCH',
              headers,
              body: JSON.stringify({ ...operacion.opData, id: operacion.id })
            }
          );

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
 * Que se reintenta y que no.
 *
 * Un 4xx es "esto no va a funcionar nunca": el dato esta mal, o el permiso no
 * existe. Reintentarlo es una cola que nunca vacia. Un 5xx o un corte de red
 * es "todavia no": se reintenta.
 *
 * El 429 es la excepcion que confirma la regla — es 4xx pero significa
 * "despues", asi que se reintenta.
 */
export function esPermanente(status: number): boolean {
  return status >= 400 && status < 500 && status !== 429;
}
