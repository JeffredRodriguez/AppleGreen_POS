/**
 * LO QUE EL RENDERER PUEDE ESCRIBIR EN LA REPLICA.
 *
 * La otra mitad de `consultas.ts`, con la misma regla: el renderer manda un
 * NOMBRE y una carga validada, nunca SQL. El SQL se arma aca.
 *
 * Escribir en la replica es lo unico que hace falta para que algo suba: el
 * motor de sync anota el cambio en su cola, `agrupar` lo clasifica y
 * `conector` lo manda. El catalogo va por CRUD normal —tiene policies de
 * insert y de update—, asi que estas escrituras terminan en un POST o un PATCH
 * de PostgREST sin pasar por ningun RPC.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * NADA SE BORRA. TRES ESTADOS, DOS COLUMNAS Y UNA REGLA.
 *
 *   `is_available`  se acabo hoy. Se apaga y se prende varias veces por semana.
 *   `is_active`     el dueño lo retiro del menu.
 *   `deleted_at`    se borro.
 *
 * Las dos ultimas SIEMPRE se escriben juntas. Podrian moverse por separado
 * —Postgres las deja— y entonces existirian filas activas pero borradas, o
 * inactivas sin fecha, y cada pantalla resolveria a mano cual gana. Una sola
 * decision, dos columnas, escritas en el mismo UPDATE.
 *
 * Y no hay DELETE en ninguna parte: ninguna tabla tiene policy de borrado, y
 * PostgREST responde 204 a un DELETE que RLS filtro sin borrar nada — un exito
 * que no hizo nada (ver `agrupar.ts`).
 * ────────────────────────────────────────────────────────────────────────────
 */
import { z } from 'zod';
import {
  armarTicket,
  can,
  canTransition,
  cashMovementPayloadSchema,
  categoriaSchema,
  columnasDeCategoria,
  columnasDeGrupo,
  columnasDeProducto,
  columnasDeVariante,
  closeShiftPayloadSchema,
  columnasDePromocion,
  hashDePin,
  createOrderPayloadSchema,
  denominacionSchema,
  grupoDeVariantesSchema,
  loQueDeberiaHaber,
  openShiftPayloadSchema,
  pinYaEstaEnUso,
  promocionSchema,
  recordatorioParaGuardarSchema,
  nuevaOrdenSchema,
  numeroVisible,
  pagoNuevoSchema,
  productoSchema,
  uuidV7,
  varianteSchema
} from '@agk/core';
import type {
  Categoria,
  CreateOrderPayload,
  Denominacion,
  Promocion,
  GrupoDeVariantes,
  NuevaOrden,
  PagoNuevo,
  PaperWidth,
  Producto,
  TicketDocument,
  Variante
} from '@agk/core';
import {
  cashMovementKindSchema,
  CUANTOS_AVISOS,
  colonesPositivosSchema,
  idSchema,
  roleSchema
} from '@agk/core';

/**
 * Lo minimo que hace falta de la base, escrito como interfaz propia.
 *
 * `AbstractPowerSyncDatabase` entra por forma, y los tests entran con un objeto
 * de tres funciones. Es lo mismo que hace `cierreDiferido.ts`: la capa que
 * decide no necesita el SDK entero para poder probarse.
 */
export interface Transaccion {
  execute: (sql: string, params?: unknown[]) => Promise<unknown>;
  getAll: <T>(sql: string, params?: unknown[]) => Promise<T[]>;
}

export interface BaseEscribible {
  writeTransaction: <T>(fn: (tx: Transaccion) => Promise<T>) => Promise<T>;
}

/* ==========================================================================
   EL CONTRATO DE LO QUE CRUZA.
   ========================================================================== */

export const escrituraSchema = z.discriminatedUnion('nombre', [
  z.object({ nombre: z.literal('guardarCategoria'), categoria: categoriaSchema }),
  z.object({ nombre: z.literal('guardarProducto'), producto: productoSchema }),
  z.object({
    nombre: z.literal('disponibilidad'),
    id: idSchema,
    disponible: z.boolean()
  }),
  z.object({ nombre: z.literal('eliminarProducto'), id: idSchema }),
  z.object({ nombre: z.literal('restaurarProducto'), id: idSchema }),
  z.object({ nombre: z.literal('eliminarCategoria'), id: idSchema }),
  z.object({ nombre: z.literal('restaurarCategoria'), id: idSchema }),
  z.object({ nombre: z.literal('guardarGrupo'), grupo: grupoDeVariantesSchema }),
  z.object({ nombre: z.literal('eliminarGrupo'), id: idSchema }),
  z.object({ nombre: z.literal('guardarVariante'), variante: varianteSchema }),
  z.object({ nombre: z.literal('eliminarVariante'), id: idSchema }),
  z.object({ nombre: z.literal('crearOrden'), orden: nuevaOrdenSchema }),

  /**
   * COBRAR UNA CUENTA QUE YA ESTABA ABIERTA.
   *
   * Solo el id y los pagos. NADA de la orden viaja de nuevo: el total, las
   * lineas y el cliente ya estan escritos, y una puerta que los aceptara seria
   * una puerta para reescribir una venta cobrada.
   */
  z.object({
    nombre: z.literal('cobrarCuenta'),
    /**
     * LAS RONDAS DE LA CUENTA, cada una con lo que le toca.
     *
     * Una cuenta son varias ordenes (README 5.24) y `settle_order` cobra UNA,
     * exacta. Quien paga no paga por ronda: pone un billete sobre el total. El
     * reparto entre rondas lo hace `repartirEntreLasOrdenes` del lado de la
     * vista, y lo que llega aca es el resultado — por eso viene una lista y no
     * un id suelto.
     *
     * LAS N EN LA MISMA TRANSACCION. Cobrar la mitad de una cuenta y que la
     * otra mitad falle deja una mesa que ya se fue con plata sin registrar y
     * una fila que nadie sabe cobrar. En la replica es todo o nada; arriba son
     * N llamadas, cada una idempotente por los ids de sus pagos, que la cola
     * reintenta hasta que entran.
     */
    rondas: z
      .array(
        z.object({
          id: idSchema,
          pagos: z.array(pagoNuevoSchema)
        })
      )
      .min(1, 'una cuenta sin rondas no se cobra')
      .refine((r) => r.some((una) => una.pagos.length > 0), {
        message: 'un cobro sin pagos no cobra nada'
      })
  }),
  z.object({
    nombre: z.literal('cambiarEstado'),
    id: idSchema,
    /**
     * `pending` SI ES UN DESTINO desde F6: quien toca "Empezar" en la tarjeta
     * equivocada tiene que poder devolverla, y la unica alternativa era
     * anularla — contar una perdida por un toque de mas (README 5.20).
     */
    estado: z.enum(['pending', 'preparing', 'ready', 'delivered', 'cancelled']),
    /**
     * QUIEN LO HIZO, elegido en la pantalla. Es la excepcion declarada a
     * "el rastro sale de la sesion" y esta explicada en
     * `cambioDeEstadoPayloadSchema`: en el mostrador hay una sesion abierta y
     * varias manos, asi que un autor sacado de la sesion diria siempre lo
     * mismo. Obligatorio aca aunque el RPC lo acepte ausente — del lado del
     * servidor la ausencia existe para los cambios que se encolaron antes de
     * que este campo existiera, no para los que se escriben hoy.
     */
    porQuien: idSchema,
    /* Libre y opcional desde F6: el rastro es `order_status_history` y
       `cancelled_by`, no esto. Ver `cambiarEstado`, mas abajo. Sin `min(1)`
       porque la pantalla manda lo que se escribio, y lo que se escribio puede
       ser nada — normalizarlo a NULL es de quien escribe, no del schema. */
    motivo: z.string().trim().max(200).optional()
  }),

  /* --- La caja (README 5.6) ------------------------------------------------
   *
   * NI LA HORA NI EL MONTO VIAJAN COMO LOS PIDE EL CONTRATO, y las dos cosas
   * son a proposito:
   *
   *   `openedAt` no esta       lo pone el proceso principal con el reloj
   *                            CORREGIDO. Una PC con la hora corrida abriria
   *                            el turno en el dia de negocio equivocado, y las
   *                            huerfanas que adopta salen de ese dia.
   *
   *   el monto Y el desglose   desde que la pantalla tiene dos formas de decir
   *                            cuanta plata hay —contarla o escribirla— el
   *                            monto ya no se puede derivar: cuando se
   *                            escribio no hay conteo del que sacarlo. Viajan
   *                            los dos y el `refine` del payload exige que
   *                            cuadren SI hay desglose. Derivarlo cuando lo
   *                            hay seria peor que comprobarlo: TAPARIA un bug
   *                            de la pantalla en vez de decirlo.
   *
   *   el monto es POSITIVO     el signo lo pone el tipo, aca abajo. La persona
   *                            elige "entra" o "sale" y escribe cuanto; pedirle
   *                            un menos delante es pedirle que traduzca.
   *
   *   `quien` es opcional      lo elige la pantalla, como `porQuien` en el
   *                            cambio de estado y por el mismo hecho: una
   *                            sesion y varias manos. Sin el se cae al
   *                            empleado de la sesion, que es lo que habia.
   */
  z.object({
    nombre: z.literal('abrirTurno'),
    id: idSchema,
    monto: colonesPositivosSchema,
    desglose: z.array(denominacionSchema),
    quien: idSchema.optional()
  }),
  z.object({
    nombre: z.literal('cerrarTurno'),
    id: idSchema,
    monto: colonesPositivosSchema,
    desglose: z.array(denominacionSchema),
    quien: idSchema.optional()
  }),
  /* --- Las promociones (README 5.16) ---------------------------------------
   *
   * NO HAY 'eliminarPromocion', y no es un olvido: `promotions` no tiene
   * `deleted_at` y ninguna tabla de `public` tiene policy de DELETE. Una promo
   * ademas la referencian las filas de `order_discounts` que genero, y esas son
   * ventas: borrarla dejaria descuentos sin nadie que los explique. Lo que se
   * hace es apagarla.
   */
  z.object({ nombre: z.literal('guardarPromocion'), promocion: promocionSchema }),
  /* --- Los recordatorios ---------------------------------------------------
   *
   * CRUD normal, como el catalogo: no tocan ningun total, ningun arqueo y
   * ninguna venta, asi que no hay RPC de por medio (README 5.11).
   *
   * `avisar` NO es "guardar": sube el contador de avisos ya mostrados y nada
   * mas. Guardar el recordatorio entero desde el aviso pisaria el texto y la
   * fecha con los que la pantalla tenia en memoria — que es exactamente lo que
   * `promocionActiva` evita del otro lado.
   */
  z.object({
    nombre: z.literal('guardarRecordatorio'),
    recordatorio: recordatorioParaGuardarSchema
  }),
  z.object({
    nombre: z.literal('avisarRecordatorio'),
    id: idSchema,
    avisado: z.int().min(0).max(CUANTOS_AVISOS)
  }),
  z.object({
    nombre: z.literal('recordatorioHecho'),
    id: idSchema,
    hecho: z.boolean()
  }),
  z.object({
    nombre: z.literal('eliminarRecordatorio'),
    id: idSchema
  }),
  z.object({
    nombre: z.literal('promocionActiva'),
    id: idSchema,
    activa: z.boolean()
  }),

  /* --- Los empleados (README 5.8) ------------------------------------------
   *
   * LA UNICA SECCION QUE EL EMPLEADO NO VE, y la unica celda de la matriz de
   * permisos que separa a los dos roles. Del lado del servidor lo garantizan
   * dos policies —`empleados_los_agrega_el_dueno` y `..._los_edita_el_dueno`,
   * las dos con `es_dueno()`—; la pantalla lo repite para que el empleado no
   * vea un formulario que va a terminar en el buzon.
   *
   * EL PIN VIAJA EN CLARO POR EL IPC, y es a proposito: el hash se calcula acá,
   * en el proceso principal, porque comprobar que no lo use nadie mas necesita
   * leer TODOS los `pin_hash` — y esos no cruzan al renderer nunca (ver la
   * consulta de empleados en `consultas.ts`). Es el mismo camino que ya hace el
   * login. El PIN no se guarda, no se registra y no sale de la maquina.
   */
  z.object({
    nombre: z.literal('crearEmpleado'),
    id: idSchema,
    /** Como se llama. Es lo que va a aparecer en `applied_by` de cada rastro. */
    comoSeLlama: z.string().trim().min(1).max(60),
    rol: roleSchema,
    /** Seis digitos, el mismo largo que la edge function y el login. */
    pin: z.string().regex(/^\d{6}$/, 'el PIN son seis dígitos')
  }),
  z.object({
    nombre: z.literal('guardarEmpleado'),
    id: idSchema,
    comoSeLlama: z.string().trim().min(1).max(60),
    rol: roleSchema
  }),
  /** Cambiar el PIN es su propia operacion: toca una columna y ninguna mas. */
  z.object({
    nombre: z.literal('cambiarPin'),
    id: idSchema,
    pin: z.string().regex(/^\d{6}$/, 'el PIN son seis dígitos')
  }),
  /** Un empleado no se borra: se desactiva. Borrarlo deja meses sin autor. */
  z.object({
    nombre: z.literal('empleadoActivo'),
    id: idSchema,
    activo: z.boolean()
  }),

  z.object({
    nombre: z.literal('movimientoDeCaja'),
    id: idSchema,
    /** `payout` no se elige a mano: lo escribe la anulacion (README 5.12). */
    tipo: cashMovementKindSchema.exclude(['payout']),
    monto: colonesPositivosSchema.positive(),
    motivo: z.string().trim().min(1).max(200)
  })
]);

