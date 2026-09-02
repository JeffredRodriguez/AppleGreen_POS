/**
 * EL PUENTE DE DATOS, del lado del main.
 *
 * Tres cosas y nada mas:
 *
 *   datos:suscribir     un nombre entra, filas salen — y siguen saliendo
 *   datos:desuscribir   dejar de mirar
 *   datos:escribir      una operacion con nombre, validada
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE LA SUSCRIPCION DEVUELVE LA PRIMERA TANDA EN LA MISMA RESPUESTA.
 *
 * Lo natural seria suscribir y esperar el primer evento. Pero el evento viaja
 * por `webContents.send` y la respuesta del `invoke` por otro camino: el
 * primer `datos:cambio` puede llegarle al renderer ANTES de que el `invoke`
 * resuelva, o sea antes de que la pantalla sepa que se suscribio. Devolverla
 * adentro de la respuesta hace que ese orden no exista.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * UNA SUSCRIPCION POR VENTANA Y POR CONSULTA.
 *
 * La llave es `<id de la ventana>:<nombre>`, y suscribirse de nuevo REEMPLAZA
 * la anterior. Es lo que hace que recargar el renderer no acumule vigilantes:
 * en un recargado el `useEffect` de React no alcanza a limpiar nada —la pagina
 * se va sin avisar— y sin esto quedaria un `watch` corriendo por cada F5, cada
 * uno consultando SQLite para siempre.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { ipcMain } from 'electron';
import type { WebContents } from 'electron';
import { CONSULTAS, esConsultaConocida, leerFilas } from './consultas.js';
import type { NombreDeConsulta } from './consultas.js';
import { aplicar, escrituraSchema } from './escrituras.js';
import type { ContextoDeOrden } from './escrituras.js';
import { baseLista } from '../sync/replica.js';
import { businessDayOf } from '@agk/core';
import { offsetConocido } from '../clockOffset.js';
import { idDelDispositivo } from '../dispositivo.js';
import { leerSesion } from '../auth/sessionStore.js';
import { recogerLasFotosDespues } from '../imagenes/puente.js';

/**
 * Cuanto espera el vigilante antes de volver a consultar.
 *
 * Una bajada del motor de sync puede tocar muchas filas en rafaga; sin freno,
 * cada una dispararia una consulta y un mensaje por IPC. Un cuarto de segundo
 * no se nota en una pantalla y junta la rafaga entera en una sola vuelta.
 */
const FRENO_MS = 250;

interface Vigilante {
  cortar: AbortController;
  ventana: WebContents;
}

const vigilantes = new Map<string, Vigilante>();

const llave = (ventana: WebContents, nombre: string): string => `${String(ventana.id)}:${nombre}`;

function soltar(clave: string): void {
  const vigilante = vigilantes.get(clave);
  if (vigilante === undefined) return;
  vigilante.cortar.abort();
  vigilantes.delete(clave);
}

/** Todo lo que miraba una ventana que ya no existe. */
function soltarLoDeLaVentana(ventana: WebContents): void {
  for (const [clave, vigilante] of vigilantes) {
    if (vigilante.ventana === ventana) soltar(clave);
  }
}

export type RespuestaDeSuscripcion =
  | { ok: true; filas: unknown[] }
  | { ok: false; motivo: 'sin-replica' | 'consulta-desconocida' };

/**
 * La hora CORREGIDA, en ISO.
 *
 * `offsetConocido()` es cuanto adelanta el reloj de esta PC (README 5.5), asi
 * que restarlo da la hora del servidor. Un `deleted_at` sellado con un reloj
 * corrido puede quedar en el futuro, y ordenar por esa columna despues miente.
 */
const ahoraCorregido = (): string => new Date(Date.now() - (offsetConocido() ?? 0)).toISOString();

/**
 * COMO SE LLAMA EL NEGOCIO EN EL PAPEL.
 *
 * Constantes por ahora, y se dice: la pantalla que las edite llega con la
 * gestion de Ajustes en F5. Estan aca —y no en el componente que imprime—
 * porque van GUARDADAS dentro del ticket de cada orden: reimprimir una de hace
 * un mes tiene que sacar el papel de entonces (README 5.7).
 */
const NEGOCIO = 'Apple Green';
const LOCAL = 'Bagaces, Guanacaste';
const PIE = '¡Gracias por su compra!';
/** 80 mm. Se decide de verdad cuando compren la impresora (README 5.7). */
const ANCHO_DE_PAPEL = 80;

/**
 * Todo lo que la pantalla NO puede decidir sobre una orden.
 *
 * `null` cuando no hay sesion: sin saber quien cobra no se escribe una venta,
 * porque el empleado es el rastro y el rastro es todo el control que tiene el
 * negocio (README 5.8).
 */
