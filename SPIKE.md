# Spike de PowerSync

Documento vivo. Se cierra con un veredicto: **usamos PowerSync, o vamos al plan B.**

El spike existe porque §5.3 del README bloquea F2 hasta tenerlo. No es una prueba de
concepto para ver si es lindo: son cinco criterios, y **los cinco o se descarta**.

Todo lo que lleva prefijo `spike_` en la base es desechable y se tira antes de F1.

---

## Estado

| # | Criterio | Estado |
|---|---|---|
| 1 | Catálogo sincronizando con el SDK de Node en el proceso principal, sobre archivo SQLite con `synchronous = FULL` | pendiente |
| 2 | Wifi cortado 30 min, orden creada offline, llega por el RPC al reconectar | pendiente |
| 3 | Token vencido durante el corte → se recupera solo | pendiente |
| 4 | Las escrituras de dinero se mapean al RPC, no a CRUD de tabla | **cumplido** |
| 5 | Corte de corriente a media escritura → la base abre sin corromperse y la cola sigue intacta | pendiente |

El n.º 5 es el que decide de verdad.

---

## Lo que ya está probado

### PowerSync replica de verdad

Verificado desde Postgres, no desde el dashboard:

```
slot_name      powersync_6a946a10a77ca1231d240ee1_1_a12a
plugin         pgoutput
slot_type      logical
active         true
active_pid     2550151
wal_retenido   56 bytes
```

`active: true` con un PID real es la diferencia entre "el formulario dijo que sí" y "hay un
proceso leyendo el WAL". Un slot inactivo además acumula WAL y termina llenando el disco del
servidor, así que esta consulta es la que hay que mirar cuando algo va mal.

### El RPC es idempotente (§5.17)

```
crear orden 3333...001                 → alreadyExisted: false
mismo id, 3 veces mas                  → alreadyExisted: true
estado final                           → 1 orden, 2 lineas, 2 pagos
```

Tres envíos, una orden. Y lo que importa tanto como eso: el reintento **no devuelve error**.
Si respondiera con clave duplicada, el cliente reintentaría para siempre y la cola se trabaría.

### El invariante `Σ pagos == total` se cumple, y el rechazo no deja basura

```
pagos 2000 ≠ total 2500                → ERROR 23514
despues del rechazo                    → 0 ordenes, 0 lineas, 0 pagos
```

La segunda línea es la que vale. Un rechazo que deja la cabecera insertada y las líneas afuera
produce una orden fantasma que nadie puede detectar después (§5.1).

### Criterio 4 — el dinero solo entra por el RPC (§5.11)

Con un JWT real de un usuario `authenticated`:

```
A. INSERT directo en spike_order_payments  → 403 · 42501 row-level security
B. INSERT directo en spike_orders          → 403
C. El MISMO cliente, por el RPC            → 200 · alreadyExisted: false
D. Leer catalogo                           → 5 productos
```

Las tablas de dinero no tienen policy de INSERT. El cliente lee y llama al RPC; escribir, no.

---

## Tropiezos, y qué dejan como enseñanza

Se anotan porque le van a pasar igual a quien monte el próximo entorno.

### `Database error querying schema` al iniciar sesión

Aparece al crear un usuario insertando en `auth.users` a mano. La causa real solo se ve en los
logs de auth:

```
error finding user: sql: Scan error on column index 3, name "confirmation_token":
converting NULL to string is unsupported
```

GoTrue lee esas columnas como texto **no nulable**; Supabase las llena con cadena vacía, no con
NULL. Hay que poner `''` en `confirmation_token`, `recovery_token`, `email_change_token_new`,
`email_change_token_current`, `email_change`, `phone_change`, `phone_change_token` y
`reauthentication_token`.

**La enseñanza no es el bug, es cómo se encontró.** La primera hipótesis —un hook de token roto—
era plausible, encajaba con los síntomas, y era falsa. Se perdió un intento arreglando lo que no
estaba mal. El log tenía la respuesta exacta desde el principio.

### El hook de token que heredó el proyecto

El proyecto de `dev` viene del demo y tiene configurado un *custom access token hook* apuntando a
`public.custom_access_token_hook`. Esa función se fue con el `drop schema public`, pero **la
configuración del hook sigue puesta a nivel de proyecto** y GoTrue la llama en cada emisión de
token. Está recreada como pass-through para no bloquear el spike; en F1 se escribe la real, la
que mete `employee_id` y el rol en el JWT.

### El autofill del navegador en el formulario de PowerSync

Al cambiar el usuario de `postgres` a `powersync_role`, el gestor de contraseñas puede volver a
rellenar el campo con la contraseña anterior. El síntoma es
`password authentication failed for user "powersync_role"` con un rol que existe y está bien
configurado. Hay que vaciar el campo a mano y rechazar el autocompletado.

### Los pragmas de durabilidad SI se pueden controlar — pero no como uno cree

§5.2 apuesta a que poner la réplica en el proceso principal nos da control de los pragmas.
**Es cierto, y estuvo cerca de parecer falso.**

El SDK abre un **pool**: una conexión de escritura y cinco de lectura. Los pragmas de SQLite son
**por conexión**. Un `PRAGMA synchronous = FULL` suelto contra la base se va a una conexión de
lectura cualquiera y no cambia nada donde importa:

```
pedido:    PRAGMA synchronous = FULL
obtenido:  synchronous = 1   (NORMAL)
```

Y **no lanza ningún error**. La consulta responde bien, el pragma se aplicó de verdad… en la
conexión equivocada. Si nadie lo verifica, el proyecto entero cree tener `FULL` y corre con
`NORMAL`, que en WAL puede perder las últimas transacciones ante un apagón. Justo lo que
estamos tratando de evitar.

El lugar correcto es el hook `initializeConnection(conn, isWriter)` de `NodeSQLOpenOptions`, que
el SDK llama al abrir cada conexión:

```js
new PowerSyncDatabase({
  schema: AppSchema,
  database: {
    dbFilename: 'local.db',
    async initializeConnection(conn, isWriter) {
      await conn.execute('PRAGMA synchronous = FULL');
      await conn.execute('PRAGMA foreign_keys = ON');
    }
  }
});
```

Resultado verificado, conexión por conexión:

```
ESCRITURA  synchronous = 2   (FULL)
lectura    synchronous = 2      x5
journal_mode = wal
```

**Regla que sale de acá, y va a F1:** ningún pragma se da por puesto. Se lee de vuelta y se
afirma en un test. Un pragma que falla en silencio es peor que uno que no se puede configurar,
porque el segundo al menos se nota.

### El `aud` de Supabase no es el que PowerSync espera

Con el JWKS ya resuelto, aparece el siguiente:

```
PSYNC_S2105 — Unexpected "aud" claim value: "authenticated"
```

Supabase firma sus tokens con `aud: "authenticated"`. Se agrega ese valor en
**Client Auth → JWT Audience**.

---

## Lo que falta

El SDK de Node en el proceso principal, sobre un archivo SQLite con `synchronous = FULL`, y con
eso los criterios 1, 2, 3 y 5.

## Plan B, si alguno de los cinco falla

Portar `electron/sync.ts` de `pos-modern-v2` —código probado en un negocio real con el mismo
problema de wifi— y construir el realtime aparte con canales de Supabase Realtime. Cuesta F2
entera y bastante más (§5.3).