export type Escritura = z.infer<typeof escrituraSchema>;

export type ResultadoEscritura =
  | {
      ok: true;
      id?: string;
      numero?: string;
      /**
       * EL TICKET RECIEN ARMADO, para que el proceso principal lo mande a la
       * cola de impresion. Viaja de vuelta en vez de imprimirse aca porque
       * `escrituras.ts` no conoce Electron a proposito: recibe una base con
       * tres funciones y por eso se puede probar sin levantar nada.
       */
      ticket?: TicketDocument;
    }
  | { ok: false; motivo: string };

/**
 * LO QUE LA PANTALLA NO PUEDE SABER, y por eso se le pasa a `aplicar` desde
 * afuera en vez de venir en la carga del IPC.
 *
 * Cada uno de estos campos, puesto por el renderer, seria un dato que se puede
 * falsear: el empleado del rastro, el dia de negocio de los reportes, la hora
 * de la venta. Los sabe el proceso principal y los escribe el proceso
 * principal.
 */
export interface ContextoDeOrden {
  deviceId: string;
  employeeId: string;
  employeeName: string;
  /** Para la matriz de permisos: anular pasa por ella (README 5.8). */
  employeeRole: string;
  /** Ya calculado con el reloj CORREGIDO (README 5.5). */
  businessDay: string;
  createdAt: string;
  clockOffsetMs: number | null;
  negocio: string;
  local?: string;
  paperWidth: PaperWidth;
  pie?: string;
}

/* ==========================================================================
   GUARDAR: NI INSERT NI UPDATE, LOS DOS.

   `INSERT ... ON CONFLICT` no sirve: las tablas locales de PowerSync son
   VISTAS con triggers INSTEAD OF, y un upsert de SQLite no pasa por ahi.

   Y `rowsAffected` tampoco sirve para decidir. El propio SDK lo avisa en su
   tipo: "may be 0 for successful UPDATE and DELETE statements". Una escritura
   que decidiera insertar porque el update dijo cero terminaria con dos filas
   —o con una excepcion de clave duplicada— segun el dia.

   Asi que se pregunta. Adentro de la transaccion, que es lo que hace que
   preguntar y escribir no puedan separarse.
   ========================================================================== */

/**
 * La fila que ya esta, o `null` si es nueva.
 *
 * Se traen las MISMAS columnas que se van a escribir, para poder comparar
 * cual cambio de verdad.
 */
async function filaActual(
  tx: Transaccion,
  tabla: string,
  id: string,
  nombres: readonly string[]
): Promise<Record<string, unknown> | null> {
  const filas = await tx.getAll<Record<string, unknown>>(
    `SELECT ${nombres.join(', ')} FROM ${tabla} WHERE id = ?`,
    [id]
  );
  return filas[0] ?? null;
}

/**
 * `object` y no `Record<string, unknown>`: las interfaces de columnas de
 * `@agk/core` no declaran indice, y TypeScript no las considera asignables a
 * un Record aunque cada campo encaje. Lo que hace falta de ellas son sus
 * claves y sus valores, y eso `Object.entries` lo saca de cualquier objeto.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL UPDATE ESCRIBE SOLO LO QUE CAMBIO. No es una optimizacion.
 *
 * El motor de sync manda en su PATCH las columnas que TOCO el UPDATE, no las
 * que traen un valor distinto. Escribirlas todas hacia que corregirle una
 * tilde al nombre subiera tambien el precio y la foto — y si otra PC acababa
 * de cambiar el precio, lo pisaba con el que esta tenia en memoria desde que
 * abrio el formulario.
 *
 * Con el diff, dos personas editando campos distintos del mismo producto no se
 * chocan. Es la misma razon por la que "se acabó" es su propia operacion de
 * una sola columna, aplicada al formulario entero.
 * ────────────────────────────────────────────────────────────────────────────
 */
async function guardar(
  tx: Transaccion,
  tabla: string,
  id: string,
  columnas: object
): Promise<void> {
  const nombres = Object.keys(columnas);
  const valores = Object.values(columnas);

  const antes = await filaActual(tx, tabla, id, nombres);

  if (antes === null) {
    const huecos = nombres.map(() => '?').join(', ');
    await tx.execute(
      `INSERT INTO ${tabla} (id, ${nombres.join(', ')}) VALUES (?, ${huecos})`,
      [id, ...valores]
    );
    return;
  }

  const cambiadas = nombres.filter((c, i) => !esLoMismo(antes[c], valores[i]));
  // Guardar sin haber cambiado nada no escribe: sin esto, abrir un producto y
  // cerrarlo con "Guardar" mandaria una operacion a la cola por las dudas.
  if (cambiadas.length === 0) return;

  const asignaciones = cambiadas.map((c) => `${c} = ?`).join(', ');
  await tx.execute(`UPDATE ${tabla} SET ${asignaciones} WHERE id = ?`, [
    ...cambiadas.map((c) => valores[nombres.indexOf(c)]),
    id
  ]);
}