function contextoDeOrden(): ContextoDeOrden | null {
  const sesion = leerSesion();
  if (sesion === null) return null;

  const cuando = ahoraCorregido();
  return {
    deviceId: idDelDispositivo(),
    employeeId: sesion.empleadoId,
    employeeName: sesion.nombre,
    // El dia de negocio sale del reloj CORREGIDO y del corte de las 5 am: a
    // las 11 de la noche del martes la venta sigue siendo del martes, y a las
    // 2 de la mañana del miercoles tambien (README 5.5).
    businessDay: businessDayOf(new Date(cuando)),
    createdAt: cuando,
    clockOffsetMs: offsetConocido(),
    negocio: NEGOCIO,
    local: LOCAL,
    paperWidth: ANCHO_DE_PAPEL,
    pie: PIE
  };
}

export function abrirElPuenteDeDatos(): void {
  /**
   * Mirar una consulta. La primera tanda viaja en la respuesta; las siguientes
   * llegan por `datos:cambio`.
   */
  ipcMain.handle(
    'datos:suscribir',
    async (evento, nombre: unknown): Promise<RespuestaDeSuscripcion> => {
      if (!esConsultaConocida(nombre)) {
        console.error('[datos] alguien pidio una consulta que no existe:', nombre);
        return { ok: false, motivo: 'consulta-desconocida' };
      }

      const base = await baseLista();
      if (base === null) return { ok: false, motivo: 'sin-replica' };

      const ventana = evento.sender;
      const clave = llave(ventana, nombre);
      soltar(clave); // un recargado no deja al anterior corriendo

      const consulta = CONSULTAS[nombre as NombreDeConsulta];
      const cortar = new AbortController();
      vigilantes.set(clave, { cortar, ventana });
      ventana.once('destroyed', () => soltarLoDeLaVentana(ventana));

      base.watch(
        consulta.sql,
        [],
        {
          onResult: (resultado) => {
            if (ventana.isDestroyed()) {
              soltar(clave);
              return;
            }
            ventana.send('datos:cambio', {
              nombre,
              // `resultado.array` y no `rows._array`: el segundo esta marcado
              // como deprecado en el SDK y devuelve `any[]`.
              filas: leerFilas(consulta, resultado.array, (motivo) =>
                console.error('[datos] fila descartada en', nombre, '—', motivo)
              )
            });
          },
          onError: (causa) => console.error('[datos] fallo el vigilante de', nombre, causa)
        },
        { signal: cortar.signal, throttleMs: FRENO_MS }
      );

      // La primera tanda se consulta aca y no se espera del vigilante: ver la
      // cabecera del archivo.
      const filas = await base.getAll(consulta.sql);
      return {
        ok: true,
        filas: leerFilas(consulta, filas, (motivo) =>
          console.error('[datos] fila descartada en', nombre, '—', motivo)
        )
      };
    }
  );

  ipcMain.handle('datos:desuscribir', (evento, nombre: unknown) => {
    if (typeof nombre === 'string') soltar(llave(evento.sender, nombre));
  });

  /**
   * Escribir. Lo que llega se valida contra `escrituraSchema` ANTES de tocar
   * nada: es una frontera, y del otro lado hay codigo que carga fuentes de la
   * red (README 11).
   */
  ipcMain.handle('datos:escribir', async (_evento, carga: unknown) => {
    const leida = escrituraSchema.safeParse(carga);
    if (!leida.success) {
      const motivo = leida.error.issues.map((i) => i.message).join('; ');
      console.error('[datos] escritura rechazada:', motivo);
      return { ok: false, motivo };
    }

    const base = await baseLista();
    if (base === null) return { ok: false, motivo: 'La base local todavía no está abierta.' };

    try {
      const hecho = await aplicar(
        base,
        leida.data,
        ahoraCorregido(),
        contextoDeOrden() ?? undefined
      );

      // Guardar un producto puede haber dejado una foto sin dueño: la que
      // tenia antes. Se programa la recoleccion en vez de borrarla aca —
      // recolectar le pregunta al servidor cuales llaves siguen en uso, y eso
      // es lo que la hace segura con la cola de sync de por medio.
      if (hecho.ok && leida.data.nombre === 'guardarProducto') recogerLasFotosDespues();

      return hecho;
    } catch (causa) {
      console.error('[datos] no se pudo escribir', leida.data.nombre, causa);
      return { ok: false, motivo: 'No se pudo escribir en la base local.' };
    }
  });
}

/** Al cerrar la app: que no quede ningun vigilante mirando una base cerrada. */
export function cerrarElPuenteDeDatos(): void {
  for (const clave of [...vigilantes.keys()]) soltar(clave);
}
