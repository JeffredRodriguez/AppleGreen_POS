# Spike de PowerSync

> ## Veredicto: **usamos PowerSync.**
> Los cinco criterios de §5.3 cumplidos. F2 queda desbloqueada.

Este documento era el que decidia. Queda como el registro de por que, y de lo que costo
montarlo — que es la parte que no aparece en ninguna documentacion.

El spike existe porque §5.3 del README bloquea F2 hasta tenerlo. No es una prueba de
concepto para ver si es lindo: son cinco criterios, y **los cinco o se descarta**.

Todo lo que lleva prefijo `spike_` en la base es desechable y se tira antes de F1.

---

## Estado

| # | Criterio | Estado |
|---|---|---|
| 1 | Catálogo sincronizando con el SDK de Node, sobre archivo SQLite con `synchronous = FULL` | **cumplido** |
| 2 | Red cortada, orden creada offline, llega por el RPC al reconectar | **cumplido** |
| 3 | Token vencido durante el corte → se recupera solo | **cumplido** |
| 4 | Las escrituras de dinero se mapean al RPC, no a CRUD de tabla | **cumplido** |
| 5 | Muerte del proceso a media escritura → la base abre sana y la cola queda intacta | **cumplido** |

> **Los scripts ya no estan en el arbol.** Vivieron en `spike/powersync/` hasta F1 y se
> quitaron con el resto del spike: un arnes desechable que sigue compilando y actualizandose
> es deuda, no evidencia. Siguen en el historial, en el commit `f0121b2`, si algun dia hay que
> reproducir un criterio — y el DDL de sus tablas tambien.
>
> Lo que queda es este documento, que es lo que de verdad importaba: el veredicto y el porque.

Cada criterio tuvo su script, y cada script terminaba en CUMPLIDO o NO CUMPLIDO
con codigo de salida. No hay veredicto de ojo.

### Criterio 1 — el catalogo baja, y las ordenes tambien

```
pragmas             ESCRITURA + 5 lecturas -> synchronous = 2 (FULL), journal_mode = wal
primera sync        33 ms
catalogo            4 categorias, 5 productos
ordenes del server  K1-1 total 4100 · K1-2 total 1200
```

Las dos ordenes se habian creado antes por el RPC, del lado del servidor. Bajaron solas al
archivo local: Postgres → replicacion logica → PowerSync → SQLite en disco.

### Criterio 2 — la orden sin red sube entera

```
CORTANDO la red
orden K1-100 sin red   -> 3 operaciones en cola, legible offline, 0 en el servidor
RESTAURANDO la red     -> subida K1-100, alreadyExisted=false, cola vacia
en el servidor         -> K1-100 total 2500
```

**Tres operaciones en cola se convierten en UNA llamada al RPC.** PowerSync entrega la cola como
filas sueltas —un PUT por la orden, uno por cada linea, uno por cada pago—. Subirlas asi, una por
una, es exactamente lo que §5.1 prohibe: un corte a la mitad deja una orden sin lineas.

Rearmar el agregado es trabajo nuestro y vive en `connector.mjs`. **Ningun motor de sync lo hace
por vos**, y es la razon por la que §5.3 dice que `uploadData` lo seguimos escribiendo nosotros.

### Criterio 3 — la sesion vuelve sola, sin nadie

El miedo concreto de §5.8: se corta el internet un dia entero, el token vence, vuelve la red, y
la app no sincroniza hasta que alguien se vuelva a loguear. Si el dueno no esta, las ventas del
dia se quedan en la PC.

```
1. login con contrasena (una sola vez)  -> refresh token a la "caja fuerte"
2. corte + reinicio de la app           -> el access token se PIERDE
3. orden K1-200 tomada sin red          -> 3 operaciones en cola
4. vuelve la red, NADIE escribe nada    -> sesion recuperada, subida, cola vacia
5. en el servidor                       -> K1-200 total 1600
```

La recuperacion usa **solo el refresh token persistido**, que en la app real vive en el
`safeStorage` de Electron. Sin contrasena y sin humano.

### Criterio 5 — muerte violenta a media escritura

Ocho rondas, matando el proceso escritor con `SIGKILL` a intervalos al azar:

```
ronda 1  muerto a los  411 ms  integrity=ok  ordenes= 164  cola= 656  partidas=0  huerfanas=0
ronda 2  muerto a los  791 ms  integrity=ok  ordenes= 480  cola=1920  partidas=0  huerfanas=0
ronda 3  muerto a los  702 ms  integrity=ok  ordenes= 754  cola=3016  partidas=0  huerfanas=0
ronda 4  muerto a los 1069 ms  integrity=ok  ordenes=1149  cola=4596  partidas=0  huerfanas=0
ronda 5  muerto a los  480 ms  integrity=ok  ordenes=1337  cola=5348  partidas=0  huerfanas=0
ronda 6  muerto a los  784 ms  integrity=ok  ordenes=1613  cola=6452  partidas=0  huerfanas=0
ronda 7  muerto a los  927 ms  integrity=ok  ordenes=1960  cola=7840  partidas=0  huerfanas=0
ronda 8  muerto a los 1049 ms  integrity=ok  ordenes=2355  cola=9420  partidas=0  huerfanas=0
```

Cero agregados partidos, cero huerfanos, integridad OK en las ocho. Y la cola cuadra exacta:
2355 ordenes x 4 operaciones = 9420. Ni una fila de mas ni de menos.

**El limite honesto de esta prueba:** `SIGKILL` mata el proceso, no la maquina — el cache del
sistema operativo igual se vacia. Con `synchronous = FULL` cada commit ya paso por `fsync` antes
de confirmarse, asi que deberia sobrevivir tambien a un corte fisico, **pero eso solo lo prueba
desenchufar la PC.** Queda como prueba manual de pre-release (`TESTING.md` §10), y no se
considera cubierto hasta hacerlo.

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

## Lo que este spike NO probo

Se dice para que nadie lo de por cubierto:

- **El corte fisico de corriente.** Ver criterio 5. Prueba manual, en la PC real, antes de
  publicar.
- **Un corte largo de verdad.** Se probo desconectando y reconectando, no ocho horas sin red.
  Va en el libreto de resiliencia.
- **Volumen real.** El catalogo del spike tiene 5 productos. Con 300 productos y sus imagenes,
  la primera sincronizacion es otra cosa (§5.13).
- **Electron.** Todo corrio en Node suelto. El SDK es el mismo, pero empaquetar
  `better-sqlite3` dentro de un instalador NSIS es un problema aparte, y va en F6.

## Ruido conocido, que no es un fallo

```
[PowerSync]: Could not apply checkpoint due to local data. Will retry at completed
upload or next checkpoint.
```

Aparece cuando hay escrituras locales sin subir. Es el comportamiento correcto: PowerSync no
pisa datos locales pendientes con lo que baja del servidor. **No es un error**, pero llena el
log, y en F2 hay que bajarle el nivel para que no tape lo que si importa.

Aparte, el SDK tiene un conflicto de peer deps consigo mismo: `@powersync/node@0.21.0` pide
`@powersync/common@^2.1.0` mientras su propio `shared-internals@1.1.1` pide exactamente `2.0.0`.
Se resuelve fijando la version a mano en el `package.json`.

## Plan B, que ya no hace falta

Era portar `electron/sync.ts` de `pos-modern-v2` y construir el realtime aparte con canales de
Supabase Realtime. Costaba F2 entera y bastante mas (§5.3). **Descartado:** el spike paso.