/**
 * Si dos valores de una columna son el mismo.
 *
 * `==` con dos iguales y `null`/`undefined` tratados igual: la replica devuelve
 * `null` en una columna vacia y el dominio manda `null`, pero un booleano puede
 * volver como 1 y salir como 1 — comparados con `===` serian distintos si uno
 * llegara como texto. Sin esta indulgencia, cada guardado mandaria columnas que
 * no cambiaron.
 */
function esLoMismo(enLaBase: unknown, aEscribir: unknown): boolean {
  if (enLaBase == null && aEscribir == null) return true;
  if (enLaBase == null || aEscribir == null) return false;
  return String(enLaBase) === String(aEscribir);
}

/* ==========================================================================
   APLICAR.
   ========================================================================== */

/**
 * Escribe una operacion del catalogo.
 *
 * `ahora` se pasa desde afuera para que sea la hora CORREGIDA con el offset del
 * reloj (README 5.5): en una PC con la hora corrida, un `deleted_at` puesto con
 * su propio reloj puede quedar en el futuro o en el dia de negocio equivocado.
 */
export async function aplicar(
  db: BaseEscribible,
  escritura: Escritura,
  ahora: string = new Date().toISOString(),
  contexto?: ContextoDeOrden
): Promise<ResultadoEscritura> {
  switch (escritura.nombre) {
    case 'crearOrden':
      if (contexto === undefined) {
        return { ok: false, motivo: 'No se pudo saber quién está cobrando.' };
      }
      return crearOrden(db, escritura.orden, contexto);
    case 'cobrarCuenta':
      return cobrarCuenta(db, escritura.rondas);
    case 'cambiarEstado':
      if (contexto === undefined) {
        return { ok: false, motivo: 'No se pudo saber quién está en la caja.' };
      }
      return cambiarEstado(db, escritura, contexto, ahora);
    case 'guardarCategoria':
      return guardarCategoria(db, escritura.categoria);
    case 'guardarProducto':
      return guardarProducto(db, escritura.producto);
    case 'disponibilidad':
      return marcarDisponible(db, escritura.id, escritura.disponible);
    case 'eliminarProducto':
      return apagar(db, 'products', escritura.id, ahora);
    case 'restaurarProducto':
      return revivir(db, 'products', escritura.id);
    case 'eliminarCategoria':
      return eliminarCategoria(db, escritura.id, ahora);
    case 'restaurarCategoria':
      return revivir(db, 'categories', escritura.id);
    case 'guardarGrupo':
      return guardarGrupo(db, escritura.grupo);
    case 'eliminarGrupo':
      return apagarVariante(db, 'variant_groups', escritura.id, ahora);
    case 'guardarVariante':
      return guardarVariante(db, escritura.variante);
    case 'eliminarVariante':
      return apagarVariante(db, 'variants', escritura.id, ahora);
    case 'abrirTurno':
      if (contexto === undefined) {
        return { ok: false, motivo: 'No se pudo saber quién abre la caja.' };
      }
      return abrirTurno(db, escritura, contexto, ahora);
    case 'cerrarTurno':
      if (contexto === undefined) {
        return { ok: false, motivo: 'No se pudo saber quién cierra la caja.' };
      }
      return cerrarTurno(db, escritura, contexto, ahora);
    case 'movimientoDeCaja':
      return movimientoDeCaja(db, escritura, ahora);
    case 'crearEmpleado':
      if (contexto === undefined) {
        return { ok: false, motivo: 'No se pudo saber quién está dando el alta.' };
      }
      return crearEmpleado(db, escritura, contexto);
    case 'guardarEmpleado':
      if (contexto === undefined) {
        return { ok: false, motivo: 'No se pudo saber quién está editando.' };
      }
      return guardarEmpleado(db, escritura, contexto);
    case 'cambiarPin':
      if (contexto === undefined) {
        return { ok: false, motivo: 'No se pudo saber quién cambia el PIN.' };
      }
      return cambiarPin(db, escritura.id, escritura.pin, contexto);
    case 'empleadoActivo':
      if (contexto === undefined) {
        return { ok: false, motivo: 'No se pudo saber quién está editando.' };
      }
      return prenderEmpleado(db, escritura.id, escritura.activo, contexto);
    case 'guardarPromocion':
      return guardarPromocion(db, escritura.promocion);
    case 'promocionActiva':
      return prenderPromocion(db, escritura.id, escritura.activa);
    case 'guardarRecordatorio':
      if (contexto === undefined) {
        return { ok: false, motivo: 'No se pudo saber quién lo está anotando.' };
      }
      return guardarRecordatorio(db, escritura.recordatorio, contexto, ahora);
    case 'avisarRecordatorio':
      return avisarRecordatorio(db, escritura.id, escritura.avisado);
    case 'recordatorioHecho':
      return recordatorioHecho(db, escritura.id, escritura.hecho, ahora);
    case 'eliminarRecordatorio':
      return eliminarRecordatorio(db, escritura.id, ahora);
  }
}

async function guardarCategoria(db: BaseEscribible, c: Categoria): Promise<ResultadoEscritura> {
  // `deleted_at` NO esta en las columnas que se escriben, y es a proposito:
  // guardar una categoria no la borra ni la restaura. El borrado tiene su
  // propia operacion, con su propio boton y su propia confirmacion.
  await db.writeTransaction(async (tx) => {
    await guardar(tx, 'categories', c.id, columnasDeCategoria(c));
  });
  return { ok: true };
}

async function guardarProducto(db: BaseEscribible, p: Producto): Promise<ResultadoEscritura> {
  return db.writeTransaction(async (tx) => {
    // La categoria tiene que existir y no estar borrada. Postgres lo frena con
    // la clave foranea, pero recien al SUBIR —o sea, en el buzon, horas
    // despues—. Aca se puede decir que paso mientras la persona mira la
    // pantalla.
    const categoria = await tx.getAll<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM categories WHERE id = ?',
      [p.categoriaId]
    );
    if (categoria.length === 0) {
      return { ok: false as const, motivo: 'Esa categoría ya no existe.' };
    }
    if (categoria[0]?.deleted_at != null) {
      return { ok: false as const, motivo: 'Esa categoría está borrada.' };
    }

    await guardar(tx, 'products', p.id, columnasDeProducto(p));
    return { ok: true as const };
  });
}

/**
 * El interruptor de "se acabo".
 *
 * Es su propia operacion y no un `guardarProducto` con un campo cambiado
 * porque es lo que mas se usa —varias veces por dia, desde la lista, sin abrir
 * ningun formulario— y porque asi no puede pisar un precio que otra PC acaba
 * de cambiar: el UPDATE toca una sola columna.
 */
async function marcarDisponible(
  db: BaseEscribible,
  id: string,
  disponible: boolean
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await tx.execute('UPDATE products SET is_available = ? WHERE id = ?', [
      disponible ? 1 : 0,
      id
    ]);
  });
  return { ok: true };
}

/** Borrado suave: las dos columnas en el mismo UPDATE. */
async function apagar(
  db: BaseEscribible,
  tabla: string,
  id: string,
  ahora: string
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await tx.execute(`UPDATE ${tabla} SET is_active = 0, deleted_at = ? WHERE id = ?`, [ahora, id]);
  });
  return { ok: true };
}

async function revivir(
  db: BaseEscribible,
  tabla: string,
  id: string
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await tx.execute(`UPDATE ${tabla} SET is_active = 1, deleted_at = NULL WHERE id = ?`, [id]);
  });
  return { ok: true };
}

/* --------------------------------------------------------------------------
   LAS VARIANTES: TAMAÑOS Y AGREGADOS.
   -------------------------------------------------------------------------- */

/**
 * Un grupo de variantes. El producto tiene que existir y no estar borrado.
 *
 * Es la misma revision que hace `guardarProducto` con la categoria, por la
 * misma razon: la clave foranea de Postgres lo frenaria, pero recien al SUBIR
 * —o sea en el buzon, horas despues—. Aca se puede decir que paso mientras la
 * persona todavia esta mirando el formulario.
 */
async function guardarGrupo(db: BaseEscribible, g: GrupoDeVariantes): Promise<ResultadoEscritura> {
  return db.writeTransaction(async (tx) => {
    const producto = await tx.getAll<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM products WHERE id = ?',
      [g.productoId]
    );
    if (producto.length === 0) {
      return { ok: false as const, motivo: 'Ese producto ya no existe.' };
    }
    if (producto[0]?.deleted_at != null) {
      return { ok: false as const, motivo: 'Ese producto está borrado.' };
    }

    await guardar(tx, 'variant_groups', g.id, columnasDeGrupo(g));
    return { ok: true as const };
  });
}

async function guardarVariante(db: BaseEscribible, v: Variante): Promise<ResultadoEscritura> {
  return db.writeTransaction(async (tx) => {
    const grupo = await tx.getAll<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM variant_groups WHERE id = ?',
      [v.grupoId]
    );
    if (grupo.length === 0) {
      return { ok: false as const, motivo: 'Ese grupo ya no existe.' };
    }
    if (grupo[0]?.deleted_at != null) {
      return { ok: false as const, motivo: 'Ese grupo está borrado.' };
    }

    await guardar(tx, 'variants', v.id, columnasDeVariante(v));
    return { ok: true as const };
  });
}

