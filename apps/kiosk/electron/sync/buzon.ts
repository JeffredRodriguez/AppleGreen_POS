/**
 * EL BUZON DE RECHAZOS.
 *
 * Lo que no se puede subir NO se reintenta en un bucle ni se descarta en
 * silencio (README 5.11). Las dos salidas faciles son malas:
 *
 *   - Descartar es perder una venta sin que nadie se entere.
 *   - Reintentar para siempre es una cola que nunca vacia y una reconciliacion
 *     que nunca cierra.
 *
 * El buzon es lo unico que deja el problema VISIBLE y REPARABLE: se conserva
 * entero, con la carga y con lo que dijo el servidor, aparece en Ajustes y en
 * la reconciliacion diaria, y se puede reintentar a mano despues de corregir
 * la causa.
 *
 * Va a `sync_operations`, que existe desde la primera migracion justamente
 * para esto — y que SI tiene policy de escritura, porque no es una tabla de
 * dinero: no lleva ningun monto.
 */
import { randomUUID } from 'node:crypto';
import type { Rechazo } from './agrupar.js';

export interface DestinoDelBuzon {
  supabaseUrl: string;
  anonKey: string;
}

/**
 * Guarda los rechazos. Nunca lanza.
 *
 * Que falle el buzon no puede tumbar la subida: seria perder tambien lo que SI
 * se podia subir. Si no se pudo escribir, queda en la consola y el elemento se
 * vuelve a rechazar la proxima vez — lo unico que se pierde es la visibilidad,
 * no el dato.
 */
export async function guardarEnBuzon(
  destino: DestinoDelBuzon,
  token: string,
  rechazos: readonly Rechazo[]
): Promise<void> {
  if (rechazos.length === 0) return;

  const filas = rechazos.map((r) => ({
    // Un id propio: el de la operacion rechazada puede repetirse si el mismo
    // elemento se rechaza dos veces, y perder el primer motivo esconde
    // justamente lo que hay que ver.
    id: randomUUID(),
    kind: `rechazo:${r.operacion.table}:${r.operacion.op}`,
    target_id: r.operacion.id,
    // Entero, con la carga: sin ella no hay como reintentar a mano.
    payload: { operacion: r.operacion, motivo: r.motivo },
    attempts: 0,
    rejected_at: new Date().toISOString(),
    rejection: { motivo: r.motivo }
  }));

  try {
    const respuesta = await fetch(`${destino.supabaseUrl}/rest/v1/sync_operations`, {
      method: 'POST',
      headers: {
        apikey: destino.anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates'
      },
      body: JSON.stringify(filas)
    });

    if (!respuesta.ok) {
      console.error('[buzon] no se pudo guardar el rechazo', respuesta.status, await respuesta.text());
      return;
    }
    console.error(`[buzon] ${filas.length} elemento(s) al buzon:`, filas.map((f) => f.kind).join(', '));
  } catch (causa) {
    console.error('[buzon] no se pudo guardar el rechazo', causa);
  }
}
