import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardarEnBuzon } from './buzon.js';
import type { Rechazo } from './agrupar.js';

/**
 * UN RECHAZO PERMANENTE VA AL BUZON, NUNCA AL VACIO.
 *
 * Punto 14 de la lista corta de TESTING. Es lo unico que separa las dos
 * salidas faciles, que son las dos malas (README 5.11):
 *
 *   - descartar es perder una venta sin que nadie se entere;
 *   - reintentar para siempre es una cola que nunca vacia.
 *
 * Se simula `fetch` y nada mas: es la frontera.
 */

const DESTINO = { supabaseUrl: 'https://ejemplo.supabase.co', anonKey: 'anon' };

const rechazo = (motivo: string, id = '01930000-8888-7000-8000-000000000001'): Rechazo => ({
  operacion: { op: 'PUT', table: 'orders', id, opData: { total: 9900 } },
  motivo
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('lo que se escribe', () => {
  it('manda la carga ENTERA y el motivo', async () => {
    const llamado = vi.fn().mockResolvedValue(new Response('[]', { status: 201 }));
    vi.stubGlobal('fetch', llamado);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await guardarEnBuzon(DESTINO, 'token', [rechazo('los pagos no suman el total')]);

    const [url, opciones] = llamado.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/rest/v1/sync_operations');
    const filas = JSON.parse(opciones.body as string) as {
      kind: string;
      target_id: string;
      payload: { motivo: string; operacion: unknown };
      rejected_at: string;
    }[];

    // Sin la carga no hay como reintentar a mano, que es la razon de ser del
    // buzon: "se conserva entero, con la carga y la respuesta del servidor".
    expect(filas[0]?.payload.operacion).toEqual({
      op: 'PUT',
      table: 'orders',
      id: '01930000-8888-7000-8000-000000000001',
      opData: { total: 9900 }
    });
    expect(filas[0]?.payload.motivo).toBe('los pagos no suman el total');
    expect(filas[0]?.kind).toBe('rechazo:orders:PUT');
    expect(filas[0]?.rejected_at).toBeTruthy();
  });

  it('cada rechazo lleva id propio, para no pisar el motivo anterior', async () => {
    const llamado = vi.fn().mockResolvedValue(new Response('[]', { status: 201 }));
    vi.stubGlobal('fetch', llamado);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // El MISMO elemento rechazado dos veces por motivos distintos. Si el id
    // fuera el de la operacion, el segundo pisaria al primero y se perderia
    // justo lo que hay que ver.
    await guardarEnBuzon(DESTINO, 'token', [
      rechazo('primera razon'),
      rechazo('segunda razon')
    ]);

    const filas = JSON.parse(
      (llamado.mock.calls[0] as [string, RequestInit])[1].body as string
    ) as { id: string }[];

    expect(filas).toHaveLength(2);
    expect(filas[0]?.id).not.toBe(filas[1]?.id);
  });

  it('CON LA CARGA DEL RPC, o el buzon no puede reenviar nada', async () => {
    // El buzon dice de si mismo "se conserva entero, con la carga", y para el
    // caso que mas importa —una orden que el servidor rechazo— guardaba solo el
    // id. Esa orden llego a la cola partida en seis filas, el conector la
    // rearmo para mandarla, y esas seis filas ya salieron de la cola: si el
    // agregado no queda aca, no queda en ninguna parte.
    const llamado = vi.fn().mockResolvedValue(new Response('[]', { status: 201 }));
    vi.stubGlobal('fetch', llamado);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await guardarEnBuzon(DESTINO, 'token', [
      {
        ...rechazo('el producto no existe'),
        rpc: { funcion: 'create_order', payload: { id: 'x', total: 9900 } }
      }
    ]);

    const filas = JSON.parse(
      (llamado.mock.calls[0] as [string, RequestInit])[1].body as string
    ) as { payload: { rpc?: { funcion: string; payload: unknown } } }[];

    expect(filas[0]?.payload.rpc).toEqual({
      funcion: 'create_order',
      payload: { id: 'x', total: 9900 }
    });
  });

  it('y lo que no la trae se guarda igual, sin inventar una vacia', async () => {
    // Un rechazo que nace en `agrupar` no paso por ningun RPC. Guardar un `rpc`
    // vacio haria creer que se puede reenviar cuando no.
    const llamado = vi.fn().mockResolvedValue(new Response('[]', { status: 201 }));
    vi.stubGlobal('fetch', llamado);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await guardarEnBuzon(DESTINO, 'token', [rechazo('los pagos no suman')]);

    const filas = JSON.parse(
      (llamado.mock.calls[0] as [string, RequestInit])[1].body as string
    ) as { payload: Record<string, unknown> }[];

    expect(filas[0]?.payload).not.toHaveProperty('rpc');
  });

  it('sin rechazos no toca la red', async () => {
    const llamado = vi.fn();
    vi.stubGlobal('fetch', llamado);

    await guardarEnBuzon(DESTINO, 'token', []);

    expect(llamado).not.toHaveBeenCalled();
  });
});

describe('que falle el buzon no puede tumbar la subida', () => {
  it('no lanza si el servidor rechaza la escritura', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('no', { status: 403 })));
    const aviso = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // Lanzar aca perderia tambien lo que SI se podia subir.
    await expect(guardarEnBuzon(DESTINO, 'token', [rechazo('x')])).resolves.toBeUndefined();
    expect(aviso).toHaveBeenCalled();
  });

  it('no lanza si no hay red', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red')));
    const aviso = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(guardarEnBuzon(DESTINO, 'token', [rechazo('x')])).resolves.toBeUndefined();
    expect(aviso).toHaveBeenCalled();
  });

  it('avisa por consola: un rechazo silencioso es lo mismo que descartarlo', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('[]', { status: 201 })));
    const aviso = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await guardarEnBuzon(DESTINO, 'token', [rechazo('x')]);

    expect(aviso).toHaveBeenCalledWith(
      expect.stringContaining('al buzon'),
      expect.anything()
    );
  });
});