/**
 * El borrado suave de una variante o de un grupo: UNA sola columna.
 *
 * No es `apagar`: alla `is_active` y `deleted_at` se escriben juntas porque en
 * products son dos cosas distintas —"se acabo hoy" y "ya no se vende"—. Una
 * variante no se acaba: o esta en la carta o no esta.
 *
 * Borrar un grupo NO borra sus variantes, y no hace falta: `gruposDelProducto`
 * ya no lo pregunta, asi que sus variantes quedan inalcanzables. Marcarlas una
 * por una serian N operaciones mas en la cola para el mismo resultado, y cada
 * una es un elemento que puede terminar en el buzon.
 */
async function apagarVariante(
  db: BaseEscribible,
  tabla: 'variant_groups' | 'variants',
  id: string,
  ahora: string
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await tx.execute(`UPDATE ${tabla} SET deleted_at = ? WHERE id = ?`, [ahora, id]);
  });
  return { ok: true };
}

/**
 * Borrar una categoria con productos vivos adentro NO se permite.
 *
 * No es una regla de cortesia. La clave foranea de Postgres es `ON DELETE
 * RESTRICT`, pero esto es un borrado SUAVE y a Postgres le da igual: la
 * categoria quedaria marcada y sus productos apuntando a algo que ninguna
 * pantalla muestra. Al tomar orden desaparecerian sin que nadie los haya
 * tocado, y el dueño buscaria los productos, no la categoria.
 *
 * Lo que se ofrece en su lugar es borrar los productos primero, que es una
 * decision que la persona toma viendo cuantos son.
 */
async function eliminarCategoria(
  db: BaseEscribible,
  id: string,
  ahora: string
): Promise<ResultadoEscritura> {
  return db.writeTransaction(async (tx) => {
    const vivos = await tx.getAll<{ id: string }>(
      'SELECT id FROM products WHERE category_id = ? AND deleted_at IS NULL',
      [id]
    );
    if (vivos.length > 0) {
      return {
        ok: false as const,
        motivo:
          vivos.length === 1
            ? 'Esa categoría todavía tiene 1 producto. Borralo primero.'
            : `Esa categoría todavía tiene ${String(vivos.length)} productos. Borralos primero.`
      };
    }

    await tx.execute('UPDATE categories SET is_active = 0, deleted_at = ? WHERE id = ?', [
      ahora,
      id
    ]);
    return { ok: true as const };
  });
}


/* ==========================================================================
   CREAR UNA ORDEN: EL AGREGADO ENTERO, EN UNA SOLA TRANSACCION.

   README 5.1, y es la regla que define el proyecto: una orden es
   `Order + OrderItems + pagos + descuentos`, y se escribe COMPLETA O NO SE
   ESCRIBE. Nunca una cabecera insertada y despues N lineas — un corte a la
   mitad deja una orden fantasma sin lineas, y no hay forma limpia de
   detectarla ni de repararla despues.

   Del lado del cliente eso es `writeTransaction`. Del lado del servidor es el
   RPC `create_order`, y `agrupar.ts` rearma el agregado desde la cola para
   llamarlo. Las dos mitades ya existian; esto es lo que faltaba: quien la
   escribe la primera vez.
   ========================================================================== */

/**
 * EL CONSECUTIVO DEL DISPOSITIVO.
 *
 * `max(seq) + 1` para ESTE dispositivo y ESTE dia de negocio, calculado
 * ADENTRO de la transaccion que escribe la orden. Afuera, dos cobros seguidos
 * podrian leer el mismo maximo y sacar el mismo numero — y el indice unico
 * `(device_id, business_day, seq)` rechazaria el segundo del lado del
 * servidor, con la venta ya cobrada.
 *
 * Lo asigna el cliente y no el servidor a proposito: un numero que llega
 * cuando responde la nube no sirve para llamar a alguien que espera en el
 * mostrador (README 7).
 */
async function siguienteSeq(
  tx: Transaccion,
  deviceId: string,
  businessDay: string
): Promise<number> {
  const filas = await tx.getAll<{ ultimo: number | null }>(
    'SELECT max(seq) AS ultimo FROM orders WHERE device_id = ? AND business_day = ?',
    [deviceId, businessDay]
  );
  const ultimo = filas[0]?.ultimo;
  return (typeof ultimo === 'number' ? ultimo : 0) + 1;
}

/**
 * El turno abierto, si hay uno.
 *
 * Es OPCIONAL a proposito: se puede vender sin haber abierto caja, y
 * `open_shift` adopta despues las ordenes huerfanas del mismo dia de negocio
 * (README 5.6). Frenar la venta por no haber abierto la caja seria frenar el
 * negocio por un tramite.
 */
async function turnoAbierto(tx: Transaccion): Promise<string | null> {
  const filas = await tx.getAll<{ id: string }>(
    'SELECT id FROM cash_shifts WHERE closed_at IS NULL LIMIT 1'
  );
  return filas[0]?.id ?? null;
}

async function crearOrden(
  db: BaseEscribible,
  nueva: NuevaOrden,
  contexto: ContextoDeOrden
): Promise<ResultadoEscritura> {
  return db.writeTransaction(async (tx) => {
    // Si ya existe, no se vuelve a escribir. El id lo genero el cliente y ES la
    // clave de idempotencia (README 5.17): tocar "Cobrar" dos veces, o que la
    // pantalla se recargue en el medio, no puede producir dos ventas.
    const yaEsta = await tx.getAll<{ id: string }>('SELECT id FROM orders WHERE id = ?', [
      nueva.id
    ]);
    if (yaEsta.length > 0) {
      // Ya estaba: se devuelve el numero que YA tiene, no uno nuevo. Un
      // reintento tiene que poder repetir el mismo numero en voz alta.
      const suyo = await tx.getAll<{ seq: number }>('SELECT seq FROM orders WHERE id = ?', [
        nueva.id
      ]);
      const seqViejo = suyo[0]?.seq;
      return {
        ok: true as const,
        id: nueva.id,
        ...(typeof seqViejo === 'number'
          ? { numero: numeroVisible(contexto.deviceId, seqViejo) }
          : {})
      };
    }

    const seq = await siguienteSeq(tx, contexto.deviceId, contexto.businessDay);
    const shiftId = await turnoAbierto(tx);

    const sinTicket = {
      id: nueva.id,
      deviceId: contexto.deviceId,
      seq,
      orderSource: 'admin' as const,
      orderType: nueva.orderType,
      status: 'pending' as const,
      ...(nueva.customerName === undefined ? {} : { customerName: nueva.customerName }),
      /* LA NOTA DE TODA LA ORDEN. Se recorta y una en blanco no viaja: "sin
         nota" y "una nota de tres espacios" son lo mismo, y guardarlos
         distinto obliga a todas las consultas a acordarse de los dos. */
      ...(nueva.notes === undefined || nueva.notes.trim() === ''
        ? {}
        : { notes: nueva.notes.trim() }),
      /* LA BANDERA VIAJA, no se deduce de que `payments` venga vacio. El
         payload que sube tiene que DECIR que esto es una cuenta; si el RPC
         tuviera que adivinarlo, un bug que dejara los pagos en cero se subiria
         como cuenta legitima. Ver la migracion `las_cuentas_abiertas`. */
      ...(nueva.abierta === true ? { abierta: true as const } : {}),
      /* LA CUENTA A LA QUE SE SUMA, si esto es otra ronda. La primera no lo
         trae: la cuenta ES esa orden (ver `tabId` en el schema). */
      ...(nueva.tabId === undefined ? {} : { tabId: nueva.tabId }),

      subtotal: nueva.items.reduce((suma, i) => suma + precioDeLinea(i), 0),
      discountTotal: nueva.discounts.reduce((suma, d) => suma + d.amount, 0),
      taxTotal: 0 as const,
      total: 0, // se completa abajo, cuando ya se sabe el subtotal

      businessDay: contexto.businessDay,
      employeeId: contexto.employeeId,
      ...(shiftId === null ? {} : { shiftId }),
      createdAt: contexto.createdAt,
      clockOffsetMs: contexto.clockOffsetMs,

      items: nueva.items.map((i) => ({
        id: i.id,
        productId: i.productId,
        qty: i.qty,
        unitPrice: i.unitPrice,
        variantSelection: i.variantSelection,
        ...(i.notes === undefined || i.notes === '' ? {} : { notes: i.notes }),
        lineTotal: precioDeLinea(i)
      })),
      payments: nueva.payments,
      discounts: nueva.discounts.map((d) => ({
        id: d.id,
        ...(d.orderItemId === undefined ? {} : { orderItemId: d.orderItemId }),
        kind: d.kind,
        value: d.value,
        reason: d.reason,
        amount: d.amount,
        // EL RASTRO SALE DE LA SESION, no de lo que diga la pantalla. Si el
        // renderer pudiera elegirlo, un descuento se podria escribir a nombre
        // de otra persona — y el rastro es todo el control que tiene el
        // negocio (README 5.8).
        appliedBy: contexto.employeeId,
        ...(d.promotionId === undefined ? {} : { promotionId: d.promotionId })
      })),
      ticketDocument: {}
    };
    const conTotal = { ...sinTicket, total: sinTicket.subtotal - sinTicket.discountTotal };

    // El ticket se arma con la orden YA cuadrada y con el numero ya asignado.
    const nombres = Object.fromEntries(nueva.items.map((i) => [i.id, i.nombre]));
    const ticket = armarTicket(conTotal as CreateOrderPayload, {
      numero: numeroVisible(contexto.deviceId, seq),
      empleado: contexto.employeeName,
      negocio: contexto.negocio,
      ...(contexto.local === undefined ? {} : { local: contexto.local }),
      nombresPorLinea: nombres,
      paperWidth: contexto.paperWidth,
      ...(contexto.pie === undefined ? {} : { pie: contexto.pie })
    });
    const orden: CreateOrderPayload = {
      ...conTotal,
      ticketDocument: ticket as unknown as Record<string, unknown>
    };

    // EL MISMO schema que valida el RPC, corriendo ANTES de escribir nada. Una
    // orden que el servidor va a rechazar se encolaria igual, se reintentaria
    // para siempre y nunca llegaria: una venta cobrada que solo existe en esta
    // PC (README 5.11). Aca el error aparece en el mostrador, cuando todavia se
    // puede corregir.
    const leida = createOrderPayloadSchema.safeParse(orden);
    if (!leida.success) {
      return {
        ok: false as const,
        motivo: leida.error.issues.map((i) => i.message).join('; ')
      };
    }

    await escribirLaOrden(tx, leida.data);
    return {
      ok: true as const,
      id: nueva.id,
      numero: numeroVisible(contexto.deviceId, seq),
      ticket
    };
  });
}

