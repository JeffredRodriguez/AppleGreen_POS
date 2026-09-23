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
 * UNA SUSCRIPCION POR VENTANA, POR CONSULTA Y POR PARAMETROS.
 *
 * La llave es `<id de la ventana>:<nombre>:<parametros>`, y suscribirse de
 * nuevo REEMPLAZA la anterior. Es lo que hace que recargar el renderer no
 * acumule vigilantes: en un recargado el `useEffect` de React no alcanza a
 * limpiar nada —la pagina se va sin avisar— y sin esto quedaria un `watch`
 * corriendo por cada F5, cada uno consultando SQLite para siempre.
 *
 * Los parametros entran en la llave porque el ticket de la orden A y el de la
 * orden B son la MISMA consulta con distinto argumento: sin ellos, abrir la
 * segunda apagaria el vigilante de la primera — y, peor, las filas de una
 * llegarian rotuladas con el nombre que la otra esta escuchando.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { ipcMain } from 'electron';
import type { WebContents } from 'electron';
import { CONSULTAS, esConsultaConocida, leerFilas, leerParametros } from './consultas.js';
import type { NombreDeConsulta } from './consultas.js';
import { aplicar, escrituraSchema } from './escrituras.js';
import type { ContextoDeOrden } from './escrituras.js';
import { baseLista } from '../sync/replica.js';
import type { PowerSyncDatabase } from '@powersync/node';
import { businessDayOf } from '@agk/core';
import { offsetConocido } from '../clockOffset.js';
import { idDelDispositivo } from '../dispositivo.js';
import { leerSesion } from '../auth/sessionStore.js';
import { guardarFoto } from '../auth/cacheDeEmpleados.js';
import { recogerLasFotosDespues } from '../imagenes/puente.js';
import { imprimirTicket } from '../printing/puente.js';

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

const llave = (ventana: WebContents, nombre: string, parametros: readonly unknown[]): string =>
  `${String(ventana.id)}:${nombre}:${JSON.stringify(parametros)}`;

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
  yaAvisadas.delete(ventana);
}

/**
 * LAS VENTANAS QUE YA TIENEN SU LIMPIEZA ENGANCHADA.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * UNA POR VENTANA, NO UNA POR SUSCRIPCION.
 *
 * `once('destroyed')` estaba adentro de `datos:suscribir`, asi que se
 * enganchaba de nuevo en CADA consulta. El handler es el mismo y suelta la
 * ventana entera, asi que los diez de mas no hacian nada — pero Node los
 * cuenta, y a partir del onceavo escupe el
 *
 *     MaxListenersExceededWarning: 11 destroyed listeners added to [WebContents]
 *
 * que es una fuga de verdad aunque esta sea chiquita. Se llego al numero solo:
 * Tomar Orden mira cinco consultas y ahora se queda montada (es la vista
 * persistente), Ordenes suma dos con las cuentas abiertas, y la caja otras
 * tantas.
 *
 * Un `Set` y no un contador: lo que hay que saber es "esta ventana ya tiene la
 * suya", no cuantas veces se pidio.
 * ────────────────────────────────────────────────────────────────────────────
 */
const yaAvisadas = new WeakSet<WebContents>();