/* ==========================================================================
   COBRAR UNA CUENTA ABIERTA.

   El espejo local de `settle_order`. Las MISMAS cuatro comprobaciones que hace
   el servidor, corriendo antes de escribir nada — y no por desconfianza del
   servidor sino por DONDE APARECE EL ERROR. Una cuenta que el servidor va a
   rechazar se encolaria igual, se reintentaria para siempre y terminaria en el
   buzon; aca el "no" sale en el mostrador, con el cliente todavia enfrente.

   Lo unico que se escribe son filas de `order_payments`. La orden no se toca:
   ni su total, ni su estado, ni su ticket. Que quede saldada no es una columna
   que alguien prenda, es la consecuencia de que sus pagos ya sumen el total
   —la misma definicion que `esta_saldada()` del lado del servidor.
   ========================================================================== */

async function cobrarCuenta(
  db: BaseEscribible,
  rondas: readonly { id: string; pagos: PagoNuevo[] }[]
): Promise<ResultadoEscritura> {
  return db.writeTransaction(async (tx) => {
    /* TODAS LAS RONDAS EN LA MISMA TRANSACCION. Media cuenta cobrada es una
       mesa que ya se fue con plata sin registrar y una fila que nadie sabe
       cobrar; en la replica esto es todo o nada. Arriba son N llamadas a
       `settle_order`, cada una idempotente por los ids de sus pagos. */
    for (const ronda of rondas) {
      const filas = await tx.getAll<{ total: number; status: string; shift_id: string | null }>(
        'SELECT total, status, shift_id FROM orders WHERE id = ?',
        [ronda.id]
      );
      const orden = filas[0];
      if (orden === undefined) {
        return { ok: false as const, motivo: 'Esa cuenta ya no está.' };
      }
      if (orden.status === 'cancelled') {
        return { ok: false as const, motivo: 'Esa orden está anulada: no se cobra.' };
      }

      /* EL TURNO CERRADO. Es la regla de `add_cash_movement` y la de
         `settle_order`: el arqueo que el dueño ya leyo no cambia de numero
         (README 5.6). La consecuencia es una regla de mostrador sana — las
         cuentas se cierran ANTES que la caja. */
      if (orden.shift_id !== null) {
        const turno = await tx.getAll<{ closed_at: string | null }>(
          'SELECT closed_at FROM cash_shifts WHERE id = ?',
          [orden.shift_id]
        );
        if (turno[0]?.closed_at != null) {
          return {
            ok: false as const,
            motivo: 'Esa cuenta es de un turno ya cerrado. Su arqueo no se retoca.'
          };
        }
      }

      const yaPago = await tx.getAll<{ suma: number | null }>(
        'SELECT sum(amount) AS suma FROM order_payments WHERE order_id = ?',
        [ronda.id]
      );
      const puesto = yaPago[0]?.suma ?? 0;

      /* IDEMPOTENCIA (README 5.17). Un reintento —la pantalla se recargo, se
         toco dos veces— no puede cobrar dos veces. Si la ronda ya esta saldada
         se pasa a la siguiente sin escribir: es el mismo trato que le da el
         servidor a `alreadyExisted`. */
      if (puesto >= orden.total) continue;

      const nuevos = ronda.pagos.reduce((suma, p) => suma + p.amount, 0);

      /* EXACTO, y no ">=". El vuelto no es un pago: lo que entra a
         `order_payments` es lo APLICADO, no lo que el cliente puso en el
         mostrador (README 5.15). Quien reparte entregado y aplicado es
         `repartirElCobro`, y entre las rondas `repartirEntreLasOrdenes`. */
      if (puesto + nuevos !== orden.total) {
        return {
          ok: false as const,
          motivo: `Una ronda quedaría en ₡${puesto + nuevos} y su total es ₡${orden.total}.`
        };
      }

      for (const pago of ronda.pagos) {
        await tx.execute(
          'INSERT INTO order_payments (id, order_id, method, amount, reference_number) VALUES (?, ?, ?, ?, ?)',
          [pago.id, ronda.id, pago.method, pago.amount, pago.referenceNumber ?? null]
        );
      }
    }

    return { ok: true as const, id: rondas[0]?.id ?? '' };
  });
}


/** `qty x (precio + variantes)`, con el mismo piso en cero que `@agk/core`. */
function precioDeLinea(i: NuevaOrden['items'][number]): number {
  const conVariantes = i.variantSelection.reduce((suma, v) => suma + v.priceDelta, i.unitPrice);
  return i.qty * Math.max(0, conVariantes);
}

/**
 * Las cuatro tablas, en la misma transaccion.
 *
 * `order_status_history` NO se escribe aca, y es facil de equivocar: la fila
 * inicial la crea `create_order` del lado del SERVIDOR. Una escrita en local se
 * rechazaria al subir —`agrupar` no la deja pasar— y ademas llegaria duplicada
 * al bajar.
 */
async function escribirLaOrden(tx: Transaccion, orden: CreateOrderPayload): Promise<void> {
  await tx.execute(
    `INSERT INTO orders (
       id, device_id, seq, order_source, order_type, status, customer_name,
       subtotal, discount_total, tax_total, total,
       business_day, employee_id, shift_id, created_at, clock_offset_ms, ticket_document,
       tab_id, notes
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      orden.id,
      orden.deviceId,
      orden.seq,
      orden.orderSource,
      orden.orderType,
      orden.status,
      orden.customerName ?? null,
      orden.subtotal,
      orden.discountTotal,
      orden.taxTotal,
      orden.total,
      orden.businessDay,
      orden.employeeId,
      orden.shiftId ?? null,
      orden.createdAt,
      orden.clockOffsetMs ?? null,
      // En la replica el jsonb viaja como TEXTO. Sin este stringify la columna
      // guarda "[object Object]" y la orden sube con un ticket que no es un
      // ticket.
      JSON.stringify(orden.ticketDocument),
      // NULO EN LA PRIMERA RONDA, que es la cuenta. Ver `tabId` en el schema.
      orden.tabId ?? null,
      // La nota de TODA la orden. Las de linea van abajo, en order_items.
      orden.notes ?? null
    ]
  );

  for (const i of orden.items) {
    await tx.execute(
      `INSERT INTO order_items (id, order_id, product_id, qty, unit_price, variant_selection, notes, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        i.id,
        orden.id,
        i.productId,
        i.qty,
        i.unitPrice,
        JSON.stringify(i.variantSelection),
        i.notes ?? null,
        i.lineTotal
      ]
    );
  }

  for (const p of orden.payments) {
    await tx.execute(
      'INSERT INTO order_payments (id, order_id, method, amount, reference_number) VALUES (?, ?, ?, ?, ?)',
      [p.id, orden.id, p.method, p.amount, p.referenceNumber ?? null]
    );
  }

  for (const d of orden.discounts) {
    await tx.execute(
      `INSERT INTO order_discounts (id, order_id, order_item_id, kind, value, reason, amount, applied_by, promotion_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        d.id,
        orden.id,
        d.orderItemId ?? null,
        d.kind,
        d.value,
        d.reason,
        d.amount,
        d.appliedBy,
        d.promotionId ?? null
      ]
    );
  }
}

/* ==========================================================================
   AVANZAR Y ANULAR: TRES FILAS QUE SON UNA SOLA OPERACION.

   README 5.12 y 5.20. Se escribe en la replica y `agrupar` las rearma en una
   llamada a `change_order_status`:

     el rastro       INSERT en order_status_history   (su id ES la idempotencia)
     el parche       UPDATE de orders                 (el estado, y el motivo)
     la devolucion   INSERT en cash_movements payout  (solo si se pago efectivo)

   Las tres en la MISMA transaccion, por lo mismo que la orden entera: una
   anulacion a medias es una orden anulada con la plata todavia cobrada, o al
   reves.
   ========================================================================== */

async function cambiarEstado(
  db: BaseEscribible,
  que: {
    id: string;
    estado: 'pending' | 'preparing' | 'ready' | 'delivered' | 'cancelled';
    porQuien: string;
    motivo?: string | undefined;
  },
  contexto: ContextoDeOrden,
  ahora: string
): Promise<ResultadoEscritura> {
  return db.writeTransaction(async (tx) => {
    const filas = await tx.getAll<{ status: string; total: number }>(
      'SELECT status, total FROM orders WHERE id = ?',
      [que.id]
    );
    const orden = filas[0];
    if (orden === undefined) return { ok: false as const, motivo: 'Esa orden ya no está.' };

    /*
     * EL AUTOR TIENE QUE SER ALGUIEN QUE TRABAJA HOY.
     *
     * Se comprueba aca, contra la replica, y no solo del lado del servidor: un
     * autor invalido no rompe nada visible —la orden avanza igual— pero el
     * rechazo del RPC tumba TODA la transaccion de sync, incluido el cambio de
     * estado, y aparece en el buzon horas despues. Un empleado dado de baja se
     * elige por accidente exactamente una vez: el dia que alguien renuncia.
     */
    const autor = await tx.getAll<{ id: string }>(
      'SELECT id FROM employees WHERE id = ? AND is_active = 1 AND deleted_at IS NULL',
      [que.porQuien]
    );
    if (autor.length === 0) {
      return { ok: false as const, motivo: 'Esa persona ya no está trabajando acá.' };
    }

    /*
     * LA MISMA PUERTA QUE EL SERVIDOR. `canTransition` es la tabla del README
     * 5.20 y su espejo vive en el RPC. Comprobarlo aca no es redundante: sin
     * esto, tocar "Anular" dos veces encola dos anulaciones, la segunda la
     * rechaza el servidor, y el rechazo aparece en el buzon a las once de la
     * noche en vez de en la pantalla, ahora.
     */
    if (!canTransition(orden.status, que.estado, contexto.employeeRole)) {
      return {
        ok: false as const,
        motivo:
          orden.status === que.estado
            ? 'Esa orden ya está así.'
            : `Una orden ${enPalabras(orden.status)} no puede pasar a ${enPalabras(que.estado)}.`
      };
    }

    if (que.estado !== 'cancelled') {
      await tx.execute('UPDATE orders SET status = ? WHERE id = ?', [que.estado, que.id]);
      await rastrear(tx, que.id, que.estado, que.porQuien, ahora);
      return { ok: true as const, id: que.id };
    }

    /*
     * EL MOTIVO ES OPCIONAL, y hasta F6 no lo era.
     *
     * Era obligatorio y de una lista de seis frases. El argumento era el
     * reporte de fin de mes; lo que ese argumento no miraba es que quien anula
     * tiene a alguien enfrente esperando, y que ninguna de las seis dice lo que
     * de verdad paso — se elige la mas parecida, y el reporte termina contando
     * frases que nadie eligio por su significado.
     *
     * Lo que hace auditable una anulacion no es esto: es `order_status_history`
     * —quien y cuando— y `cancelled_by`, que dice desde que sesion se autorizo
     * la devolucion. Eso es lo que la separa de un borrado (README 5.12).
     *
     * Vacio se guarda como NULL y no como cadena vacia: son la misma cosa y
     * tener las dos obliga a preguntar por las dos en cada consulta.
     */
    const escrito = (que.motivo ?? '').trim();
    const motivo = escrito === '' ? null : escrito;

    /*
     * EL EFECTIVO QUE SALE DEL CAJON. Solo el efectivo: un SINPE devuelto no
     * sale de la caja, y anotarlo descuadraria el arqueo por el monto de la
     * devolucion (README 5.12).
     */
    const enEfectivo = await tx.getAll<{ suma: number | null }>(
      "SELECT sum(amount) AS suma FROM order_payments WHERE order_id = ? AND method = 'cash'",
      [que.id]
    );
    const efectivo = enEfectivo[0]?.suma ?? 0;

    if (efectivo > 0) {
      const turno = await turnoAbierto(tx);
      if (turno === null) {
        // Se dice ACA, con la persona mirando, en vez de dejar que lo rechace
        // el servidor: "el dinero que sale de la caja siempre deja rastro" no
        // admite un caso sin rastro, y sin turno no hay donde anotarlo.
        return {
          ok: false as const,
          motivo: 'Hay efectivo que devolver y la caja está cerrada. Abrila primero.'
        };
      }
      await tx.execute(
        'INSERT INTO cash_movements (id, shift_id, kind, amount, reason, order_id, created_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          uuidV7(),
          turno,
          'payout',
          -efectivo,
          /* El movimiento de caja SIEMPRE lleva texto: es plata saliendo del
             cajón y su `reason` es lo que se lee en el arqueo. Sin motivo
             escrito dice qué fue, aunque no diga por qué. */
          motivo === null
            ? 'Devolución por anular la orden'
            : `Devolución por anular la orden: ${motivo}`,
          que.id,
          ahora
        ]
      );
    }

    /*
     * `cancelled_by` ES LA SESION, aunque el rastro diga otro nombre.
     *
     * Son dos preguntas distintas y hasta hoy tenian una sola columna: quien
     * lo hizo, y desde donde se autorizo. Anular mueve plata —sale un payout
     * del cajon—, asi que la segunda es la que hace falta cuando alguien
     * pregunta por la devolucion, y esa no la elige la pantalla.
     */
    await tx.execute(
      'UPDATE orders SET status = ?, cancelled_by = ?, cancel_reason = ? WHERE id = ?',
      ['cancelled', contexto.employeeId, motivo, que.id]
    );
    await rastrear(tx, que.id, 'cancelled', que.porQuien, ahora);
    return { ok: true as const, id: que.id };
  });
}

/**
 * La fila del rastro. Su id ES la clave de idempotencia del cambio (README
 * 5.17): en un UPDATE no nace ningun id nuevo.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * `changed_by` LO ELIGE LA PANTALLA, y es la excepcion a la regla.
 *
 * `applied_by` en un descuento y `cancelled_by` en una anulacion salen del
 * contexto justamente porque un rastro que la pantalla elige se puede escribir
 * a nombre de otro. Aca se invierte, y no por comodidad: en el mostrador hay
 * UNA sesion abierta y VARIAS manos —la caja queda logueada todo el dia y la
 * orden la prepara quien este libre—, asi que un autor sacado de la sesion
 * diria siempre el mismo nombre. Un historial que no distingue a nadie no
 * prueba nada, y ocupa lugar fingiendo que si.
 *
 * Lo que se pierde: este campo pasa a ser una DECLARACION, no una prueba.
 * ────────────────────────────────────────────────────────────────────────────
 */
async function rastrear(
  tx: Transaccion,
  ordenId: string,
  estado: string,
  porQuien: string,
  ahora: string
): Promise<void> {
  await tx.execute(
    'INSERT INTO order_status_history (id, order_id, status, changed_by, changed_at) ' +
      'VALUES (?, ?, ?, ?, ?)',
    [uuidV7(), ordenId, estado, porQuien, ahora]
  );
}

/** Los estados, como se dicen en el mostrador. */
const ESTADOS: Record<string, string> = {
  pending: 'pendiente',
  preparing: 'en preparación',
  ready: 'lista',
  cancelled: 'anulada'
};

const enPalabras = (estado: string): string => ESTADOS[estado] ?? estado;

/* ==========================================================================
   LA CAJA.

   Tres escrituras locales que el motor de sync convierte en tres RPC —
   `open_shift`, `add_cash_movement`, `close_shift`— porque `cash_shifts` y
   `cash_movements` son tablas de dinero y no tienen policy de INSERT
   (README 5.11). Aca no se llama a ninguna: se escribe la replica y `agrupar`
   se encarga.
   ========================================================================== */

/**
 * ABRIR. Y el chequeo de "ya hay una abierta" es local a proposito.
 *
 * Del lado del servidor lo garantiza el indice unico parcial
 * `cash_shifts_un_solo_turno_abierto`, pero ese rechazo llega como un elemento
 * del buzon horas despues. Aca se dice ahora, y sobre todo: la segunda apertura
 * NO se escribe, asi que no queda una fila de mas en la replica que la pantalla
 * tenga que resolver.
 *
 * LO QUE NO SE HACE: adoptar las huerfanas. La adopcion es del servidor
 * (README 5.6), y un `UPDATE orders SET shift_id` local ni siquiera podria
 * subir — `agrupar` rechaza cualquier PATCH sobre `orders` que no sea el
 * estado, porque una venta cobrada no se reescribe. La pantalla las cuenta con
 * la misma regla que usa el servidor: sin turno y del mismo dia.
 */
async function abrirTurno(
  db: BaseEscribible,
  que: { id: string; monto: number; desglose: Denominacion[]; quien?: string | undefined },
  contexto: ContextoDeOrden,
  ahora: string
): Promise<ResultadoEscritura> {
  const apertura = openShiftPayloadSchema.safeParse({
    id: que.id,
    openedAt: ahora,
    openingAmount: que.monto,
    openingBreakdown: que.desglose,
    ...(que.quien === undefined ? {} : { openedBy: que.quien })
  });
  if (!apertura.success) {
    return { ok: false, motivo: apertura.error.issues.map((i) => i.message).join('; ') };
  }

  return db.writeTransaction(async (tx) => {
    if ((await turnoAbierto(tx)) !== null) {
      return { ok: false as const, motivo: 'Ya hay una caja abierta.' };
    }
    await tx.execute(
      'INSERT INTO cash_shifts (id, opened_at, opened_by, opening_amount, opening_breakdown) ' +
        'VALUES (?, ?, ?, ?, ?)',
      [
        apertura.data.id,
        apertura.data.openedAt,
        // QUIEN LO ELIGIO EN LA PANTALLA, y si no eligio nadie, la sesion.
        // `open_shift` valida del otro lado que sea un empleado que existe,
        // este activo y no este borrado; sin el campo cae a `auth_employee_id()`,
        // que es lo que se escribia antes. Ver la nota de `openShiftPayloadSchema`.
        apertura.data.openedBy ?? contexto.employeeId,
        apertura.data.openingAmount,
        JSON.stringify(apertura.data.openingBreakdown)
      ]
    );
    return { ok: true as const, id: apertura.data.id };
  });
}

/**
 * MOVER PLATA. El signo lo pone el tipo, una sola vez y aca.
 *
 * La pantalla ofrece "entra" y "sale" con un monto positivo; el CHECK de la
 * base y el `refine` del payload exigen que 'add' sea positivo y 'drop'
 * negativo. Traducir en la pantalla seria repetir esa regla en cada lugar donde
 * se pueda anotar un movimiento.
 */
async function movimientoDeCaja(
  db: BaseEscribible,
  que: { id: string; tipo: 'add' | 'drop'; monto: number; motivo: string },
  ahora: string
): Promise<ResultadoEscritura> {
  return db.writeTransaction(async (tx) => {
    const turno = await turnoAbierto(tx);
    if (turno === null) {
      return { ok: false as const, motivo: 'No hay caja abierta donde anotarlo.' };
    }

    const movimiento = cashMovementPayloadSchema.safeParse({
      id: que.id,
      shiftId: turno,
      kind: que.tipo,
      amount: que.tipo === 'add' ? que.monto : -que.monto,
      reason: que.motivo,
      createdAt: ahora
    });
    if (!movimiento.success) {
      return {
        ok: false as const,
        motivo: movimiento.error.issues.map((i) => i.message).join('; ')
      };
    }

    await tx.execute(
      'INSERT INTO cash_movements (id, shift_id, kind, amount, reason, created_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?)',
      [
        movimiento.data.id,
        movimiento.data.shiftId,
        movimiento.data.kind,
        movimiento.data.amount,
        movimiento.data.reason,
        movimiento.data.createdAt
      ]
    );
    return { ok: true as const, id: movimiento.data.id };
  });
}

/**
 * CERRAR.
 *
 * Las siete columnas del cierre se escriben JUNTAS aunque solo cuatro suban:
 * `expected_amount`, `cash_sales` y `movements_total` son los numeros LOCALES,
 * puestos para que la pantalla pueda mostrar el arqueo mientras el cierre
 * espera su turno en la cola. `agrupar` los descarta a proposito y el servidor
 * escribe los suyos, calculados con las ordenes que EXISTEN alla; cuando eso
 * baje, estas tres se reemplazan.
 *
 * Que puedan diferir no es un defecto tapado: es la razon de ser de
 * `cierreDiferido.ts`, que no deja subir el cierre hasta que todas las ventas
 * del turno esten arriba. Cuando sube, los dos numeros son el mismo.
 */
async function cerrarTurno(
  db: BaseEscribible,
  que: { id: string; monto: number; desglose: Denominacion[]; quien?: string | undefined },
  contexto: ContextoDeOrden,
  ahora: string
): Promise<ResultadoEscritura> {
  const cierre = closeShiftPayloadSchema.safeParse({
    id: que.id,
    closedAt: ahora,
    countedAmount: que.monto,
    closingBreakdown: que.desglose,
    ...(que.quien === undefined ? {} : { closedBy: que.quien })
  });
  if (!cierre.success) {
    return { ok: false, motivo: cierre.error.issues.map((i) => i.message).join('; ') };
  }

  return db.writeTransaction(async (tx) => {
    const filas = await tx.getAll<{ opening_amount: number; closed_at: string | null }>(
      'SELECT opening_amount, closed_at FROM cash_shifts WHERE id = ?',
      [que.id]
    );
    const turno = filas[0];
    if (turno === undefined) return { ok: false as const, motivo: 'Esa caja no existe.' };
    if (turno.closed_at !== null) {
      // Lista corta n.o 15: un turno cerrado no cambia de numero nunca mas.
      return { ok: false as const, motivo: 'Esa caja ya estaba cerrada.' };
    }

    const ventas = await efectivoDelTurno(tx, que.id, contexto.businessDay);
    const movimientos = await movimientosDelTurno(tx, que.id);
    const esperado = loQueDeberiaHaber(turno.opening_amount, ventas, movimientos);

    await tx.execute(
      'UPDATE cash_shifts SET closed_at = ?, closed_by = ?, counted_amount = ?, ' +
        'closing_breakdown = ?, expected_amount = ?, cash_sales = ?, movements_total = ?, ' +
        'difference = ? WHERE id = ?',
      [
        cierre.data.closedAt,
        // Lo mismo que en la apertura: quien lo eligio en la pantalla, y si no
        // eligio nadie, la sesion.
        cierre.data.closedBy ?? contexto.employeeId,
        cierre.data.countedAmount,
        JSON.stringify(cierre.data.closingBreakdown),
        esperado,
        ventas,
        movimientos,
        cierre.data.countedAmount - esperado,
        que.id
      ]
    );
    return { ok: true as const, id: que.id };
  });
}

/**
 * LAS VENTAS EN EFECTIVO DEL TURNO, con el mismo `OR` que la consulta de la
 * pantalla y por la misma razon: `open_shift` adopta las huerfanas del dia del
 * lado del SERVIDOR, y esa asignacion puede no haber bajado todavia. Sin el
 * `OR`, cerrar la caja sin internet dejaria afuera toda venta cobrada antes de
 * abrirla.
 *
 * Las anuladas cuentan: su plata entro al cajon y lo que la saca es el
 * movimiento `payout` de la anulacion (README 5.12).
 */
async function efectivoDelTurno(
  tx: Transaccion,
  turnoId: string,
  businessDay: string
): Promise<number> {
  const filas = await tx.getAll<{ total: number | null }>(
    "SELECT sum(p.amount) AS total FROM order_payments p JOIN orders o ON o.id = p.order_id " +
      "WHERE p.method = 'cash' AND (o.shift_id = ? OR (o.shift_id IS NULL AND o.business_day = ?))",
    [turnoId, businessDay]
  );
  return filas[0]?.total ?? 0;
}

/** `sum(amount)` con signo: no hay ningun `case` por tipo (README 7). */
async function movimientosDelTurno(tx: Transaccion, turnoId: string): Promise<number> {
  const filas = await tx.getAll<{ total: number | null }>(
    'SELECT sum(amount) AS total FROM cash_movements WHERE shift_id = ?',
    [turnoId]
  );
  return filas[0]?.total ?? 0;
}

/* ==========================================================================
   LAS PROMOCIONES.

   Van por CRUD normal, como el catalogo: `promotions` tiene policies de insert
   y de update, asi que estas escrituras terminan en un POST o un PATCH de
   PostgREST sin pasar por ningun RPC (`agrupar` las manda tal cual).
   ========================================================================== */

async function guardarPromocion(
  db: BaseEscribible,
  promocion: Promocion
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await guardar(tx, 'promotions', promocion.id, columnasDePromocion(promocion));
  });
  return { ok: true, id: promocion.id };
}

/**
 * PRENDER Y APAGAR ES SU PROPIA OPERACION, de una sola columna.
 *
 * Es lo mismo que "se acabo" en el catalogo y por la misma razon: es lo que mas
 * se toca —una promo se apaga y se prende varias veces— y guardarla entera
 * subiria tambien la regla y la vigencia. Si otra PC acaba de corregir el
 * porcentaje, apagarla desde aca lo pisaria con el que esta tenia en memoria.
 */
async function prenderPromocion(
  db: BaseEscribible,
  id: string,
  activa: boolean
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await tx.execute('UPDATE promotions SET active = ? WHERE id = ?', [activa ? 1 : 0, id]);
  });
  return { ok: true, id };
}

/* ==========================================================================
   LOS RECORDATORIOS.

   CRUD normal, como el catalogo: `reminders` tiene policies de insert y de
   update, asi que estas escrituras terminan en un POST o un PATCH de PostgREST
   sin pasar por ningun RPC. `agrupar` las manda tal cual.
   ========================================================================== */

/**
 * ANOTAR O CORREGIR UN RECORDATORIO.
 *
 * `notified` viaja en el guardado y no aparte porque CREAR uno tiene que poder
 * ponerlo en cero, y corregir la fecha de uno que ya aviso tres veces tiene que
 * poder bajarlo: mover el pago del 22 al 30 vuelve a abrir la cuenta atras, y
 * dejar el contador arriba se comeria los tres avisos nuevos en silencio. Quien
 * llama decide; la pantalla lo reinicia cuando la fecha cambia.
 *
 * `deleted_at` y `done_at` NO se escriben aca: cada uno tiene su operacion, su
 * boton y su significado.
 */
async function guardarRecordatorio(
  db: BaseEscribible,
  r: { id: string; texto: string; cuando: string; avisado: number },
  contexto: ContextoDeOrden,
  ahora: string
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await guardar(tx, 'reminders', r.id, {
      title: r.texto,
      due_at: r.cuando,
      notified: r.avisado,
      created_at: ahora,
      // Quien lo anoto. No es una firma que decida nada —un recordatorio no
      // mueve plata— pero la columna es NOT NULL y una nota sin autor es una
      // nota que nadie puede explicar.
      created_by: contexto.employeeId
    });
  });
  return { ok: true, id: r.id };
}

/**
 * SUBIR EL CONTADOR DE AVISOS YA MOSTRADOS.
 *
 * Su propia operacion, de una sola columna, por lo mismo que `promocionActiva`:
 * es lo que mas se toca —cuatro veces por recordatorio, sin que nadie haga
 * nada— y guardar la fila entera subiria tambien el texto y la fecha. Si otra
 * PC acaba de corregir la fecha, avisar desde aca la pisaria con la que esta
 * tenia en memoria.
 *
 * NUNCA BAJA: `max(notified, ?)` en el UPDATE y no una asignacion. Dos PC que
 * avisan a destiempo pueden llegar en cualquier orden, y el que llegue segundo
 * con un numero menor volveria a habilitar un aviso que ya se dio.
 */
async function avisarRecordatorio(
  db: BaseEscribible,
  id: string,
  avisado: number
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await tx.execute(
      'UPDATE reminders SET notified = max(coalesce(notified, 0), ?) WHERE id = ?',
      [avisado, id]
    );
  });
  return { ok: true, id };
}

/** Darlo por hecho, o deshacerlo: tocar el boton por error no cuesta nada. */
async function recordatorioHecho(
  db: BaseEscribible,
  id: string,
  hecho: boolean,
  ahora: string
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await tx.execute('UPDATE reminders SET done_at = ? WHERE id = ?', [hecho ? ahora : null, id]);
  });
  return { ok: true, id };
}

/**
 * SACARLO DE LA LISTA. Borrado suave, como todo (README 5.11).
 *
 * NO hay papelera para esto y no es un olvido: un recordatorio no es un
 * producto. Lo que se pierde al borrar uno por error es una nota que se vuelve
 * a escribir en diez segundos, y una pantalla mas para deshacerlo seria mas
 * pantalla que la seccion entera. La fila igual sobrevive — ninguna tabla de
 * `public` tiene policy de borrado.
 */
async function eliminarRecordatorio(
  db: BaseEscribible,
  id: string,
  ahora: string
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await tx.execute('UPDATE reminders SET deleted_at = ? WHERE id = ?', [ahora, id]);
  });
  return { ok: true, id };
}

/* ==========================================================================
   LOS EMPLEADOS (README 5.8).

   Van por CRUD normal —`employees` tiene policies de insert y de update— pero
   las dos exigen `es_dueno()`. La comprobacion de rol se repite acá para que el
   empleado no llene un formulario que va a terminar en el buzon horas despues.
   ========================================================================== */

/** Solo el dueño da de alta, edita, desactiva y cambia PIN (README 5.8). */
function puedeGestionar(contexto: ContextoDeOrden): boolean {
  return can(contexto.employeeRole, 'manage-employees');
}

const NO_PUEDE = { ok: false as const, motivo: 'Solo el dueño puede gestionar empleados.' };

/**
 * EL PIN SE COMPRUEBA CONTRA TODOS LOS HASHES, Y ESO SOLO SE PUEDE HACER ACA.
 *
 * La base NO puede imponer que sean unicos: con sal por empleado, el mismo PIN
 * produce hashes distintos, asi que un indice unico sobre `pin_hash` no detecta
 * nada. El README 5.8 se lo encarga a Ajustes, y esto es Ajustes cumpliendo.
 *
 * Y tiene que ser el proceso principal porque hay que LEER los hashes: el
 * renderer no los ve nunca (ver la consulta de empleados en `consultas.ts`).
 *
 * Se comprueban los de TODOS, activos e inactivos: un PIN repetido con alguien
 * dado de baja vuelve a ser ambiguo el dia que lo reactiven, y el rastro de esos
 * meses queda apuntando a dos personas.
 */
async function pinLibre(tx: Transaccion, pin: string, exceptoId?: string): Promise<boolean> {
  const filas = await tx.getAll<{ id: string; pin_hash: string }>(
    'SELECT id, pin_hash FROM employees'
  );
  const ajenos = filas.filter((f) => f.id !== exceptoId).map((f) => f.pin_hash);
  return !(await pinYaEstaEnUso(pin, ajenos));
}

async function crearEmpleado(
  db: BaseEscribible,
  que: { id: string; comoSeLlama: string; rol: string; pin: string },
  contexto: ContextoDeOrden
): Promise<ResultadoEscritura> {
  if (!puedeGestionar(contexto)) return NO_PUEDE;

  return db.writeTransaction(async (tx) => {
    const yaEsta = await tx.getAll<{ id: string }>('SELECT id FROM employees WHERE id = ?', [
      que.id
    ]);
    if (yaEsta.length > 0) return { ok: false as const, motivo: 'Ese empleado ya existe.' };

    if (!(await pinLibre(tx, que.pin))) {
      return {
        ok: false as const,
        // Se dice QUE pasa y no QUIEN lo tiene: la pantalla de login existe
        // justamente para no publicar quien trabaja en el local.
        motivo: 'Ese PIN ya lo usa alguien. Elegí otro.'
      };
    }

    await tx.execute(
      'INSERT INTO employees (id, name, role, pin_hash, is_active) VALUES (?, ?, ?, ?, ?)',
      [que.id, que.comoSeLlama.trim(), que.rol, await hashDePin(que.pin), 1]
    );
    return { ok: true as const, id: que.id };
  });
}

/**
 * EDITAR NO TOCA EL PIN. Es otra operacion, con su propio boton y su propia
 * confirmacion: guardar un cambio de nombre no puede reescribir la credencial
 * de nadie sin querer.
 */
async function guardarEmpleado(
  db: BaseEscribible,
  que: { id: string; comoSeLlama: string; rol: string },
  contexto: ContextoDeOrden
): Promise<ResultadoEscritura> {
  if (!puedeGestionar(contexto)) return NO_PUEDE;

  return db.writeTransaction(async (tx) => {
    const sinDueno = await quedariaSinDueno(tx, que.id, que.rol === 'owner');
    if (sinDueno !== null) return { ok: false as const, motivo: sinDueno };

    await guardar(tx, 'employees', que.id, {
      name: que.comoSeLlama.trim(),
      role: que.rol
    });
    return { ok: true as const, id: que.id };
  });
}

async function cambiarPin(
  db: BaseEscribible,
  id: string,
  pin: string,
  contexto: ContextoDeOrden
): Promise<ResultadoEscritura> {
  if (!puedeGestionar(contexto)) return NO_PUEDE;

  return db.writeTransaction(async (tx) => {
    const existe = await tx.getAll<{ id: string }>('SELECT id FROM employees WHERE id = ?', [id]);
    if (existe.length === 0) return { ok: false as const, motivo: 'Ese empleado no existe.' };

    // Su propio PIN anterior no cuenta como ocupado: cambiarlo por el mismo no
    // es un choque con nadie.
    if (!(await pinLibre(tx, pin, id))) {
      return { ok: false as const, motivo: 'Ese PIN ya lo usa alguien. Elegí otro.' };
    }

    await tx.execute('UPDATE employees SET pin_hash = ? WHERE id = ?', [await hashDePin(pin), id]);
    return { ok: true as const, id };
  });
}

/**
 * DESACTIVAR, NUNCA BORRAR (README 7): borrar un empleado deja meses de
 * historial sin autor, y `applied_by` es todo el control que tiene el negocio.
 */
async function prenderEmpleado(
  db: BaseEscribible,
  id: string,
  activo: boolean,
  contexto: ContextoDeOrden
): Promise<ResultadoEscritura> {
  if (!puedeGestionar(contexto)) return NO_PUEDE;

  return db.writeTransaction(async (tx) => {
    if (!activo) {
      /*
       * NADIE SE DESACTIVA A SI MISMO. No es una regla de la base: es que
       * hacerlo deja a esa persona adentro de una sesion que ya no vale, y la
       * unica forma de volver seria que otro dueño la reactive — que en un
       * negocio de dos personas puede no estar.
       */
      if (id === contexto.employeeId) {
        return { ok: false as const, motivo: 'No te podés desactivar a vos mismo.' };
      }
      const sinDueno = await quedariaSinDueno(tx, id, false);
      if (sinDueno !== null) return { ok: false as const, motivo: sinDueno };
    }

    await tx.execute('UPDATE employees SET is_active = ? WHERE id = ?', [activo ? 1 : 0, id]);
    return { ok: true as const, id };
  });
}

/**
 * QUE NO QUEDE EL NEGOCIO SIN NINGUN DUEÑO ACTIVO.
 *
 * Es la unica puerta que se puede cerrar por dentro: sin un dueño activo, nadie
 * puede dar de alta, cambiar un PIN ni reactivar a nadie — y arreglarlo pide
 * entrar a la base de datos. El servidor no lo impide (las policies miran el
 * JWT de quien escribe, no el estado que queda), asi que lo impide esto.
 *
 * Devuelve el motivo, o `null` si no hay problema.
 */
async function quedariaSinDueno(
  tx: Transaccion,
  id: string,
  seguiriaSiendoDueno: boolean
): Promise<string | null> {
  if (seguiriaSiendoDueno) return null;

  const filas = await tx.getAll<{ id: string }>(
    "SELECT id FROM employees WHERE role = 'owner' AND is_active = 1 AND id != ?",
    [id]
  );
  if (filas.length > 0) return null;

  return 'Tiene que quedar al menos un dueño activo.';
}