export type RespuestaDeSuscripcion =
  | { ok: true; filas: unknown[] }
  | { ok: false; motivo: 'sin-replica' | 'consulta-desconocida' | 'parametros-invalidos' };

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
    employeeRole: sesion.rol,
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
    async (evento, nombre: unknown, crudos: unknown): Promise<RespuestaDeSuscripcion> => {
      if (!esConsultaConocida(nombre)) {
        console.error('[datos] alguien pidio una consulta que no existe:', nombre);
        return { ok: false, motivo: 'consulta-desconocida' };
      }

      const consulta = CONSULTAS[nombre as NombreDeConsulta];
      // Los valores tambien son frontera: van por `?` y ademas validados de a
      // uno, para que un `business_day` inventado no llegue a la base.
      const parametros = leerParametros(consulta, crudos);
      if (parametros === null) {
        console.error('[datos] parametros invalidos para', nombre, crudos);
        return { ok: false, motivo: 'parametros-invalidos' };
      }

      const base = await baseLista();
      if (base === null) return { ok: false, motivo: 'sin-replica' };

      const ventana = evento.sender;
      const clave = llave(ventana, nombre, parametros);
      soltar(clave); // un recargado no deja al anterior corriendo

      const cortar = new AbortController();
      vigilantes.set(clave, { cortar, ventana });
      if (!yaAvisadas.has(ventana)) {
        yaAvisadas.add(ventana);
        ventana.once('destroyed', () => soltarLoDeLaVentana(ventana));
      }

      base.watch(
        consulta.sql,
        parametros,
        {
          onResult: (resultado) => {
            if (ventana.isDestroyed()) {
              soltar(clave);
              return;
            }
            ventana.send('datos:cambio', {
              nombre,
              // Los parametros vuelven con las filas: es como la pantalla sabe
              // que estas son las suyas y no las de otra orden abierta al lado.
              parametros,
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
      const filas = await base.getAll(consulta.sql, parametros);
      return {
        ok: true,
        filas: leerFilas(consulta, filas, (motivo) =>
          console.error('[datos] fila descartada en', nombre, '—', motivo)
        )
      };
    }
  );

  ipcMain.handle('datos:desuscribir', (evento, nombre: unknown, crudos: unknown) => {
    if (!esConsultaConocida(nombre)) return;
    const parametros = leerParametros(CONSULTAS[nombre as NombreDeConsulta], crudos);
    if (parametros === null) return;
    soltar(llave(evento.sender, nombre, parametros));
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

      // Tocar un empleado cambia quien puede entrar SIN RED. Ver la nota de
      // `refrescarLaFotoDesdeLaReplica`.
      if (hecho.ok && TOCAN_AL_EMPLEADO.has(leida.data.nombre)) {
        await refrescarLaFotoDesdeLaReplica(base);
      }

      /*
       * EL TICKET SALE DESPUES DE QUE LA VENTA ESTA ESCRITA, y sin esperarlo.
       * La orden ya esta en el disco y ya tiene su numero; que la impresora
       * tarde —o que no haya ninguna— no puede tener a alguien parado frente a
       * la caja (README 5.7).
       */
      if (hecho.ok && hecho.ticket !== undefined) imprimirTicket(hecho.ticket);

      // El ticket no cruza el IPC: la pantalla no lo necesita y es lo mas
      // pesado que devuelve esta llamada.
      if (hecho.ok && hecho.ticket !== undefined) {
        return { ok: true, ...(hecho.id === undefined ? {} : { id: hecho.id }),
                 ...(hecho.numero === undefined ? {} : { numero: hecho.numero }) };
      }
      return hecho;
    } catch (causa) {
      console.error('[datos] no se pudo escribir', leida.data.nombre, causa);
      return { ok: false, motivo: 'No se pudo escribir en la base local.' };
    }
  });
}

/**
 * LAS ESCRITURAS QUE CAMBIAN QUIEN PUEDE ENTRAR SIN RED.
 *
 * `guardarEmpleado` esta adentro aunque solo toque el nombre y el rol: el rol
 * decide lo que esa persona puede hacer, y una foto con el rol viejo deja al
 * empleado de ayer entrando como dueño durante el proximo corte de internet.
 */
const TOCAN_AL_EMPLEADO = new Set([
  'crearEmpleado',
  'guardarEmpleado',
  'cambiarPin',
  'empleadoActivo'
]);

/**
 * LA FOTO PARA ENTRAR SIN RED, REARMADA DESDE LA REPLICA.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE NO ALCANZABA CON LA FOTO QUE SE BAJA AL ENTRAR.
 *
 * `entrar.ts` refresca la foto pidiendole los empleados AL SERVIDOR cada vez
 * que alguien entra con red. Eso deja un hueco entero: a quien se acaba de dar
 * de alta no lo conoce el servidor todavia —su fila esta en la cola— asi que
 * la foto tampoco lo conoce, y sin internet no puede entrar NUNCA hasta que
 * su alta suba y ademas alguien mas entre con red.
 *
 * La replica, en cambio, ya lo tiene: el alta se escribe ahi primero. Asi que
 * la foto se rearma desde la replica cada vez que un empleado cambia, y el
 * alta vale para el login sin red en el acto.
 *
 * Que falle no tumba la escritura: el empleado quedo dado de alta igual. Lo
 * unico que se pierde es poder entrar sin red hasta la proxima vez.
 * ────────────────────────────────────────────────────────────────────────────
 */
async function refrescarLaFotoDesdeLaReplica(base: PowerSyncDatabase): Promise<void> {
  try {
    const filas = await base.getAll<{
      id: string;
      name: string;
      role: string;
      pin_hash: string | null;
      is_active: number | null;
    }>(
      // El `deleted_at IS NULL` va en el SQL y esta bien que vaya: esto no es
      // una consulta de pantalla —esas bajan todo y filtran en el dominio—
      // sino la lista de quien puede ENTRAR, y alguien borrado no entra.
      'SELECT id, name, role, pin_hash, is_active FROM employees WHERE deleted_at IS NULL'
    );

    guardarFoto(
      filas
        .filter((f) => typeof f.pin_hash === 'string' && f.pin_hash !== '')
        .map((f) => ({
          id: f.id,
          nombre: f.name,
          rol: f.role === 'owner' ? ('owner' as const) : ('employee' as const),
          pinHash: f.pin_hash ?? '',
          activo: f.is_active === 1
        }))
    );
  } catch (causa) {
    console.error('[auth] no se pudo rearmar la foto de empleados', causa);
  }
}

/** Al cerrar la app: que no quede ningun vigilante mirando una base cerrada. */
export function cerrarElPuenteDeDatos(): void {
  for (const clave of [...vigilantes.keys()]) soltar(clave);
}
