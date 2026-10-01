# Apple Green — Kiosk App

Aplicación de escritorio (Windows) para la toma de órdenes, caja y reportes de Apple Green.

Sustituye al proyecto **Apple Green Kiosk**, que queda como demo de referencia y **no se
elimina**: sus 31 migraciones de Supabase y su implementación de cola offline son la mejor
documentación que tenemos de decisiones ya probadas. Este proyecto es la versión real.

---

## 1. Alcance de la v1

Seis vistas:

| Vista | Qué hace |
|---|---|
| **Dashboard** | Pulso del día: ventas, órdenes activas, top de productos |
| **Tomar Orden** | Catálogo → carrito → cobro |
| **Órdenes** | Tablero de órdenes en curso, cambios de estado, tiempos, y las cuentas abiertas (§5.24) |
| **Productos** | Catálogo: categorías, productos, precios, fotos, disponibilidad |
| **Caja** | Apertura y cierre de turno, movimientos de efectivo, arqueo |
| **Reportes** | Históricos por rango, por producto, por empleado |

Más un **panel de Ajustes** que no es una vista de negocio pero sí código que alguien tiene que
escribir: impresora (§5.7), exportar diagnóstico (§5.14), reconciliación a pedido (§5.19) y
actualizaciones (§5.9) y **gestión de empleados**. Lo ve el empleado entero, menos la sección
de empleados (§5.8).

Contexto operativo que define casi todo el diseño:

- **Una sola PC.** El dueño toma las órdenes. El kiosko de autoservicio para el cliente es
  un desarrollo futuro y separado — pero la arquitectura tiene que admitirlo sin reescritura.
- **Internet inestable.** El negocio tiene picos malos de wifi. La app funciona completa sin
  red; sincronizar es un detalle de fondo, no un requisito para operar.
- **Realtime sí.** Aunque hoy no haya un segundo escritor, el motor de sync tiene que
  entregar cambios en vivo — es lo que hará posible el kiosko futuro sin tocar esta app.
- **Dos roles:** `owner` y `employee`, con login por PIN. **Hacen lo mismo**, salvo gestionar
  empleados, que es solo del dueño (§5.8).
- **Impresora térmica todavía no existe.** Se construye el puerto ahora para que, cuando
  llegue, sea conectarla y configurarla en Ajustes.

Fuera de alcance en v1: multi-sucursal, app móvil, kiosko de autoservicio, inventario de
insumos.

---

## 2. Stack

| Capa | Elección | Nota |
|---|---|---|
| Runtime | **Electron** + **electron-vite** | `electron-vite` porque ya está probado en monorepo en el demo |
| UI | **React 19** + TypeScript | |
| Estilo | **Glassmorphism**, paleta negra/verde | Kit propio en `packages/ui-glass` |
| Paquetes | **pnpm** workspaces | Node ≥ 20 |
| Base de datos | **Supabase** (Postgres + Auth + Storage + Edge Functions) | **La fuente de verdad.** Proyecto nuevo, no el del demo |
| Réplica local | **SQLite** | Copia en la PC para operar sin internet. La interfaz lee de acá (§5.2) |
| Sync | **PowerSync** | Validado en F0. Ver §5.3 y [`SPIKE.md`](./SPIKE.md) |
| Migraciones | **Prisma** (solo Postgres, dev-time) | Ver §5.4 |
| Validación | **Zod** | Frontera de IPC y de red |
| Empaquetado | **electron-builder** (NSIS) | |
| Updates | **electron-updater** + GitHub Releases privado | |
| Tests | **Vitest** + Playwright | Ver [`TESTING.md`](./TESTING.md) |

### Librerías de apoyo

Pocas y con motivo. Cada una resuelve algo que escribir a mano sale mal.

| Librería | Para qué | Por qué no a mano |
|---|---|---|
| `better-sqlite3` | La base local, en el proceso principal | Síncrona, rápida, con API de respaldo en caliente |
| `date-fns` + `date-fns-tz` | Día de negocio, rangos de reportes | La aritmética de zonas horarias a mano siempre falla en un borde |
| `electron-log` | Log rotativo a archivo | Rotación, niveles y rutas ya resueltos |
| `@tanstack/react-virtual` | Listas de catálogo y órdenes | Sin virtualizar, 300 productos con cristal dan tirones |
| `zod` | Validación en toda frontera | — |
| `@fontsource-variable/*` | Las dos caras, dentro del bundle | **No es una librería:** cero JavaScript, dos `woff2` y un `@font-face`. Está acá porque la app corre sin internet y un `<link>` a Google Fonts cae a Segoe UI en silencio |
| `electron-updater` | Actualizaciones | — |

**Deliberadamente ausentes:** ninguna librería de decimales (el dinero es entero, §5.15),
ninguna máquina de estados (cuatro estados, §5.20), ningún motor de reglas (§5.16), y
`@tanstack/react-query` solo para las edge functions — los datos locales son reactivos por IPC
(§5.2).

Se activa además el `crashReporter` de Electron, que escribe volcados locales incluidos en el
zip de diagnóstico (§5.14). No cuesta nada y es la única pista cuando la app se cierra sola.

**Sin proyecto nuevo de Supabase no arrancamos.** Borrar las tablas del demo destruye el
único entorno funcional que sirve de referencia. Un proyecto nuevo en tier free cuesta $0.

---

## 3. Arquitectura: Feature-Sliced

La app se corta en **rebanadas verticales por dominio**, no en capas horizontales por tipo
de archivo. Cada vista es una carpeta que contiene todo lo suyo: componentes, hooks,
consultas, validación y escrituras.

### Las tres reglas

1. **Una feature nunca importa de otra feature.** Solo de `@agk/core`, `shared/` o
   `@agk/ui-glass`.
2. **Lo que dos features necesitan sube.** Si es lógica de dominio → `@agk/core`. Si es UI
   → `shared/ui`. Si es cableado que conoce a todas → el shell (`src/app/`).
3. **Se importa por `index.ts`.** Nunca `features/orders/hooks/useOrders`. La barrel file es
   el contrato público de la rebanada; lo que no está ahí, no existe para afuera.

Estas reglas son las que permiten que tres personas trabajen en paralelo con casi cero
conflictos de merge. No son estilo: son la condición del reparto de trabajo del §9.

### Por qué no Atomic Design

Atoms/molecules/organisms funciona en design systems, no en apps de negocio. Con tres
personas produce la discusión diaria de "¿esto es molécula u organismo?" y una carpeta
`molecules/` de sesenta archivos que nadie reutiliza.

Dos capas alcanzan:

- **`@agk/ui-glass`** — primitivos sin ninguna noción de negocio (`GlassButton`,
  `GlassCard`, `GlassInput`). No sabe qué es una orden.
- **`features/*/components`** — componentes que sí saben de negocio (`OrderCard`,
  `CartLine`). Viven dentro de su rebanada.

Si un componente de feature termina usándose en dos o más features, baja a `shared/ui`.
Ese es el único criterio de promoción, y es observable — no opinable.

---

## 4. Estructura de carpetas

```
codeKiosk/
├─ apps/
│  └─ kiosk/
│     ├─ electron.vite.config.ts  # arma los tres procesos
│     ├─ electron/
│     │  ├─ main/index.ts         # ventana, ciclo de vida, CSP
│     │  ├─ preload/index.ts      # puente IPC (contextBridge), sandbox: true
│     │  ├─ auth/
│     │  │  ├─ sessionStore.ts    # refresh token en safeStorage
│     │  │  └─ offlineAuth.ts     # login por PIN sin red (portado del demo)
│     │  ├─ datos/               # la capa reactiva sobre IPC (§5.2)
│     │  │  ├─ consultas.ts      # LISTA CERRADA: el renderer manda un nombre
│     │  │  ├─ escrituras.ts     # las operaciones del catálogo, con nombre
│     │  │  └─ puente.ts         # suscribir / desuscribir / escribir
│     │  ├─ imagenes/            # las fotos del menú (§5.21)
│     │  │  ├─ almacen.ts        # subir, bajar y encontrar sin red
│     │  │  └─ puente.ts         # el esquema agk-img:// y la subida
│     │  ├─ printing/            # el puerto de impresión (§5.7)
│     │  │  ├─ paginaDelTicket.ts # el HTML del rollo, puro
│     │  │  ├─ cola.ts            # de a uno, en orden, con reintento
│     │  │  ├─ puente.ts          # elegir impresora y reimprimir
│     │  │  ├─ NoopPrinter.ts
│     │  │  ├─ PdfPreviewPrinter.ts
│     │  │  └─ EscPosPrinter.ts   # llega con el hardware
│     │  ├─ dispositivo.ts        # quién es esta computadora: K1
│     │  ├─ clockOffset.ts        # deriva del reloj del sistema
│     │  └─ updater.ts
│     └─ src/                     # renderer
│        ├─ app/
│        │  ├─ shells/
│        │  │  ├─ TipoShell.ts    # la interfaz que cumplen los dos
│        │  │  ├─ ShellSidebar.tsx
│        │  │  └─ ShellNotch.tsx  # el shell del kiosko futuro
│        │  ├─ App.tsx            # la puerta y lo que hay detrás: 40 líneas
│        │  ├─ sesion.ts          # el costurón donde entra auth-pin en F1
│        │  ├─ Login.tsx          # entrada por PIN: el PIN es la identidad
│        │  ├─ pin.ts             # el teclado, sin React y con tests
│        │  ├─ CortinaDeArranque.tsx # la cortina del arranque (§5.13)
│        │  ├─ arranque.ts        # qué espera y hasta cuándo, con tests
│        │  ├─ campanada.ts       # el acorde del arranque, sintetizado
│        │  ├─ avisoSonoro.ts     # las dos notas de un recordatorio
│        │  ├─ AvisosDeRecordatorio.tsx # los avisos que flotan (§5.25)
│        │  ├─ Fondo.tsx          # las capas del fondo, animadas
│        │  ├─ VistaPendiente.tsx # relleno de las 8 vistas, con su fase
│        │  ├─ navigation.ts      # las 8 vistas + gating por rol
│        │  └─ providers.tsx      # PowerSync, tema, error boundary
│        ├─ features/
│        │  ├─ auth/
│        │  ├─ dashboard/
│        │  ├─ take-order/       # carrito, descuentos, cobro, elección de variantes
│        │  ├─ orders/           # el tablero del día, y anular (§5.12)
│        │  ├─ products/         # catálogo, papelera, fotos, tamaños y promos
│        │  ├─ cash/
│        │  ├─ reports/
│        │  ├─ reminders/        # notas con hora y sus cuatro avisos (§5.25)
│        │  └─ settings/
│        ├─ shared/
│        │  ├─ datos/             # useConsulta(), escribir(), urlDeFoto()
│        │  ├─ ui/                # negocio reutilizado: diálogos, cobro, quién lo hizo
│        │  ├─ hooks/
│        │  ├─ lib/               # formatters, helpers
│        │  └─ constants/
│        └─ styles/
├─ packages/
│  ├─ ui-glass/                   # kit visual: tokens + primitivos
│  ├─ core/                       # dominio PURO — sin React, sin Electron
│  ├─ db/
│  │  ├─ prisma/schema.prisma     # SOLO Postgres, dev-time (§5.4)
│  │  ├─ src/appSchema.ts         # schema de la réplica local
│  │  ├─ src/prismaSchema.ts      # lee el .prisma como dato, para compararlo
│  │  └─ src/parity.test.ts       # la paridad. Corre en `pnpm test` (§5.4)
│  └─ supabase-client/            # cliente + database.types.ts generados
├─ supabase/
│  ├─ migrations/
│  └─ functions/
│     └─ auth-pin/
├─ pnpm-workspace.yaml
└─ tsconfig.base.json
```

### Interior de una rebanada

Idéntico en las seis, para que cualquiera de los tres navegue una feature ajena sin
preguntar:

```
features/orders/
├─ components/          # UI de esta feature
├─ hooks/               # useOrders(), useOrder(id) — lectura reactiva
├─ services/            # escrituras: SQLite local + mapeo al servidor
├─ queries.ts           # SQL + tipos de fila
├─ schemas.ts           # Zod
├─ constants.ts
├─ *.test.ts            # tests junto al código que prueban
└─ index.ts             # ÚNICA puerta pública
```

### `@agk/core` — el paquete más importante

Dominio puro: sin React, sin Electron, sin Supabase. Todo lo que aquí vive es testeable con
una función y un `expect`.

```
packages/core/src/
├─ money.ts             # totales, descuentos, vuelto, sugerencias de billete
├─ time.ts              # businessDayOf(), BUSINESS_TZ, corte de día
├─ ids.ts               # uuidV7() y numeroVisible(): "42" (§5.17, §7)
├─ roles.ts             # matriz de permisos
├─ transitions.ts       # la tabla de estados de una orden (§5.20)
├─ printing/
│  ├─ TicketDocument.ts # estructura de datos del ticket
│  ├─ PrinterPort.ts    # interface del puerto
│  ├─ armarTicket.ts    # del agregado al documento, todo resuelto
│  └─ aTexto.ts         # el documento renglón por renglón (§5.7)
└─ schemas/             # Zod compartido cliente/servidor
   ├─ catalogo.ts       # categorías, productos y sus variantes
   ├─ nuevaOrden.ts     # lo que la pantalla puede saber de una venta
   ├─ tablero.ts        # el modelo de lectura de Órdenes, y anular
   ├─ order.ts          # el agregado completo que valida el RPC
   └─ caja.ts           # abrir, mover, cerrar
```

Es el paquete que se define primero (F1) y el que congela los contratos para que B y C
avancen sin esperar a A.

---

## 5. Decisiones de arquitectura

Cada una lleva el porqué. Cuando alguien quiera cambiarlas dentro de seis meses, el porqué
es lo que falta.

### 5.1 Las órdenes son un agregado atómico

Una orden es `Order + OrderItems + modificadores`. Se escribe **completa o no se escribe**.

- **SQLite:** una transacción.
- **Servidor:** un solo RPC `create_order(payload jsonb)` que hace todo en una transacción
  de Postgres. Nunca `.insert()` de cabecera seguido de N `.insert()` de líneas desde el
  cliente.
- **El `id` lo genera el cliente (UUID v7)** antes de guardar. Esto da idempotencia —
  reintentar el envío no duplica la orden — y además ordena por tiempo de creación.

**Por qué importa:** con inserts encadenados, un corte de red a la mitad deja una orden
fantasma sin líneas. No hay forma limpia de detectarla ni de repararla después.

**El catálogo NO es un agregado.** Cada producto se sincroniza suelto. Y las ediciones de
catálogo **no se difieren offline**: dos personas editando el mismo precio durante un corte
producen un conflicto que nadie sabe resolver, y no se pierde nada esperando a tener red.
Esta decisión es del demo y se conserva íntegra.

### 5.2 Dónde vive la réplica local

**Supabase es la fuente de verdad. Esto no está en discusión y no cambia.**

Hay dos bases de datos, y cada una tiene su papel:

| | Dónde | Qué es |
|---|---|---|
| **Supabase (Postgres)** | Servidor | **La** base. Fuente de verdad, respaldo, y lo único que sobrevive si la PC muere |
| **SQLite** | La PC | Réplica local para poder operar sin internet. Se sincroniza contra Supabase |

Lo que decide esta sección es solo una cosa: **dónde vive físicamente esa réplica dentro de
Electron.**

La respuesta: en el **proceso principal**, como archivo real en disco, manejado por
`better-sqlite3`. El renderer no la toca — consulta por IPC y recibe avisos de cambio para
re-renderizar.

La alternativa —réplica en el renderer— da consultas reactivas gratis: un `useOrders()` que se
actualiza solo. Se descartó, y conviene saber por qué antes de volver a proponerla: la
prioridad de un POS no es la velocidad de desarrollo, es no perder una venta.

Poner la réplica en el renderer significa guardarla en OPFS, el almacenamiento del navegador.
Cuatro consecuencias que no se pueden aceptar en un POS:

| Con la base en el renderer (OPFS) | Con la base en el main (archivo) |
|---|---|
| El navegador **puede desalojar** el almacenamiento bajo presión de disco | El archivo es del sistema. Nadie lo borra |
| Sin control de los *pragmas* de durabilidad de SQLite | `synchronous = FULL` + WAL, decidido por nosotros |
| No hay archivo que copiar: respaldar es difícil | `db.backup()` da copias consistentes en caliente |
| No se puede pre-cargar una base semilla en el instalador | Sí se puede (§5.13) |

El costo es real: hay que escribir una capa reactiva sobre IPC —consulta + suscripción a
cambios— en vez de recibirla hecha. **Dos o tres días de trabajo, una sola vez, en F0.** A
cambio, desaparece una clase entera de fallos que no tendrían diagnóstico posible: "la base se
vació sola".

El main queda con la réplica local, la impresora, el updater, la sesión y el reloj. El renderer, con la
interfaz.

**Esa capa reactiva llegó en F3, no en F0**, y la demora fue correcta: hasta F3 ninguna pantalla
tenía datos que mostrar. Vive en `electron/datos/` del lado del main y en `src/shared/datos/`
del lado de la interfaz, y son tres canales: `suscribir`, `desuscribir` y `escribir`.

**El renderer manda un NOMBRE de consulta, nunca SQL.** No es comodidad: en la réplica también
viven los `pin_hash` de los empleados (§5.8), y el renderer es el único proceso que carga
código de la red. Un puente que aceptara SQL le entregaría un `SELECT pin_hash FROM employees`
a ese proceso. Con una lista cerrada —`electron/datos/consultas.ts`— lo que se puede leer es
exactamente lo que está escrito ahí. Es la misma regla del preload, "superficie mínima a
propósito", aplicada a los datos en vez de a las funciones.

Las suscripciones se guardan por ventana y por nombre, y suscribirse de nuevo reemplaza la
anterior. Es lo que hace que recargar el renderer no acumule vigilantes: en un recargado el
`useEffect` de React no alcanza a limpiar nada.

### 5.3 Motor de sync: PowerSync

**Qué resuelve solo:** todo el camino de bajada (deltas, reconexión, reanudación, borrados
propagados), el realtime y las consultas reactivas.

> **Corrección de F3.** Esta línea decía también "la caché de imágenes vía attachment queue".
> Mirada de cerca, esa cola resuelve menos de lo que promete: está marcada `@alpha` con un "may
> change without a major version bump" en su propio tipo, pide una tabla `attachments` en el
> schema local que `check-parity` no encontraría en Prisma, y **los dos adaptadores —el del
> disco y el del servidor— hay que escribirlos igual**. Lo único que aporta es la máquina de
> estados. La caché de fotos de este proyecto son ~120 líneas sin estado en
> `electron/imagenes/almacen.ts`: si el archivo está, se usa; si no, se baja (§5.21).

**Qué seguimos escribiendo nosotros:**
- `uploadData()` — la subida. El SDK administra la cola; qué hacer con cada operación lo
  decidimos nosotros, en `electron/sync/`.
- El mapeo de la orden al RPC transaccional (§5.1).
- La dependencia del cierre de caja (§5.6).

> **Sobre `uploadHandlers.ts`:** en el demo ese archivo vivía en el renderer y hacía las tres
> cosas. Acá quedó partido y del lado del proceso principal, que es donde el §5.2 pone la
> réplica: `sync/agrupar.ts` decide qué es cada escritura —es puro, se prueba con un `expect`—,
> `sync/conector.ts` habla con la red, y `sync/cierreDiferido.ts` es la dependencia del cierre.
> El nombre viejo aparece en el demo, no en este repo.

**Qué cuesta:** el schema local deja de ser nuestro. Solo hay tres tipos de columna —
`text`, `integer`, `real` — y no hay `NOT NULL`, ni claves foráneas, ni `ON DELETE CASCADE`.
La integridad la garantiza Postgres.

> **Consecuencia directa: los schemas Zod de `@agk/core` dejan de ser opcionales.** Son la
> única validación que queda entre el usuario y los datos.

> **Los cinco criterios se cumplieron.** La evidencia, con los numeros y los tropiezos del
> montaje, esta en [`SPIKE.md`](./SPIKE.md). Lo que sigue queda como registro de que se exigio.

**Criterios de salida del spike (F0). Los cinco, o se descarta:**
1. Catálogo real sincronizando con el **SDK de Node en el proceso principal** (§5.2), sobre un
   archivo SQLite con `synchronous = FULL`.
2. Wifi cortado 30 minutos, orden creada offline, llega por el RPC al reconectar.
3. Token vencido durante el corte → se recupera solo, sin que nadie tenga que re-loguearse.
4. Las escrituras de dinero se mapean al RPC, no a CRUD de tabla (§5.11).
5. Corte de corriente a media escritura → la base abre sin corromperse y la cola sigue intacta.

El n.º 5 es el que decide de verdad. Si el motor no sobrevive un apagón, no sirve para este
negocio por muy elegante que sea el resto.

**Plan B si el spike falla:** portar `electron/sync.ts` de `pos-modern-v2` (código probado en
un negocio real con el mismo problema de wifi) y construir el realtime aparte con canales de
Supabase Realtime. Cuesta F2 entera y bastante más.

### 5.4 Prisma solo para Postgres

`packages/db/prisma/schema.prisma` apunta a **postgresql** y sirve únicamente para generar las
migraciones de Supabase en tiempo de desarrollo. **No hay Prisma Client en runtime** —
empaquetar sus binarios en Electron es un problema que no necesitamos tener.

El schema local se declara aparte, con la API del SDK de sync:

```ts
// packages/db/src/appSchema.ts
const orders = new Table({
  status:     column.text,
  total:      column.real,
  created_at: column.text,
}, { indexes: { byStatus: ['status'] } });
```

**`packages/db/src/parity.test.ts` corre en CI y falla si divergen.** Esto no es opcional:
`pos-modern-v2` tiene hoy el schema de Postgres en Prisma y el de SQLite escrito a mano en
`electron/db.ts`, sin nada que los compare. Es exactamente el drift que esta comprobación
existe para prevenir.

Es un **test** y no un script suelto: así corre dentro de `pnpm test` sin que nadie tenga que
acordarse de agregar un paso, y falla nombrando la tabla y la columna. Se corre solo con
`pnpm db:check-parity`. Está probado contra deriva real —quitar una columna, pasar un monto a
`real`, inventar una tabla, cambiar un tipo—: las cuatro mutaciones lo ponen en rojo.

### 5.5 Zona horaria y día de negocio

Tres reglas:

**1. Todo se guarda en UTC.** `timestamptz` en Postgres. En SQLite, ISO-8601 con `Z` como
texto (no hay tipo fecha).

**2. El día de negocio no es el día calendario.** Una venta de las 00:30 pertenece al día
anterior si el negocio cerró a la 1am. Una sola función, en un solo lugar:

```ts
// packages/core/src/time.ts
export const BUSINESS_TZ = 'America/Costa_Rica';
export const BUSINESS_DAY_CUTOFF_HOUR = 5;          // 05:00 local
export function businessDayOf(instant: Date): string // → '2026-08-27'
```

Con su espejo en SQL, para que los reportes agrupen en la base sin traerse todo. **Test de
paridad TS↔SQL obligatorio**, con los casos borde: medianoche exacta, la hora de corte
exacta, un minuto antes, un minuto después. Si divergen, los totales del mes se corren de a
una venta y nadie lo detecta hasta que el dueño reclama.

Costa Rica es UTC−6 sin horario de verano desde 1992. Aun así se usa la zona IANA, no un
offset fijo: cuesta lo mismo y no nos ata.

**3. El reloj de la PC es la única fuente de hora offline, y no es confiable.** Una PC con
el reloj veinte minutos corrido arruina los reportes y el corte de turno en silencio.

Mitigación en `electron/clockOffset.ts`: al conectar, comparar el `now()` del servidor con
el reloj local, guardar el offset y **avisar en pantalla si la diferencia supera 2 minutos**.
Convierte un bug invisible en un aviso visible.

**Y el offset conocido se sella en cada orden** (`clock_offset_ms`, entero, nulo si nunca se
ha conectado). Cuesta una columna y resuelve el caso que de verdad duele: una PC con la pila
del CMOS muerta arranca con el reloj horas corrido, y `business_day` es una columna
materializada — queda mal escrita para siempre. Con el offset sellado, esas órdenes se
identifican y se recalculan. Sin él, no hay forma de saber cuáles estaban mal.

### 5.6 Caja

```
CashShift     — apertura, monto inicial, cierre, monto contado, diferencia
CashMovement  — entrada/salida + motivo, ligado al turno
```

Una sola PC ⇒ **un turno abierto como máximo**. Se garantiza con un índice único parcial
`WHERE closed_at IS NULL`. Barato, y elimina una clase entera de bugs.

**La trampa que ya pisó el demo:** el cierre de caja depende de que las ventas del turno
hayan llegado al servidor. La cola se vacía por antigüedad, no por tipo. El demo lo resuelve
con un `DeferredError` en el sender del cierre — si llega el cierre y quedan órdenes del
turno pendientes, se reencola.

**Ningún motor de sync conoce esta dependencia de negocio**, así que la implementamos: vive en
`electron/sync/cierreDiferido.ts` y la aplica el conector antes de llamar a `close_shift`.

Y no compara cantidades sino **conjuntos de ids**, porque `open_shift` adopta las huérfanas del
día del lado del servidor (más abajo): con `servidor = {A adoptada, B}` y `local = {B, C sin
subir}` los números empatan y la caja cerraría dejando afuera una venta cobrada.

**El turno de caja no es el día de negocio.** Caja agrupa por turno; ventas agrupan por
`business_day`. Mezclarlos es lo que produce el clásico "la caja no cuadra con el reporte".

#### Órdenes huérfanas: vender sin caja abierta

**Se puede cobrar sin turno abierto.** La orden queda con `shift_id` nulo y la app muestra un
aviso persistente —no un toast que se va— hasta que se abra caja. Bloquear la venta por un
trámite interno es cómo un POS pierde una venta con la fila esperando.

Al **abrir** un turno, se adjudican las órdenes huérfanas. Cuatro reglas, y las cuatro
importan:

1. **Solo las del mismo `business_day`.** Una huérfana de anteayer no entra al turno de hoy.
2. **Solo si están huérfanas.** Una orden ya adjudicada nunca se reasigna.
3. **Un turno cerrado no adopta nunca.** Si aparece una huérfana después del cierre —llegó por
   sync, o se descubrió tarde— **no se toca el turno cerrado.** Su `expected_amount` y su
   `difference` ya son un número que el dueño leyó. Cambiarlo en retrospectiva convierte un
   arqueo que cuadró en uno que dejó de cuadrar solo, y nadie puede explicar por qué.
4. **La huérfana que nadie adoptó se reporta aparte.** Aparece en Ajustes y en la
   reconciliación diaria (§5.19) como "órdenes sin turno". Cuenta para las ventas del día;
   simplemente no cuenta para ningún arqueo.

La adopción es una escritura como cualquier otra: lleva clave de idempotencia (§5.17) y entra
en una transacción local junto con la apertura del turno.

#### Cómo aterrizó la pantalla (F5)

Tres cosas que el plan no tenía escritas y que salieron de construirla.

**La adopción NO se hace en local, y no se puede.** `agrupar` rechaza cualquier `PATCH` sobre
`orders` que no sea el estado —"una venta cobrada no se reescribe"— así que un `UPDATE orders
SET shift_id` local ni siquiera podría subir. La adopción es del servidor, punto. Lo que hace el
cliente es **contar como si ya hubiera pasado**: las ventas en efectivo del turno se buscan con

```sql
WHERE p.method = 'cash' AND (o.shift_id = ? OR (o.shift_id IS NULL AND o.business_day = ?))
```

Ese `OR` parece de más y es lo contrario. `open_shift` adjudica las huérfanas del día del lado
del servidor, y esa asignación puede tardar en bajar a la réplica —o no bajar nunca, si la PC
está sin internet—. Sin él, una venta cobrada antes de abrir la caja no aparece en lo que la
pantalla dice que debería haber, la persona cuenta el cajón, le sobra plata que no puede
explicar, y anota una diferencia falsa. Con él, el número local es **el mismo** que va a
calcular `close_shift`, porque las huérfanas del día son exactamente las que el servidor adopta.

**El monto sale del desglose, y contar es lo primero que ofrece la pantalla.** La razón no es
el `refine` del payload: es que un total suelto **no se puede auditar**. Cuando el arqueo no da,
lo único que permite encontrar dónde estuvo el error es el renglón — "anoté seis de mil y había
cinco". (Escribir el monto sí se puede, desde F6; es la segunda pestaña y está más abajo.)

**La diferencia no aparece hasta que se cuenta algo.** Cero contado sobre ¢187 400 esperados no
es "faltan ¢187 400": es que todavía no empezó. Una alarma que se enciende sola al abrir la
pantalla y se apaga sola al terminar de contar deja de mirarse a la tercera vez, y la que hay
que mirar es la única que importa en todo el día.

#### La segunda pasada de Caja: contar o escribir, y un cierre que se puede abrir

Cuatro cosas que solo se ven con la pantalla llena de cierres de verdad.

**Contar el cajón era la única forma de decir cuánta plata hay.** Y contar es mejor —es lo único
que después permite revisar DÓNDE estuvo la diferencia—, pero hay noches en que el cajón ya se
contó en la mano, con la plata sobre la mesa, y repartir el total en nueve casillas es hacer dos
veces el mismo trabajo. Sin una salida, la salida se inventa: **se teclean billetes cualquiera
hasta que el total dé**, y eso es un desglose falso — peor que ninguno, porque miente con la
forma de un dato bueno.

Así que abrir y cerrar tienen **dos pestañas**: *Contar el cajón* (la que abre) y *Escribir el
monto*. La regla del contrato dejó de ser "el desglose suma el monto" y pasó a ser **"o no está,
o suma"**: un arreglo vacío significa "no se desglosó" y es una respuesta legítima; uno con
renglones que no dan el total sigue siendo un error de tecleo, y se sigue frenando en la
pantalla — con la persona ahí y la plata en la mano.

Tres detalles que no se ven:

- **Cambiar de pestaña no copia nada.** Copiar el total a la casilla del monto crearía la
  ilusión de que los dos números son el mismo: se escribe 50 000, se vuelve a contar para
  comprobar, sale 48 000 — y ahí hay dos respuestas y ninguna regla que diga cuál gana. Vale la
  del modo que esté a la vista, que es el número que dice el botón.
- **Un cero escrito SÍ es una respuesta.** Un cajón que abre con ¢0 existe —no hay fondo para
  vuelto—. Lo que no se puede guardar es el cero de no haber tocado nada, y son dos ceros
  distintos.
- **Son pestañas de verdad** (`role="tablist"`, flechas del teclado) y no dos botones con
  `aria-pressed` como el resto de la app: `aria-pressed` dice "esto queda puesto", y acá lo que
  pasa es que cambia lo de abajo.

**Quién abrió y quién cerró decía siempre el mismo nombre.** Salía de `auth_employee_id()`, y en
el mostrador hay **una sesión abierta y varias manos**: la caja queda logueada desde las seis de
la mañana y quien cuenta el cajón a las once de la noche casi nunca es quien puso el PIN. La
lista de cierres eran veinte renglones firmados por la misma persona — un dato que no distingue
a nadie mientras ocupa lugar fingiendo que sí.

Ahora abrir y cerrar **preguntan quién**, con el mismo diálogo que el tablero de órdenes. Es la
misma excepción declarada que `changed_by` (§5.12), con el mismo costo escrito: **pasa a ser una
declaración y no una prueba** — quien está frente a la pantalla puede cerrar la caja a nombre de
otro. Se acepta porque el dato que reemplaza no probaba nada tampoco, y porque lo que de verdad
sostiene el arqueo no es la firma: es `expected_amount`, que lo calcula el servidor con las
órdenes que existen allá y ninguna pantalla puede tocar. El campo es **opcional** —en el buzón
puede haber aperturas encoladas antes de hoy— y **se valida**: tiene que ser un empleado que
exista, esté activo y no esté borrado.

Y como el diálogo ahora lo usan dos rebanadas, `QuienLoHizo` subió a `shared/ui/` (README 3,
regla 1: al segundo cliente se sube).

**"Cierres anteriores" eran treinta renglones que no se podían abrir.** Ocupaban la columna
entera de arriba abajo, todos iguales, y lo que decían —fecha, nombre, "sin subir", monto— no
alcanzaba para revisar nada. Un cierre viejo se mira por un motivo y uno solo: algo no cuadró y
hay que entender qué pasó esa noche.

Ahora cada uno es un **botón que abre el arqueo entero**: a qué hora se abrió y a qué hora se
cerró, cuánto duró el turno, quién hizo cada cosa, los tres sumandos de lo que debería haber, el
veredicto, y **el desglose guardado** — que es lo único que permite encontrar dónde estuvo el
error. Si se cerró escribiendo el monto no hay ninguno, y eso también se dice: el hueco es un
dato, y "no se anotó" no es lo mismo que "no se puede saber". La lista se desplaza en su propia
caja en vez de empujar la pantalla, y arriba dice cuántos hay.

**Y dos cosas del dibujo.** Los renglones del conteo se leen ahora como una multiplicación
—"₡20 000 × 3 = ₡60 000"— porque el valor iba pegado a la derecha y el total de la fila flotaba
en el hueco que sobrara, así que las dos columnas no alineaban entre sí. Y el botón de abrir
dejó de ser un acento apagado al 42% sobre el panel —una mancha verde que no se lee ni como
botón ni como aviso— mientras no hay nada contado.

### 5.7 Impresión: puerto y adaptadores

La impresora no existe todavía. El puerto se construye ahora igual:

```
@agk/core/printing/TicketDocument.ts   # estructura de datos, ni HTML ni ESC/POS
@agk/core/printing/PrinterPort.ts      # interface
electron/printing/NoopPrinter.ts       # hoy: registra y descarta
electron/printing/PdfPreviewPrinter.ts # hoy: ver el ticket en desarrollo
electron/printing/EscPosPrinter.ts     # cuando llegue el hardware
```

Cuatro decisiones que se toman ahora, no después:

- **El `TicketDocument` serializado se guarda con la orden.** Reimprimir una orden de hace un
  mes no puede recalcular precios con el catálogo de hoy.
- **Cola de impresión con reintento.** Impresora apagada ≠ ticket perdido.
- **La impresora se elige en Ajustes**, nunca hardcodeada. `NoopPrinter` activo mientras no
  haya ninguna configurada.

  **Aterrizó con un tercer adaptador que el plan no tenía: `ImpresoraDelSistema`.** Manda el
  ticket a la impresora que haya en la PC con `silent: true` —sin diálogo, sin preguntar— y es
  el valor por defecto. Su `isReady` contesta "hay impresora", así que sin ninguna instalada la
  cola espera en vez de fallar: imprime si hay con qué, y si no, no molesta.

  Y **el PDF ya no se abre solo**. Fuera del instalador el valor por defecto era la vista previa
  con `abrir = true`, o sea un visor de PDF encima de la pantalla de cobro **por cada venta**.
  Peor que no imprimir: tapa el mostrador y hay que cerrarlo a mano, una ventana por venta. El
  archivo se sigue guardando; la carpeta se abre desde Ajustes.
- **El ancho de papel (58/80 mm) es parámetro del `TicketDocument`**, no del adaptador. Se
  decide cuando compren la impresora, sin tocar código de negocio.

Costo hoy: aproximadamente un día. Costo de agregarlo después sin el puerto: reescribir la
vista de orden.

**Aterrizó en F4**, con una pieza que no estaba en la lista y resultó ser la que sostiene todo
lo demás: `@agk/core/printing/aTexto.ts`, que arma el ticket **renglón por renglón**. Una
impresora térmica no dibuja: escribe caracteres en una grilla de ancho fijo —32 columnas en el
papel de 58 mm, 48 en el de 80—, y esa maqueta tiene que ser **una sola** para los dos
adaptadores. Si cada uno maquetara por su cuenta, la vista previa mostraría un ticket que nadie
va a imprimir nunca, y el día que llegue el hardware habría que descubrir de nuevo dónde caen
los cortes de línea. Con los renglones resueltos en `@agk/core`, el PDF los pinta en una fuente
monoespaciada, el ESC/POS los va a mandar tal cual, y la maqueta se prueba con `expect`.

El `PdfPreviewPrinter` imprime con `@page { size: 80mm auto }` y `preferCSSPageSize`. Un rollo
térmico no tiene alto: sale el papel que haga falta. Con una página de alto fijo, un ticket de
tres líneas saldría con veinte centímetros de blanco y uno de veinte líneas saldría partido en
dos hojas — que en un rollo significa un corte a la mitad de la cuenta.

Y **cobrar no espera al papel**: `encolar` devuelve al instante. La venta ya se escribió y la
orden ya tiene su número; que el ticket tarde diez segundos no puede tener a alguien parado
frente a la caja. Después de cinco intentos la cola se rinde y lo dice fuerte en el log — sin
perder nada, porque el `TicketDocument` está guardado con la orden y el tablero puede volver a
mandarlo.

### 5.8 Roles y PIN

Dos roles: `owner` y `employee`. Login por PIN contra la edge function `auth-pin` (portada
del demo, junto con `0027_two_roles.sql` y `main/offlineAuth.ts` para el login sin red).

Matriz única en `@agk/core/roles.ts` — nunca `if (role === 'owner')` desparramado:

| | Tomar Orden | Órdenes | Productos | Caja | Dashboard | Reportes | Ajustes | **Empleados** |
|---|---|---|---|---|---|---|---|---|
| `employee` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **—** |
| `owner` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **✅** |

**Los dos roles hacen lo mismo.** La única diferencia es dar de alta, editar y desactivar
empleados —y cambiar sus PIN—, que es solo del dueño. Todo lo demás, incluidos precios,
reportes, apertura y cierre de caja y anulaciones, lo puede hacer cualquiera de los dos.

**El control no es el permiso, es el rastro.** Es el mismo criterio que ya rige los descuentos
(§5.16): cada acción sensible guarda quién la hizo —`applied_by`, `cancelled_by`, `opened_by`,
`closed_by`, `changed_by`— y eso queda para siempre. En un negocio de dos personas, un permiso
que nadie puede ejercer solo hace que el dueño tenga que estar presente para todo.

**Y todos salen de la sesión menos tres.** `applied_by` y `cancelled_by` los pone el proceso
principal con el empleado autenticado, precisamente para que la pantalla no pueda escribirlos a
nombre de otro.

`changed_by`, `opened_by` y `closed_by` son la excepción, declarada en F6 con el costo escrito:
**los elige la pantalla**, en un diálogo de un toque. La razón es un hecho del mostrador, no una
comodidad — hay **una sesión abierta y varias manos**: la caja queda logueada todo el día, la
orden la prepara quien esté libre, y quien cuenta el cajón a las once de la noche casi nunca es
quien puso el PIN a las seis de la mañana. Con el autor sacado de la sesión, el recorrido de una
orden decía el mismo nombre en sus cuatro renglones y la lista de cierres el mismo nombre veinte
veces: un dato que no distingue a nadie no prueba nada mientras ocupa lugar fingiendo que sí.

Lo que se pierde: esos campos pasan a ser una **declaración**, no una prueba. Quien esté frente
a la pantalla puede anotar un avance —o un cierre— a nombre de otro. Los tres se validan del
lado del servidor (que sea un empleado que existe, esté activo y no esté borrado) y los tres son
opcionales, porque en el buzón hay operaciones encoladas de antes que no los traen.

Lo que sigue siendo prueba es `cancelled_by` —que es plata— y se dejó saliendo de la sesión,
aunque el rastro de esa misma anulación lleve otro nombre: son dos preguntas distintas, quién lo
hizo y desde dónde se autorizó, y juntarlas en una columna era perder la segunda. En la caja, lo
que hace ese papel no es ninguna firma: es `expected_amount`, que lo calcula el servidor con las
órdenes que existen allá y ninguna pantalla puede tocar.

El servidor valida el autor declarado: tiene que ser un empleado que exista, esté activo y no
esté borrado. Y lo acepta ausente, porque en el buzón hay cambios encolados antes de que el
campo existiera; sin ese `coalesce` serían rechazos permanentes.

La misma matriz alimenta el gating de `navigation.ts` y las políticas RLS de Postgres. Hoy
tiene una sola celda en `—`; se conserva igual porque es la pieza que absorbe lo que viene:
un tercer rol, o las sucursales, entran agregando filas y columnas, no cambiando código
desparramado.

**La pantalla de entrada no pregunta quién sos.** No hay lista de usuarios ni campo de
nombre: se teclean **seis dígitos** —el mismo largo que el demo, la migración y la edge
function— y `auth-pin` devuelve la persona y su rol. Un toque menos por turno y, de paso, la
pantalla de login no publica quién trabaja en el local.

Eso convierte una cosa en obligatoria: **los PIN son únicos entre empleados**, y Ajustes lo
tiene que hacer cumplir al darlos de alta. Si dos personas comparten PIN, `applied_by` y
`cancelled_by` apuntan a la persona equivocada — y ese rastro es todo el control que tiene el
negocio. La pantalla vive en `app/Login.tsx`; en F0 es solo lo visual, sin auth.

**Punto crítico de la sesión offline:** el motor de sync necesita un JWT válido, y estando
sin red el token no se puede refrescar. Si vence durante el corte, al volver la red no
sincroniza hasta que alguien vuelva a autenticarse — y si el dueño no está, las órdenes del
día se quedan en la PC.

Mitigación: refresh token de larga vida en `safeStorage` de Electron, administrado por el
main (`electron/auth/sessionStore.ts`). Es el criterio de salida n.º 3 del spike.

### 5.9 Actualizaciones

Mismo patrón que el demo y que `pos-modern-v2`, sin cambios:

- **`autoDownload = false`.** Nada se descarga sin que alguien lo acepte. Es un punto de
  venta: una descarga sorpresa a media hora pico le roba ancho de banda al sync de órdenes.
  Sin esto, el botón "Más tarde" no significaría nada — ya se habría bajado.
- **`autoInstallOnAppQuit = true`.** Se instala al cerrar la app, nunca en medio de un
  turno. Reiniciar en el acto es una opción del usuario, no la única salida.
- **El main es el único que habla con `electron-updater`.** El renderer solo observa un
  estado plano y pide tres cosas: buscar, descargar, instalar.
- **El estado que viaja por IPC es plano a propósito** — se emite varias veces por segundo
  durante la descarga. Se valida con Zod del lado del renderer.
- Primera búsqueda diferida ~15 s tras el arranque, para no competir con la carga inicial.
- Los textos de error se deciden en el renderer, a partir de un `UpdateErrorKind`
  (`network` | `no_releases` | `unauthorized` | `not_configured` | `unknown`).

Publicación en GitHub Releases (repo privado), `electron-builder --publish always`. El token
va en `Token de publicacion.txt`, ignorado por git.

**El release lo crea y lo publica `scripts/empaquetar.mjs`, no electron-builder.** Al publicar
la 0.6.0, electron-builder levantó dos publicadores que crearon el mismo release a la vez: uno
ganó, el otro chocó con 422 («Published releases must have a valid tag») y abortó, y en GitHub
quedó una versión **publicada** con solo el `.blockmap` adentro — sin el `.exe` y sin
`latest.yml`, que es lo primero que baja la app. Ahora el script crea un **borrador** antes de
empaquetar (un borrador no crea tag, y el token de lectura de la app no lo ve), electron-builder
sube adentro sin crear nada, y el script lo publica recién cuando están los tres archivos y cada
uno pesa lo que pesa en disco. Si algo falla a la mitad queda un borrador que nadie ve, y volver
a correr `pnpm release` lo reusa. Y una versión **ya publicada no se vuelve a subir**: el script
frena y pide subir el número, porque cambiar el archivo debajo de una descarga en curso hace que
el sha512 que leyó la PC no coincida. Las decisiones viven puras en `scripts/publicacion.mjs`.

**Son dos tokens distintos y conviene no mezclarlos.** El de ESCRITURA publica el release y
vive en `GH_TOKEN` en la terminal de quien publica; nunca entra al instalador. El de LECTURA
lo lleva la app para poder consultar los releases de un repo privado, entra por `UPDATE_TOKEN`
en tiempo de compilación y queda dentro de `app.asar`. Ese segundo no va en
`electron-builder.yml` —ahí terminaría en `resources/app-update.yml`, texto plano al lado del
.exe— y lo hace cumplir un test. Lo que hace aceptable el riesgo es su alcance:
fine-grained, `Contents: Read`, un solo repo.

`electron-builder.yml` y `updater.ts` dicen dos veces dónde vive el repo, porque `setFeedURL`
**reemplaza** la configuración del yml en vez de completarla. Cuando las dos copias no
coinciden no falla nada al armar el instalador: se publica en un repo y la app busca en otro,
y lo que se ve es "no hay ninguna versión publicada" para siempre sobre un release que existe.
Las compara `updater.test.ts`.

#### El instalador que arrancaba y no podía vender

`@powersync/node` declara `better-sqlite3` como peer **opcional** y después lo carga igual, en
runtime y con un import dinámico. Como la app nunca lo puso en sus dependencias, el primer
instalador salió sin la base de datos adentro: 914 tests en verde, `pnpm build:app` sin una
queja, y un .exe que abre la ventana y no puede cobrar.

Nada de eso se ve sin empaquetar. En desarrollo `better-sqlite3` está en el `node_modules` de
la raíz —lo instaló pnpm por la peer— y todo resuelve; lo que decide que entre al paquete es
que esté declarado en el package.json de la app. Lo afirma `empaquetado.test.ts`, junto con
las otras dos cosas que solo se descubren empaquetando: que lo nativo tiene que quedar FUERA
del asar —`dlopen` no carga desde adentro de un archivo empaquetado— y que la salida del build
no puede vivir en OneDrive, que retiene handles y hace fallar el `rename` final con un EPERM
que no menciona OneDrive por ningún lado.

### 5.10 Rendimiento del glass

`backdrop-filter: blur()` es caro en GPU. En una PC de mostrador modesta, veinte tarjetas con
blur sobre un fondo animado dan quince cuadros por segundo y órdenes que responden tarde al
toque.

Reglas:

- **Presupuesto de blur: 1 frontera en reposo, 2 solo con un modal abierto, nunca 3.**
- **Listas largas sin blur por ítem.** El blur va en el contenedor.
- Fondo animado en CSS o canvas, con `will-change` declarado.
- **Se mide en la PC real desde F0**, no al final. Objetivo: 60 fps en el shell vacío.

El presupuesto sale del **mapa de capas** de [`DESIGN_RULES.md`](./DESIGN_RULES.md): el cristal
es del cromo —shell y modales—, y todo lo que vive dentro del área de contenido es sólido. La
restricción técnica y la estética piden lo mismo.

> Este número decía **2–3** y `DESIGN_RULES.md` decía **1**, y los dos documentos afirmaban que
> coincidían. Eran dos cosas distintas mal escritas como una: 1 era el objetivo estético y 2–3 el
> techo técnico. El presupuesto de arriba las reemplaza a las dos.

### 5.11 Las tablas de dinero no se escriben directo

`order_payments`, `orders` y `cash_shifts` **no tienen policy de INSERT**. Se escriben
únicamente desde funciones `SECURITY DEFINER`. El cliente no puede insertar un pago suelto ni
aunque quiera.

**Por qué:** es lo que hace cumplible el invariante `Σ pagos == total`. Si el cliente pudiera
insertar en `order_payments`, un error de red a mitad de camino dejaría una orden cobrada de
más o de menos, y ninguna restricción de la base lo impediría.

> **Esto convierte §5.1 en obligatorio, no en preferencia.** El motor de sync **no puede**
> subir estas tablas por CRUD normal — su cola tiene que mapearlas al RPC. Va explícito en
> `electron/sync/agrupar.ts` y es criterio de salida del spike.

#### Los mismos invariantes se validan en local, antes de encolar

`Σ pagos == total` y las transiciones válidas (§5.20) se comprueban **en la transacción local**,
no solo en el RPC. Es la misma función de `@agk/core` de los dos lados.

**Por qué no alcanza con el servidor:** una orden que el servidor va a rechazar por invariante
se encola igual, se reintenta para siempre y nunca llega. Es una venta cobrada que solo existe
en esa PC. Validando antes de encolar, la orden inválida no se crea, y el error aparece en el
mostrador, en el momento, cuando todavía se puede corregir.

#### Buzón de rechazos

Aun así, algo puede terminar rechazado de forma permanente: un bug nuestro, una migración que
endureció una restricción, un dato viejo. Ese elemento **no se reintenta en un bucle ni se
descarta en silencio.** Tras N intentos con error permanente —no de red— pasa a un **buzón de
rechazos**:

- Sale de la cola: deja de bloquear y deja de consumir reintentos.
- **Se conserva entero**, con la carga y la respuesta del servidor.
- Aparece en Ajustes y en la reconciliación diaria (§5.19) con su motivo.
- Se puede reintentar a mano después de corregir la causa.

Descartar es perder una venta sin que nadie se entere. Reintentar para siempre es una cola que
nunca vacía y una reconciliación que nunca cierra. El buzón es lo único que deja el problema
visible y reparable.

##### Y desde F6 tiene pantalla, con dos botones y ninguno más

El motor estaba escrito desde F2 y no había por dónde mirarlo: la reconciliación decía
«Rechazadas: 14» y ahí terminaba. Un número que no se puede abrir no es un diagnóstico. Y como
una sola fila trabada deja el veredicto en «no cuadra» para siempre, el informe deja de
leerse — el aviso que nunca se apaga deja de ser un aviso.

En Ajustes, debajo de la reconciliación, cada elemento muestra **qué es** (una venta, un
producto), **cuál es** y **lo que dijo el servidor, entero y sin traducir**: es un error de
Postgres y es lo único que le sirve a quien tenga que arreglar la causa.

- **Reintentar** no descarta nada. Cierra lo que ya está arriba, reenvía lo que guardó su
  carga —los cuatro RPC son idempotentes por el id del cliente— y lo que siga trabado lo dice
  con lo que contestó el servidor **esta vez**. Lo que no guardó su carga no ofrece el botón:
  un control que no va a funcionar es peor que ninguno.
- **Descartar** da una por perdida, de a una, **con el motivo escrito a mano**. Es la única
  operación del sistema que da una venta por perdida, y el motivo es lo único que la separa de
  un borrado; se exige en la pantalla, en el puente y en el main, porque los tres se pueden
  saltar por separado. No se borra nada: la fila queda con su carga, con el rechazo original y
  además con el motivo del descarte. Que el dueño pueda leer dentro de seis meses por qué
  aquella venta no está es todo el punto.

### 5.12 Anulación, no borrado

Una orden nunca se borra. Se pasa a `cancelled`, con `cancelled_by` y `cancel_reason`, y
queda en `OrderStatusHistory`.

- **Los dos roles pueden anular** (§5.8). Queda `cancelled_by` y la fila en
  `OrderStatusHistory`: quién y cuándo. El motivo es **libre y opcional** (ver abajo).
- Una orden anulada **no cuenta** en `expected_amount` del turno ni en los reportes de ventas.
- Si ya se había cobrado, la anulación genera un `CashMovement` de tipo `payout` con el monto
  devuelto. El dinero que sale de la caja siempre deja rastro.

**Por qué:** sin anulación, el único recurso del dueño ante un error es no hacer nada, y los
números del día quedan mal para siempre. Sin rastro del reembolso, el arqueo no cuadra y
nadie sabe por qué.

**Aterrizó en F4** como `change_order_status`, la quinta puerta a las tablas de dinero (§5.11) —
la misma función avanza y anula, porque la parte difícil (la tabla de transiciones, el rastro, el
bloqueo de la fila) es idéntica y lo único que agrega `cancelled` es la devolución. Tres cosas
que se decidieron ahí y no son obvias:

- **La clave de idempotencia es la fila del rastro.** En un UPDATE no nace ningún id nuevo, así
  que el id que manda el cliente es el de `order_status_history`. Sin eso, un reintento de la
  cola anularía dos veces y devolvería la plata dos veces.
- **Solo se devuelve el EFECTIVO.** Un SINPE devuelto no sale del cajón, y anotarlo
  descuadraría el arqueo por el monto de la devolución.
- **`close_shift` no cambió.** Sigue sumando los pagos en efectivo de todas las órdenes del
  turno, anuladas incluidas — la plata entró de verdad— y el `payout`, que es negativo, la saca.
  Sumar la entrada y restar la salida da el cajón que hay. Excluir la orden *y* anotar el payout
  restaría dos veces. Comprobado contra dev: apertura ₡10 000 + ventas ₡1 000 − movimientos
  ₡1 000 = esperado ₡10 000.

El payout va al turno **abierto hoy**, no al turno en que se cobró: la plata sale del cajón en
el momento de devolverla. Por eso, si hay efectivo que devolver y no hay caja abierta, la
anulación se rechaza con esas palabras — "el dinero que sale de la caja siempre deja rastro" no
admite un caso sin rastro.

#### El motivo dejó de ser una lista cerrada, y dejó de ser obligatorio

Eran seis frases —"se equivocó el pedido", "el cliente se arrepintió"…— y el argumento era el
mismo que el de los descuentos (§5.16): con texto libre, "se equivocó" y "error" son dos cosas
distintas en el reporte de fin de mes.

Lo que ese argumento no miraba es lo que pasa en el mostrador. Quien anula tiene a alguien
enfrente esperando, y ninguna de las seis dice lo que de verdad pasó: se elige la más parecida
y el reporte termina contando frases que nadie eligió por su significado. Un número limpio de
datos sucios.

Ahora es **un renglón de texto y se puede dejar vacío**. Lo que hace auditable una anulación no
es el texto, y eso no cambió:

| | |
|---|---|
| `OrderStatusHistory` | quién la anuló y cuándo |
| `cancelled_by` | desde qué sesión se autorizó la devolución |
| `cash_movements` | la plata que salió del cajón, con su turno |

Eso es lo que la separa de un borrado. Vacío se guarda como `NULL` y no como cadena vacía —dos
valores que significan lo mismo obligan a preguntar por los dos en cada consulta— y el
`cash_movement` **sí** lleva texto siempre: es plata saliendo del cajón y su `reason` es lo que
se lee en el arqueo, así que sin motivo escrito dice qué fue aunque no diga por qué.

**El costo, escrito:** no hay forma de agrupar las anulaciones por causa. El día que ese número
haga falta habrá que leer los textos a mano, o volver a cerrar la lista — y esa vez con las
frases que la gente escribió, que es mejor punto de partida que seis inventadas de antemano.

El descuento manual (§5.16) **sigue con motivo tipificado**: ahí el motivo decide un precio, y
es lo que el dueño audita cuando revisa quién regala plata.

### 5.13 Primer arranque

Instalación nueva = base local vacía. La app **no sirve para nada hasta la primera
sincronización**, y esa primera vez baja el catálogo completo con sus imágenes.

Con la base en el proceso principal (§5.2) hay dos caminos, y se usan los dos:

- **Base semilla en el instalador.** Se empaqueta un archivo SQLite con el catálogo del día
  del build. La app arranca usable aunque no haya red, y la primera sincronización solo trae
  lo que cambió desde entonces. `pos-modern-v2` usa este truco y funciona.
- **Pantalla de sincronización inicial** con progreso real, no un spinner indefinido, para
  cuando la semilla está vieja o falta.

**Nunca se sobrescribe una base existente con la semilla.** Solo se copia si el archivo no
existe. Un instalador que pisa la base del negocio con el catálogo del build borra la
operación del día — y en modo WAL, un archivo que *parece* chico puede tener los datos
recientes en el `-wal`, así que "está vacía" no es criterio para reemplazarla. Si se sospecha
corrupción, se respalda y se avisa; no se borra.

#### La cortina de arranque

Es la splash del demo, entera: las ocho partículas que suben, la onda de encendido, los dos
anillos girando al revés uno del otro, el halo que respira, el logo que entra desenfocado y
después flota, el nombre con el brillo que lo barre, la barra, la versión en la esquina y la
campanada. Mismos tiempos, mismos tamaños, mismas curvas.

Dos diferencias no se ven. **No entra `framer-motion`**: el demo animaba desde JavaScript y por
eso la necesitaba, acá lo hace la hoja de estilos con `@keyframes`, y la lista de dependencias
del §2 no se paga por una intro. Y **ni un color literal**: los verdes del demo son tokens de
este proyecto, así que la cortina cambia con la paleta en vez de quedarse verde cuando alguien
elige carbón. El título con degradado va contra la regla 5 de DESIGN_RULES y está a pedido: es
la intro de marca, y la regla sigue valiendo para el resto de la app.

La campanada se sintetiza con Web Audio, sin archivo de audio: un acorde de Do con ataque lento
—el bloom gradual es lo que evita el susto— y caída larga. **No se espera a que termine**: dura
~2,6 s y la cortina se va antes, así que la cola sigue sonando sobre el login, como en el demo.
Lo que no puede pasar es lo contrario, que el sonido demore la apertura de la caja, y por eso no
es uno de los pasos que la cortina espera. Sin audio, bloqueado por el navegador o roto a mitad
de camino: falla en silencio, y lo fijan cuatro pruebas.

Lo que sí cambió de fondo es **cuánto dura**. El demo la mostraba tres segundos exactos con un
`setTimeout`: tres segundos aunque la app estuviera lista al medio segundo, y pocos el día que
algo tardara. Acá espera tres cosas de verdad —las fuentes, el logo decodificado y que el
proceso principal conteste— y la barra avanza por **pasos terminados, no por reloj**. Es lo
mismo que pide la pantalla de sincronización inicial de más arriba: progreso real, no un
spinner indefinido. Una barra por reloj llega al final y se queda ahí mintiendo justo el día
que algo se colgó.

Con dos límites, y el segundo es el que importa:

- **Un piso de 1 s**, para que no parpadee. Medido en el navegador, el arranque tarda ~800 ms
  con el servidor de desarrollo, así que el piso casi siempre alcanza y no se nota.
- **Un techo de 5 s**, y esto es un POS: si una fuente no resuelve o el proceso principal no
  contesta, **la app abre igual**, con un aviso en la consola diciendo qué faltó. Una cortina
  que espera para siempre es una caja registradora que no vende.

Dos detalles que no se ven y sí importan. La cortina **se traga las teclas** mientras está
puesta (un escucha en fase de captura sobre `window`): el login manda solo al sexto dígito, así
que sin eso alguien que llega y empieza a teclear su PIN antes de ver la pantalla arma un
intento de login a ciegas detrás de la cortina. Y el login **se monta detrás** de ella, no
después: cuando la cortina se va, la pantalla ya está pintada.

Se mira en el banco (`Qué mirar → arranque`), que la vuelve a poner sola en cuanto se va —en la
app de verdad dura menos de lo que uno tarda en mirarla— y tiene un interruptor para simular el
proceso principal colgado.

### 5.14 Diagnóstico

Cuando el dueño llame diciendo "se perdió una orden", hay que poder responder.

- Log rotativo en `userData`, 7 días, con: eventos de sync, errores de cola, cambios de
  estado de orden, deriva de reloj.
- **Botón "Exportar diagnóstico"** en Ajustes: genera un `.zip` con los logs y el estado de la
  cola pendiente. El dueño lo manda por WhatsApp y se lee acá.
- Sin telemetría remota. No hay presupuesto para un servicio de errores, y para una sola PC
  el zip alcanza.

Sin esto, cada incidente se diagnostica pidiéndole al dueño que describa lo que vio.

### 5.15 El dinero es un entero

**Todos los montos se guardan como `integer` de colones enteros.** Ni `numeric`, ni `real`,
ni decimales en ningún lado.

Esto se puede hacer porque el negocio respondió tres cosas: los precios ya incluyen el IVA,
no se cobra servicio, y no se redondea a moneda física. Si la cuenta da 1695, el cliente paga
1695. No queda ninguna operación que produzca fracciones de colón.

**Por qué importa más de lo que parece:** el motor de sync solo ofrece `text`, `integer` y
`real` como tipos locales. `real` es punto flotante de 64 bits — el tipo donde
`0.1 + 0.2 !== 0.3`. Guardar dinero ahí significa que `Σ pagos == total` es una comparación
aproximada y que el arqueo puede fallar por un céntimo fantasma que nadie puede explicar.

Con enteros, esa clase entera de bugs deja de existir. La comparación es exacta.

#### El cálculo completo

```
line_total       = (precio_unitario + Σ deltas_de_variante) × cantidad
subtotal         = Σ line_total
discount_total   = Σ descuentos aplicados
total            = subtotal − discount_total
tax_total        = 0        (el IVA ya viene dentro del precio)
```

Eso es todo. No hay más aritmética de dinero en el proyecto.

`tax_total` se conserva en cero. Cuesta nada y evita migrar el histórico si algún día hace
falta desglosar el impuesto.

#### El único lugar donde aparece una fracción

Un descuento porcentual: 10% de 1695 son 169,5. **Se redondea al colón más cercano al momento
de aplicarlo**, y se guarda ya redondeado. El monto entero es el dato; el porcentaje es solo
cómo lo escribió el cajero.

Nunca se guarda un porcentaje para recalcularlo después. Recalcular es como dos consultas
terminan discrepando.

### 5.16 Descuentos y promociones

Dos piezas, en dos fases. **La segunda se construye encima de la primera sin migrar datos.**

1. **Descuento manual** (F4) — el cajero aplica, con motivo tipificado. Cualquiera de los dos
   roles puede hacerlo; queda registrado quién.
2. **Motor de promociones** (F5) — reglas que el dueño configura una vez y se aplican solas.

El orden importa: con la pieza 1 el negocio ya puede operar y hacer sus 2x1 a mano. La
pieza 2 le quita el trabajo manual, pero **escribe en la misma tabla**, así que no hay
rehacer nada.

#### Pieza 1 — Descuento manual, con motivo tipificado

```
OrderDiscount   id, order_id, order_item_id?, kind, value, reason, amount, applied_by
```

- `order_item_id` nulo → el descuento es de la orden entera; con valor → es de esa línea.
- `kind`: `'amount'` | `'percent'` — cómo lo escribió el cajero.
- `amount`: **el monto resuelto en colones enteros**, siempre. Los reportes suman esta
  columna sin recalcular nada.
- `reason`: `'2x1'` | `'promo'` | `'cortesia'` | `'ajuste'`.
- `applied_by`: quién lo aplicó. **Los dos roles pueden aplicar descuentos**; la trazabilidad
  reemplaza al permiso. Si algún día hace falta un tope para `employee`, esta columna ya está.
- `promotion_id?`: nulo si lo aplicó una persona; con valor si lo generó el motor.

Invariante: `discount_total == Σ OrderDiscount.amount`.

**Qué se gana:** al final del mes el dueño puede preguntar "¿cuánto regalé en 2x1?" y hay
respuesta. Con un total bajado a mano, no la hay.

#### Pieza 2 — Motor de promociones

**Lista cerrada de tipos, no motor de reglas genérico.**

```ts
type Promotion = {
  id: string
  name: string            // lo que ve el cajero: "2x1 en batidos"
  active: boolean
  startsAt?: string       // vigencia
  endsAt?: string
  daysOfWeek?: number[]   // "solo martes"
  startTime?: string      // "solo de 2 a 5"
  endTime?: string
  priority: number        // orden de evaluación
  stackable: boolean      // ¿combina con otras?
  rule: PromotionRule
}

type PromotionRule =
  | { kind: 'buy_x_get_y'; productIds: string[]; buyQty: number; freeQty: number }
  | { kind: 'percent_off'; scope: Scope; percent: number }
  | { kind: 'amount_off';  scope: Scope; amount: number }
  | { kind: 'combo_price'; productIds: string[]; price: number }

type Scope =
  | { on: 'order' }
  | { on: 'products';   ids: string[] }
  | { on: 'categories'; ids: string[] }
```

Cuatro tipos cubren 2x1, 3x2, "20% en bebidas los martes", "¢500 menos en compras sobre
¢5000" y los combos. Cuando aparezca un quinto caso real, se agrega una variante a la unión y
el compilador señala cada lugar que hay que tocar.

El evaluador es **una función pura** en `@agk/core/promotions/`:

```ts
applyPromotions(cart, promotions, now): OrderDiscount[]
```

Sin React, sin red, sin base de datos. Corre offline como todo lo demás y se prueba con
`expect`.

#### Por qué no un motor de reglas genérico

Existen y funcionan: `json-rules-engine`, `json-logic-js` (reglas serializables que se
evalúan igual en JS y en Postgres), CEL. Todas corren offline. Ninguna es mala.

No se usan por tres razones:

1. **El dueño no va a escribir JSON.** Necesita una pantalla, y una pantalla solo puede
   ofrecer lo que sabe dibujar — o sea, una lista cerrada de tipos. El motor genérico
   quedaría abajo agregando indirección sin agregar poder real.
2. **"¿Por qué esta orden tiene ¢500 menos?"** Con cuatro tipos, se responde leyendo el
   `reason` y la promo. Con condiciones arbitrarias, se depura un árbol.
3. **Un espacio de reglas arbitrario no se puede probar.** Cuatro tipos sí: son finitos, y
   cada uno entra a la suite (`TESTING.md` §5).

Cuándo sí valdría: si el dueño necesitara inventar combinaciones nuevas sin pedirle nada a un
dev. Para un restaurante con 2x1 ocasionales, no es el caso.

Los servicios de promociones tipo Talon.One o Voucherify quedan descartados de entrada: son
en línea, y acá el motor tiene que funcionar sin internet.

#### Qué se regala en un 2x1

**La unidad más barata, completa con sus variantes.**

Un batido cuesta ¢1600 y la variante "grande" suma ¢300. Si el cliente lleva dos grandes
(¢1900 cada uno), paga ¢1900 — no ¢2200.

La alternativa era regalar solo el precio base (¢1600) y cobrarle los ¢300 de la variante del
batido "gratis". Se descartó porque obliga al cajero a explicar en el mostrador por qué lo
gratis cuesta ¢300. **La regla es la que el cliente ya entiende por "lleve dos, pague uno".**

#### Tres reglas que hacen que el motor no dé sorpresas

- **Evaluación determinista.** Se ordena por `priority`, luego por `id`. El mismo carrito
  produce siempre el mismo resultado — si no, dos cajeros ven totales distintos por el mismo
  pedido.
- **Se guarda el monto resuelto, nunca la regla.** Si mañana el dueño edita o borra la promo,
  las órdenes viejas conservan sus números reales. Recalcular el histórico contra reglas de
  hoy es cómo se falsifican los reportes sin querer.
- **El total nunca baja de cero**, sin importar cuántas promos se apilen.

Manual y automático conviven: el motor propone, el cajero puede sumar un descuento a mano
encima. Los dos terminan como filas de `OrderDiscount`.

#### Cómo aterrizó el motor (F5)

Cuatro cosas que el plan no decía y que salieron de escribirlo.

**Al contrato congelado le faltaba una cosa: el id de la línea.** `ResolvedDiscount.orderItemId`
existe para decir de qué línea es el descuento, y `PromotionCartLine` no traía ninguno — o sea
que no había forma de llenarlo. Un 2x1 que sale como descuento de la orden entera cuadra igual
en el total y deja sin respuesta la pregunta que este mismo apartado dice que hay que poder
contestar: *"¿cuánto regalé en 2x1, y de qué?"*. Se agregó `id` a `PromotionCartLine`, que
además es el desempate que hace determinista la elección de la unidad que se regala cuando dos
valen lo mismo.

**`stackable` se define en una frase: una promo no apilable no convive con ninguna otra.** En
la práctica, recorriendo en orden de `priority`: la primera que descuenta algo y no es apilable,
si todavía no se aplicó nada, se aplica sola y termina la evaluación; si ya se aplicó algo, se
saltea —no combina—; las apilables se van sumando. Así `priority` significa lo que parece: la
que va primero es la que manda.

**Cuando las promos suman más que la cuenta se recorta el MONTO, no se tira la fila.** El total
no puede ser negativo, pero `discount_total == Σ OrderDiscount.amount` es un invariante de la
lista corta, y una fila descartada lo rompe. Se recorta desde la última —la de menor prioridad,
la que el dueño puso después— hasta que entre. Y hay un segundo recorte en el carrito, con otro
tope: lo que las promos pueden ocupar es lo que sobra **después de los descuentos manuales**,
que el evaluador no ve. Sin él, una cortesía del 100% más un 2x1 hacía que `orderTotals` cortara
con una excepción, con la orden ya armada.

**Una franja horaria al revés cruza la medianoche.** De 22:00 a 02:00 se lee como "desde las
diez de la noche **o** hasta las dos". Con la comparación ingenua esa franja no aplicaría nunca,
y una promo que no se activa jamás es la clase de falla que nadie reporta: se supone que no
había clientes.

Y la pantalla del dueño (`features/products/`, adentro de Productos porque **una promo es una
regla sobre el catálogo**) tiene una sola cosa arriba de todo: **la promo, leída**. "Lleve 2,
pague 1 en Batido verde". Se rearma con cada toque, y no es decoración — configurar una promo
es lo único de toda la app donde alguien puede equivocarse *sin enterarse nunca*: un producto
con el precio mal se ve al cobrarlo, un 2x1 con el producto equivocado regala plata en silencio
hasta que alguien cuadre el mes.

#### El cuarto cable sin interruptor, y dos promos que fallaban calladas

Las promociones tenían el mismo problema que las tres columnas del §5.23: **`starts_at` y
`ends_at` existían en la tabla, el evaluador las respetaba y la lista sabía imprimirlas — y
ninguna pantalla las llenaba.** Una promo de temporada había que acordarse de apagarla a mano.
Ahora se eligen dos días en el formulario, y "Sin fechas, la promoción no se vence" lo dice
antes de preguntarlo.

**Una fecha se guarda como un instante, y ahí hay seis horas escondidas.** El calendario
devuelve `'2026-09-30'` y `estaVigente` compara instantes: guardar el texto tal cual lo deja en
medianoche **UTC**, o sea las 6 de la tarde del 29 en Bagaces. Una promo "hasta el 30" se
apagaría media tarde antes, y una "desde el 10" arrancaría la tarde del 9 — sin un solo error a
la vista. `arranqueDelDia` y `cierreDelDia` (`@agk/core/time`, junto al resto de la zona horaria
del negocio) son la conversión; la de fin agarra el **último milisegundo** del día, porque
`estaVigente` compara con `t > hasta` y el límite está incluido.

Y `diaCalendarioDe` es la vuelta, que hace falta para **leer** lo guardado: el cierre del 30 de
setiembre en Bagaces cae el 1 de octubre en UTC, así que recortar el ISO con `slice(0, 10)`
—que es lo que hacía la lista— diría "hasta el 1 de octubre" sobre una promo que se apaga el 30.
Es el mismo día del calendario en la zona del negocio, y **no** el día de negocio con su corte
de las 05:00: una venta de la 1 de la mañana pertenece al día anterior porque así cuadra la
caja, pero una promo "hasta el 30" que siguiera aplicando a la 1 del 31 sería un descuento
fuera de fecha.

**Dos promos que no fallan: no descuentan, calladas.**

- **La que nombra algo que ya no está.** Un 2x1 sobre un producto eliminado no da error: no
  aplica. Y como una promo se configura una vez y no se vuelve a mirar, se descubre cuando un
  cliente reclama su 2x1 en el mostrador. La lista ahora lo avisa en la fila. ("Agotado hoy" no
  cuenta: eso se arregla solo mañana.)
- **La vigencia vacía.** Las dos horas iguales ya se frenaban; las dos fechas al revés no. Son
  el mismo error y se ven igual desde afuera: una promo encendida que no descuenta nunca.

Y la lista dejaba de decir dos cosas más. **Con las dos fechas puestas solo imprimía la de fin**
—"del 10 al 30" se leía "hasta el 30"—, y **cuando la consulta fallaba dibujaba la lista
vacía**: "No hay ninguna promoción" es una frase que *afirma* algo del negocio, y quien la lee
va a configurar de nuevo el 2x1 que ya existía.

Del lado visual, tres cosas concretas: la promo leída pasó a ser **una ficha con las dos
mitades** —qué le hace a la cuenta y cuándo—, lo elegido **se ve elegido** (los días, el
alcance, las pastillas: un borde de acento en vez de un fondo un punto más claro que había que
contar para encontrar), y los títulos de sección dejaron de estar **en versalitas espaciadas**,
que es uno de los 18 patrones que `DESIGN_RULES` prohíbe y estaba ahí desde el primer día.
Además el botón de encender ya no copia el estado en su relleno: la etiqueta de al lado ya lo
dice, y repetirlo hacía que "Apagar" se viera encendido — lo contrario de lo que pasa al
tocarlo. Y **por qué no hay un botón de borrar está escrito donde se lo busca**: al pie de la
lista, no solo en el código.

### 5.17 Idempotencia universal

**Toda escritura que sale de esta app lleva una clave de idempotencia.** No solo las órdenes:
también el cambio de estado, la apertura y el cierre de caja, los movimientos, los descuentos.

El contrato se define una vez en `@agk/core` y no admite excepciones:

- La clave la **genera el cliente** antes de guardar en local, y no cambia entre reintentos.
- **En un INSERT, la clave es el propio `id`** (UUID v7 del cliente). No se agrega una segunda
  columna para decir lo mismo.
- **Un UPDATE sí necesita clave propia** —no trae id nuevo—: el cierre de turno y la adopción
  de huérfanas van como filas de `SyncOperation` (§7).
- El servidor tiene un índice único sobre la clave, sea el `id` o el de la operación.
- Si la operación ya existe, el RPC **devuelve la existente con `alreadyExisted: true`**. No
  lanza error.
- El cliente trata `alreadyExisted` como éxito y marca el elemento de la cola como enviado.

Ese último punto es el que la mayoría olvida. Si el servidor responde "ya existe" con un error
de clave duplicada, el cliente reintenta para siempre y la cola se traba.

#### Las cuatro formas de duplicar una venta

| Causa | Qué la evita |
|---|---|
| La respuesta se pierde y el cliente reintenta | La clave de idempotencia |
| La app muere entre el commit del servidor y marcar la cola | La clave de idempotencia |
| **Doble toque en el botón de cobrar** | El `id` se asigna **al abrir el carrito**, no al cobrar; el botón se bloquea al enviar |
| Dos dispositivos con el mismo consecutivo | Prefijo por dispositivo, asignado en la instalación |

**La del doble toque es la más frecuente en la vida real** y la única que no se arregla del
lado del servidor. Por eso el `id` de la orden nace con el carrito.

#### El consecutivo lo asigna el cliente, no el servidor

`Order.number` es lo que el cajero le canta al cliente: **«orden 42»**. **Tiene que existir en
el instante del cobro, con o sin internet.** Un número que llega cuando el servidor responde no
sirve para llamar a alguien que está esperando en el mostrador.

> **Era `K1-042` y se decía mal.** Ese formato estaba pensado para el papel: el prefijo hacía
> único el número entre máquinas y los ceros alineaban la columna. Las dos cosas son ciertas y
> ninguna importa en el mostrador, que es donde el número se **usa** — alguien lo grita por
> encima del ruido y alguien más lo tiene que reconocer. «Ka uno cero cuarenta y dos» son seis
> sílabas de las que cinco no distinguen nada. Desde F6 `numeroVisible` devuelve el
> consecutivo pelado y la palabra «Orden» la pone quien lo dibuja: la pantalla en su fila, el
> ticket centrado arriba.
>
> **Lo que cuesta, dicho claro:** con una segunda caja, `K1` y `K2` sacan cada una su «orden 1»
> el mismo día. Hoy hay una sola máquina y el prefijo no distinguía nada; el día que haya dos,
> `numeroVisible` es el único lugar que hay que tocar — y por eso sigue recibiendo el
> `deviceId` que hoy no usa. Los tickets ya impresos guardan su número viejo dentro de
> `ticket_document` y se reimprimen tal cual: ése fue su número.

Por eso se asigna **local, dentro de la misma transacción** que crea la orden: se toma el
último `seq` del dispositivo para ese `business_day` y se suma uno. SQLite serializa las
escrituras, así que dos toques simultáneos no pueden sacar el mismo número.

La unicidad global la da el **prefijo de dispositivo**, que se decide al instalar y no cambia.
`(device_id, business_day, seq)` es único en el servidor por índice. Dos PCs nunca colisionan
porque nunca comparten prefijo — no porque un candado las coordine.

> **El servidor no renumera nada.** Si recibe una orden con un número que ya existe para ese
> mismo `(device_id, business_day, seq)`, es un reenvío: aplica idempotencia y devuelve la
> existente. Renumerar significaría que el ticket impreso y la orden en la base dicen cosas
> distintas.

Un `pg_advisory_xact_lock` sería necesario solo si dos dispositivos compartieran prefijo, y eso
está prohibido por construcción. Se elimina: es complejidad que no protege de nada.

> **El demo ya había chocado con esto**, y lo resolvió al revés: una tabla `order_number_blocks`
> donde el servidor reservaba tramos de números por dispositivo para poder numerar sin internet.
> Funciona, pero obliga a pedir tramos por adelantado, a manejar que se agoten a mitad de un
> corte largo, y a decidir qué hacer con los números reservados que nunca se usaron.
> Con prefijo por dispositivo esa tabla no hace falta: el rango de cada PC es infinito y suyo.
> Sirve como confirmación de que el problema es real —lo vivieron— y de que esta solución tiene
> menos piezas móviles.

### 5.18 Durabilidad y respaldo

Con la base en el proceso principal (§5.2), esto se puede decidir:

- **`journal_mode = WAL`** — lecturas concurrentes sin bloquear escrituras.
- **`synchronous = FULL`** — cada commit llega al disco antes de confirmarse. Es más lento que
  `NORMAL`, y en un POS que hace decenas de escrituras por hora esa diferencia no se percibe.
  Lo que sí se percibe es perder las últimas tres ventas en un apagón.
- **`foreign_keys = ON`**.
- **Una transacción local por agregado.** Orden, líneas, pagos y descuentos entran juntos o no
  entra ninguno. La atomicidad de §5.1 aplica en local igual que en el servidor.

**Respaldo automático:** una copia cada noche a `userData/backups/`, se conservan siete, y se
copia una a la carpeta de OneDrive del negocio. Es una copia consistente en caliente, sin
detener la app.

Se hace con **`VACUUM INTO` y no con `db.backup()`**: `backup()` es de better-sqlite3 y el SDK
de PowerSync no lo expone, mientras que `VACUUM INTO` es una sola sentencia de SQLite que
escribe una copia consistente sin detener la base — y además sale compactada. Verificado a
través del SDK, y con el motor **conectado**, que es la condición real de la PC del negocio.

**Y "cada noche" no es un temporizador a las 3 am.** A esa hora la máquina está apagada, y un
`setTimeout` a un instante que nunca llega no falla: simplemente no pasa, y nadie se entera
hasta que hace falta un respaldo que no existe. En vez del instante se vigila la **condición**
—"el día de negocio de ahora no es el del último respaldo"—, que se cumple sola la primera vez
que la PC se enciende en un día nuevo, sin importar cuántos días estuvo apagada. Vive en
`electron/sync/trabajoDiario.ts`, y dispara también la reconciliación (§5.19) del día que
acaba de cerrar.

**Por qué la copia fuera de la máquina:** Supabase respalda el servidor, pero solo tiene lo que
ya se sincronizó. Si el disco muere con la cola llena, esas ventas solo existen en ese disco.

### 5.19 Reconciliación diaria

**La pieza que casi nadie construye, y la que responde la pregunta que importa.**

Todas las decisiones anteriores buscan que no se pierda una venta. Ninguna *demuestra* que no
se perdió. La reconciliación sí:

Una vez al día —la dispara el mismo reloj del respaldo (§5.18), sobre el día que acaba de
cerrar— y a pedido desde Ajustes, se comparan local y servidor para el día de negocio:

```
cantidad de órdenes    local == servidor
suma de totales        local == servidor
cantidad de pagos      local == servidor
elementos en cola      0
buzón de rechazos      vacío        (§5.11)
órdenes sin turno      0            (§5.6)
```

Si cuadra, un visto. Si no cuadra, **la app dice exactamente cuáles órdenes faltan**, por `id`,
y ofrece reenviarlas.

Sin esto, la respuesta a "¿estás seguro de que no se perdió nada?" es "creemos que no". Con
esto es "sí, y acá está la comparación". Es la diferencia entre un POS que inspira confianza y
uno que no.

### 5.20 Transiciones de orden

Los estados no se asignan, se **transicionan**. Una tabla de transiciones válidas en
`@agk/core`, y la misma regla replicada como restricción en el servidor:

```
pending, preparing, ready, delivered  →  cualquiera de los otros tres, o cancelled
cancelled                             →  (ninguno)
```

`canTransition(from, to, role)` es la única puerta. Sin esto, un evento de sync fuera de orden
puede revivir una orden anulada, y nadie entiende por qué reapareció en el tablero.

Cinco estados no justifican una librería de máquinas de estado: una tabla tipada y una
función pura alcanzan, y se prueban con `expect`.

#### Los cuatro estados vivos se mueven libremente. Eso también llegó después

Hasta F6 esto era un camino de una sola mano — `pending → preparing → ready → delivered`, sin
vuelta atrás — con el argumento de que los estados cuentan lo que pasó y lo que pasó no se
deshace.

Usándolo se ve el problema. Quien toca "Empezar" en la orden equivocada —dos tarjetas
seguidas, un mostrador lleno— **no tenía ninguna forma de arreglarlo**: la orden quedaba en
preparación para siempre, o había que anularla, o sea contarla como pérdida y devolver la
plata por un toque de más. El tablero empujaba a mentir el rastro o a mentir la caja.

Moverse entre los cuatro no cuesta nada: son estados **de cocina, no de dinero**. Nadie cobra
ni devuelve por pasar de "lista" a "en preparación", y el historial guarda las dos vueltas —
más honesto que un camino perfecto que nadie pudo corregir. Saltarse pasos también es legal, y
tiene su caso: la cuenta que se cobra con tres rondas todavía en `pending` se entregó de una
vez cuando el cliente se levantó.

**`cancelled` sigue siendo el final**, y no es una inconsistencia:

- **anular mueve plata.** Sale un `payout` del cajón (§5.12), y volver atrás tendría que
  volver a cobrar — una operación que no existe y que ninguna pantalla debería poder hacer de
  un toque.
- **es lo único que esta tabla tiene que hacer imposible.** El caso para el que se escribió es
  exactamente ese: un `preparing` emitido antes de la anulación que llega después.

O sea que se abre el movimiento sin consecuencias y sigue cerrado con llave lo que las tiene.

El botón de la tarjeta ofrece **un solo destino**, el del camino normal, porque un botón no
puede ofrecer cuatro. Ese camino se escribe aparte, en `tablero.ts`, y **no es una segunda
copia de la tabla**: cada paso que ofrece pasa antes por `canTransition`, y lo fija un test.
Lo demás —volver atrás, saltar— se hace arrastrando.

#### `delivered` llegó después, y arregló un error que el tablero empujaba

Hasta F6 había cuatro estados, y `ready` era el final del camino bueno. Eso dejaba una orden
lista en el tablero **para siempre**: la única forma de sacarla de la vista era anularla — o
sea, contarla como una pérdida y devolver la plata. Es exactamente el error que §5.12 existe
para evitar, y la pantalla lo estaba pidiendo.

`ready` dice "la cocina terminó"; `delivered` dice "el cliente se la llevó". Son dos hechos
distintos y el segundo no tenía dónde escribirse.

**Se puede anular una entregada.** Se descubre después: la comida salió mal, el cliente
vuelve. Prohibirlo dejaría ese error sin ninguna salida contable.

**No tocó ningún reporte.** Los cinco filtran por `status <> 'cancelled'`, nunca por
`= 'ready'`; `close_shift` ni siquiera mira el estado y `settle_order` solo bloquea las
anuladas. Una orden entregada sigue contando como vendida, que es lo que es.

#### Y el tablero es un kanban de cinco columnas

`TableroDeOrdenes` era una lista ordenada, con un argumento escrito para que lo fuera: con
treinta órdenes en el día, tres columnas dejan dos casi vacías y una llena, y en un monitor de
mostrador cada columna queda del ancho de un dedo.

El argumento sigue siendo cierto; lo que cambió es que ahora hay con qué. Las columnas **hacen
scroll por dentro** —así la llena no estira el tablero ni empuja a las demás fuera de la
pantalla— y las cinco entran en **cuatro huecos**: pendiente, en preparación y lista se llevan
uno cada una, y entregada y anulada comparten el cuarto, una encima de la otra. Son las dos que
solo acumulan; darle una franja entera a cada una era gastar la mitad del tablero en lo que ya
está resuelto.

| | |
|---|---|
| **Dos caminos** | El botón manda al paso siguiente del camino normal —el 90 % de los movimientos— y arrastrar lleva a cualquier columna, incluso hacia atrás. Los dos preguntan quién la movió: un camino que no preguntara sería el que todos usan para saltarse la pregunta |
| **A anuladas también se arrastra** | Antes era la única columna que no recibía: anular mueve plata y un gesto de un dedo puede hacerse sin querer. Lo que ese argumento no miraba es que soltar ahí **no anula** — abre el diálogo del motivo y después el de quién lo hizo, con lo que va a pasar escrito arriba. Y una columna que se ve pero no recibe enseña a desconfiar del gesto entero, que sí se paga en las otras cuatro |
| **Sin librería de drag & drop** | `DESIGN_RULES` no admite librerías de animación y `check-shells` rechaza `position: fixed` en una vista, que es como casi todas sacan la tarjeta del flujo. Quedaron eventos de puntero, un umbral de 8 px y cuatro comparaciones contra el rectángulo de cada columna |
| **Se arrastra un fantasma** | La tarjeta vive dentro de una columna con `overflow`, así que moverla la recortaría contra su propio borde. La copia se dibuja en la raíz del tablero, posicionada contra él y no contra la ventana |

**Lo que se abre, se abre en un diálogo.** La primera versión desplegaba el ticket y el
recorrido *adentro* de la tarjeta, y en una columna que mide un cuarto del tablero eso se veía
mal de tres formas: el ticket —48 columnas de monoespaciada— traía su propia barra horizontal,
el recorrido cortaba los nombres en "Ja…", y los botones quedaban debajo del borde de la
columna, **así que anular no se podía**. La tarjeta se quedó con lo que se mira de lejos y todo
lo demás vive en diálogos, que los dibuja el tablero: abiertos desde una tarjeta quedarían
recortados contra su propia columna.

Y **anular está en la tarjeta**, no escondido detrás de "Ver": es la salida de un error, y los
errores se descubren mirando el tablero. Va en fantasma y no en rojo —cinco botones de peligro
en una columna hacen que el tablero se lea como una alarma—; el rojo aparece en el diálogo, que
es donde se decide.

### 5.21 El catálogo y sus fotos

El catálogo **sí** se escribe por CRUD normal: `categories` y `products` tienen policies de
insert y de update, así que no hay RPC que valide del otro lado. Lo único que hay entre un
formulario mal llenado y la base son los schemas de `@agk/core/schemas/catalogo` y los CHECK de
la migración `el_catalogo_y_sus_fotos`. Los dos dicen lo mismo a propósito, y gana el CHECK:
es el que no se puede saltar.

Esos CHECK faltaban. Todas las tablas de dinero recibieron el suyo en F1 y **la tabla donde
nace el precio se quedó sin ninguno**: un producto con precio −1500 entraba sin protestar, y de
ahí salía a `unit_price`, a `line_total` y al total de la orden.

**Nada se borra, y son tres estados distintos:**

| | Qué significa | Cada cuánto |
|---|---|---|
| `is_available` | Se acabó hoy | Varias veces por semana, desde la lista |
| `is_active` | El dueño lo retiró del menú | Rara vez |
| `deleted_at` | Se borró | Rara vez, y se restaura desde la papelera |

Las dos últimas **se escriben siempre juntas**, en el mismo UPDATE. Por separado existirían
filas activas pero borradas, y cada pantalla resolvería a mano cuál gana.

Y no hay DELETE en ninguna parte. **Ninguna tabla de `public` tiene policy de borrado**, y eso
no produce un error sino un silencio: PostgREST responde `204` a un DELETE que RLS filtró sin
borrar nada. La fila desaparecía de la réplica, el conector daba la transacción por buena, y en
la siguiente sincronización el producto volvía a bajar — reaparecía solo, sin una línea en el
log. `agrupar.ts` ya no lo deja salir.

**Las fotos.** Un bucket privado `menu`, 2 MB, solo `image/webp`. La columna `image_url` guarda
**la llave del objeto** (`products/<uuid>.webp`), no una URL: el bucket es privado y una URL
firmada vence, así que una guardada en la base viajaría vencida a las otras PC.

Tres decisiones que se sostienen entre sí:

- **Una llave nueva por cada foto**, aunque sea del mismo producto. Reusar la del producto sería
  más ordenado y rompería el offline: las otras PC ya tienen esa llave bajada y se quedarían con
  la foto vieja para siempre. Una llave nueva es una columna que cambia, y una columna que
  cambia sí viaja por el motor de sync.
- **Se sube antes de escribir la fila.** Al revés, una subida que falla deja un producto
  apuntando a una foto que no existe, y eso se ve en la pantalla de todo el mundo. Así, lo peor
  que queda es un objeto sin dueño.
- **Subir necesita internet; ver, nunca.** El proceso principal baja lo que falte a
  `userData/fotos` en cuanto hay red, y la interfaz las pide por un esquema propio,
  `agk-img://fotos/<archivo>`. `file://` no entra en la CSP —con razón—, y un `data:` por foto
  metería 40 KB de base64 en cada tarjeta.

El recorte pasa en el renderer, con `<canvas>`: el navegador ya sabe decodificar lo que salga de
un teléfono y encodar webp, y hacerlo en el main significaría meter una librería de imágenes al
instalador. Lo que cruza el IPC son los ~30 KB del resultado, siempre cuadrado y de 512 píxeles
— dejar que cada foto traiga su proporción es lo que produce una cuadrícula desalineada.

**Y se baja la calidad por escalones hasta que entre en 60 KB**, con un piso de 0.5. Una sola
pasada a calidad fija no dice nada sobre el peso: una foto con mucho detalle sale tres veces más
pesada que una con fondo liso, con el mismo tamaño. Es el mismo patrón que el sistema de rifas
del mismo dueño, y por la misma razón: allá el piso protege que el monto del comprobante siga
siendo legible, acá que el plato siga siendo reconocible.

#### La recolección: sacar del bucket lo que ya no usa nadie

La primera versión no borraba ninguna foto —por analogía con las tablas de dinero, "la ausencia
de la policy ES la regla"— y la analogía estaba mal. El plan de Supabase da poco almacenamiento,
y cambiarle la foto a un producto no puede dejar la anterior ocupando espacio para siempre. Lo
que se pierde en cada caso tampoco se parece:

| | Qué se pierde |
|---|---|
| Una fila de dinero borrada | Una venta que ya no existe en ningún lado |
| Una foto borrada | Hay que volver a subirla |

**Pero no se borra a ciegas.** El cliente no manda un DELETE porque cambió una foto: pide la
lista del bucket, le pregunta **al servidor** qué `image_url` existen, y borra lo que no aparece
en ninguna. Esa vuelta de más es lo que lo hace seguro con el offline: si se borrara la llave
vieja en el momento del cambio y el UPDATE de la fila se quedara en la cola —o terminara en el
buzón—, el servidor seguiría apuntando a un objeto que ya no existe y la foto desaparecería en
**todas** las PC. Preguntando primero, mientras la fila diga la llave vieja, la llave vieja se
queda.

Y de paso limpia lo que un borrado inmediato nunca vería: la foto que alguien subió y después
canceló el formulario.

Dos frenos más, los dos por la misma razón —una recolección equivocada borra el menú entero—:

- **Falla cerrada.** Si no se pudo preguntar qué está en uso, no sobra ninguna. No saber no es
  lo mismo que "no la usa nadie".
- **Una hora de gracia.** Entre el POST a Storage y el UPDATE de la fila pasan segundos, y en el
  medio la foto recién subida se vería huérfana.

Corre en el trabajo de cada día (§5.18) y treinta segundos después de que alguien toque una
foto — ese retraso es para que la cola alcance a subir la fila; si no alcanzó porque no había
red, la recoge la próxima vez.

#### La tercera pasada: la papelera, los filtros y la pregunta antes de eliminar

Cuatro cosas de la pantalla de Productos que solo se ven usándola con el menú de verdad
cargado, y las cuatro estaban en el mismo renglón de la pantalla.

**"Ver lo eliminado" era una casilla al lado del buscador.** Prendía filas tachadas EN MEDIO de
la lista del día a día, y ocupaba el sitio donde se busca lo que sí se vende. Son dos trabajos
distintos —en el catálogo se busca algo para venderlo o corregirlo; en la papelera se busca algo
para traerlo de vuelta— y mezclados el primero paga el precio. Ahora es **un basurero arriba,
con la cuenta al lado**, y lo eliminado tiene su propia pantalla: categorías y productos, cada
uno diciendo de dónde salió.

Ahí aparece el caso que la casilla nunca supo decir: **un producto eliminado cuya categoría
también lo está**. Restaurarlo no lo devuelve al menú —su categoría sigue afuera— y sin decirlo
el botón parece no hacer nada. La papelera lo marca en el tono de un aviso.

**El orden en el menú se escribía a mano, al crear cada categoría.** Un campo que pedía un
número para contestar una pregunta que nadie se estaba haciendo: quien crea "Postres" quiere
crear Postres, no decidir si va cuarta o quinta. El formulario de categoría quedó en **un solo
campo**, `sort_order` se llena solo —al final, `siguienteOrden`— y en su lugar la lista tiene
**dos filtros**: *Ordenar* (como en el menú, A–Z, Z–A, del más barato, del más caro) y *Mostrar*
(todo, lo que se vende hoy, **lo que se acabó** — que es la lista que revisa el empleado al
abrir).

**Lo que cuesta, dicho:** `categories.sort_order` sigue mandando en las pestañas del mostrador,
y ahora es el orden de creación. **Mover una categoría dentro del menú ya no se puede desde
ninguna pantalla.** Es la decisión que se tomó a cambio del paso que se ahorra cada vez que se
crea una; si algún día hace falta, vuelve como un par de flechas en la fila de la categoría y no
como un número en un formulario.

Dos detalles del orden que no son cosmética:

- **Se compara con `localeCompare('es')`.** Con el orden de los códigos, 'Ñoquis' cae después de
  'Pollo' —la Ñ vive detrás de la Z en Unicode— y 'Ávila' termina al final de la lista. Es justo
  el error que un orden alfabético existe para no cometer.
- **Por precio se desempata por nombre.** Sin eso, dos productos del mismo precio se cruzan de
  lugar cada vez que la réplica emite y la lista parpadea sola mientras alguien la mira.

Y **una categoría vacía se sigue viendo cuando no hay filtro** —esconderla dejaría a quien acaba
de crearla mirando una pantalla donde no pasó nada— pero desaparece en cuanto hay uno puesto:
once encabezados que dicen "ninguno" son once renglones de ruido entre los tres resultados que se
estaban buscando. La cuenta del encabezado, en cambio, **nunca se filtra**: con "lo que se acabó"
puesto, un "0 en el menú de 0" sería una categoría que parece vacía y no lo está.

**"Eliminar" escribía en el momento.** En una lista densa donde "Editar" y "Eliminar" están
pegados y todo se toca con el dedo, eso es un producto que desaparece del mostrador sin que nadie
se entere: el catálogo se mira una vez al mes y el faltante se descubre cobrando. Ahora pregunta,
con el mismo `Confirmacion` que ya usan la orden y el descuento, y la pregunta trae **el número
que decide**: cuántos productos se lleva puestos la categoría. El rojo se mudó al botón del
diálogo — en la lista sigue sin haberlo, porque ahí el rojo significa una sola cosa: "esto no se
está vendiendo".

El diálogo de esta vista es el primero que vive en una pantalla larga, y por eso su panel es
`sticky`: el velo cubre el catálogo entero, pero centrar el panel en el alto TOTAL lo dejaría
fuera de la vista justo al tocar "Eliminar" en la última fila. Sin `position: fixed`, que en una
vista lo rechaza `check-shells`.

### 5.22 El cobro, el vuelto y las variantes

Tres cosas que estaban mal pensadas en la primera versión de Tomar Orden y se rehicieron
después de una prueba de mostrador de dos minutos. Vale escribirlas porque las tres son de la
misma familia: **el modelo estaba bien y la pantalla lo exponía crudo**.

**El efectivo se comporta distinto de todo lo demás.** Con un billete, el número que entra no es
el número que se cobra: quien paga entrega ₡5 000 por una cuenta de ₡4 950 y se lleva ₡50. La
pantalla anotaba el billete entero como pago, la resta daba −50, decía *"se pasó"* y apagaba el
botón de cobrar — una venta de todos los días que el sistema no dejaba hacer. Ahora el campo
pregunta **con cuánto paga**: la orden recibe lo que le tocaba (`loQueSeAplica`) y el resto se
muestra como **vuelto**.

`order_payments.amount` guarda **lo aplicado**, no lo entregado, y no hay columna de vuelto. El
cajón termina con lo aplicado —entró el billete, salió el vuelto— y es exactamente lo que suma
`close_shift`. Guardar el billete haría que el arqueo esperara ₡50 que ya no están, y la caja no
cuadraría **todas las noches** por el vuelto de cada venta. El vuelto no es un dato que se
pierda: es uno que se deduce, y lo que hace falta de él pasa en el mostrador, no en el libro de
ventas.

**SINPE y tarjeta no tienen campo de monto.** El SINPE lo hace el cliente desde su teléfono y la
tarjeta la pasa el empleado en el datáfono, los dos por el monto exacto: no existe el "pago de
más" ahí, así que teclearlo solo agrega una forma de equivocarse. Un toque y cubren lo que
falte. Para dividir —"mil en efectivo y el resto por SINPE"— se anota primero el efectivo, que
es la parte que puede ser cualquier número.

**El descuento pedía cuatro decisiones para hacer un 2x1**: tipo, valor, motivo y sobre qué — y
el valor había que sacarlo a mano, el precio de la unidad por cuántos pares hay en la línea. Una
cuenta mental con gente esperando es una cuenta que sale mal. Ahora cada botón es un descuento
entero **con su monto ya calculado escrito encima**, y el motivo sale del botón en vez de un
desplegable que se queda en la primera opción todo el día: tocar "Cortesía" ya dice que fue una
cortesía. Solo el camino a mano pregunta el motivo, porque ahí de verdad no se puede deducir.

**Las variantes existían en la base desde F1 y no había pantalla.** `variant_groups` y `variants`
bajaban a la réplica, tenían sus policies y nadie podía crear un tamaño. Se agregaron el editor
(en el formulario del producto) y el selector (en el mostrador, solo para los productos que
tienen preguntas que hacer: un café sin variantes se sigue agregando de un toque).

Dos decisiones del modelo que se tomaron ahí:

- **`deleted_at` en las dos tablas.** No había forma de sacar una variante cargada por error:
  no hay policy de DELETE en ninguna tabla y `agrupar` rechaza el DELETE de todas. Se podía
  crear y no se podía sacar.
- **El orden de los grupos se deduce, no se configura.** Primero los obligatorios (`min` mayor),
  porque el tamaño se elige antes que los agregados; dentro de cada uno, las variantes por
  precio, que hace salir "Pequeño, Mediano, Grande" solo. Una columna de orden sería un campo
  más en el formulario para llegar al mismo resultado.

### 5.23 La segunda pasada de Tomar Orden y Productos

Cuatro cosas más que solo se ven usándolas, y las cuatro tienen el mismo origen: **una pantalla
que funciona con tres datos de prueba deja de funcionar con veinte de verdad**.

**Las pestañas de categorías se comían un tercio de la pantalla.** Con veinte categorías se
envolvían en tres filas, y abajo —donde está lo que se vende— quedaba la mitad. Ahora son **una
sola fila que se desliza**, con el desvanecido de la derecha diciendo que sigue habiendo.

Y arriba de ellas, **un buscador**. Con un menú grande, escribir "bat" cruza el catálogo entero
en dos toques; encontrar la pestaña es leer veinte nombres. Mientras hay texto las pestañas no
se muestran: no aplican, y dejarlas encendidas hace creer que el resultado está filtrado por la
que esté activa. La búsqueda ignora las tildes —quien escribe "cafe" busca "Café"— y por eso
`buscarProductos` vive en `@agk/core`: la usan dos rebanadas, y una rebanada no importa de otra.

**Había que crear el producto antes de poder ponerle un tamaño.** Era cierto —un grupo apunta al
producto por clave foránea, y sin la fila el servidor lo rechaza— pero era una restricción de
base de datos convertida en un paso del formulario. Ahora **el producto se guarda solo** en
cuanto se toca el primer tamaño, y lo único que puede faltar (el nombre, el precio) se dice con
esas palabras. La regla vive en un solo lugar: `asegurarGuardado`, que corre antes de cada
escritura de variantes.

**El editor de variantes pedía tres campos para lo que siempre son dos casos.** Los grupos que
carga un negocio de comida son el tamaño —hay que elegir uno— y los extras —opcionales,
varios—, y el formulario hacía traducir "los extras son opcionales" a `min 0`. Ahora son **dos
botones que ya vienen contestados**, y el caso raro sigue en "Otro grupo…", al final y una sola
vez. Las opciones se escriben **en una fila que siempre está lista**: cargar "Pequeño, Mediano,
Grande" son tres nombres y tres precios, no tres formularios que se abren y se cierran.

**Y la pantalla de elegir era una lista de texto.** Ahora son tarjetas —el nombre arriba, lo que
suma abajo en el color del dinero— con la foto del producto y el precio en vivo al lado del
nombre. La elegida se marca con el borde de acento: se ve de reojo cuál está puesta sin leer
las cuatro.

#### Lo que apareció usándolo, y no antes

**Dos grupos "Tamaño" en el mismo producto.** No es una configuración rara: es un error, y al
tomar orden se ve como dos preguntas idénticas y las dos obligatorias — el producto no se puede
agregar sin contestar el mismo tamaño dos veces. Pasó tocando dos veces "Agregar tamaños". Dos
frenos, porque son dos causas distintas: `yaHayUnGrupoLlamado` apaga el botón cuando el grupo ya
existe, y mientras hay una escritura en vuelo no se acepta otra — entre el clic y la fila en la
réplica pasan milisegundos, y en ese hueco el botón todavía no sabe que el grupo ya está.

**Los mensajes de Zod llegaban en inglés.** Escribir una letra en el precio sacaba *"Too small:
expected number to be >=0"* arriba del formulario, sin decir qué campo. Un mensaje que no está en
el idioma de quien lo lee no es un mensaje: es un ruido que hay que ir a preguntar. Ahora los
schemas del dinero y del catálogo traen su texto en español —una vez, en el vocabulario, porque
el mismo schema lo usan la pantalla, el puente y el motor de sync— y **el formulario valida por
campo**: el error aparece debajo del campo que hay que arreglar, y recién al primer intento de
guardar. Un formulario que abre en rojo regaña a alguien que todavía no hizo nada.

**Y los campos de números no dejan teclear una letra.** Validar después y regañar es peor que no
aceptarla; el punto sí se acepta, porque en Costa Rica "1.500" son mil quinientos colones.

#### El clic que no decidía nada

El cobro tenía un botón de más. Escribir ₡2 000 para una cuenta de ₡1 700 no encendía nada:
había que tocar **"Recibir ₡2 000"** y recién después "Confirmar el cobro". Dos botones seguidos
que significan lo mismo, en el gesto que más se repite en todo el día.

Ahora **lo que está escrito ya cuenta**. La aritmética entera vive en `armarElCobro`
(`take-order/carrito.ts`, capa 3 de TESTING): recibe el total, los pagos ya anotados, el método
y lo tecleado, y devuelve el faltante, el vuelto y la lista de pagos que se van a escribir. La
pantalla solo la dibuja — un error en esa cuenta no se ve como un error, se ve como un cobro
equivocado.

Las dos formas de pago se comportan distinto, y esa diferencia es el dominio:

- **En efectivo** el monto lo elige quien paga. Entra el billete, se aplica `loQueSeAplica`
  —nunca más de lo que se debe— y la diferencia es vuelto. Los botones de billetes **llenan el
  campo** en vez de anotar un pago: un toque y el cobro cuadra.
- **En SINPE y tarjeta** el monto NO lo elige la pantalla: lo manda el cliente desde su teléfono
  o lo pasa el datáfono, siempre exacto. El pago en curso es el faltante entero **apenas se
  toca la pestaña**, sin teclear nada — y ahí no puede haber vuelto, así que el recuadro del
  vuelto ni se dibuja.

Lo único que se anota aparte es el **efectivo parcial** —"mil en efectivo y el resto por
SINPE"—, y se anota solo al cambiar de pestaña, que es exactamente el gesto con el que se arma
un pago dividido. Un efectivo que ya cubría todo se descarta al cambiar: es la asimetría que
arregla el peor error que tenía la pantalla —escribir ₡5 000, ver que en realidad pagan por
SINPE, y que los ₡5 000 siguieran ahí bloqueando el cobro—. Cambiar de pestaña ahí significa
"no, se paga así", no "cobrale las dos".

#### Tres cables conectados de punta a punta, sin interruptor

Buscando otra cosa aparecieron tres columnas que viajaban enteras por el schema, la réplica, el
motor de sync y el papel, y que **la pantalla no tenía cómo llenar**. No fallaban: mentían en
silencio.

| Columna | Qué pasaba | Dónde se llena ahora |
| --- | --- | --- |
| `orders.order_type` | El mostrador mandaba siempre `dine_in`: **todos los tickets para llevar decían "Para comer aquí"** | Dos botones arriba de la orden |
| `orders.customer_name` | Nunca se escribía; el tablero tiene la columna para buscarlo y salía vacía | Campo opcional en el carrito |
| `order_items.notes` | `aTexto` la imprime debajo de su línea: la cocina no se enteraba de ningún "sin cebolla" | Una línea por producto, en el carrito |

`delivery` sigue **fuera** de la pantalla a propósito: no es algo que alguien elige en el
mostrador, es un canal — cuando exista, la orden va a entrar por otro lado con ese tipo puesto.
Que el schema acepte tres y la pantalla ofrezca dos es una decisión, y está escrita como prueba.

La verificación de esto no es una afirmación: `ordenDeF4.test.ts` toma la venta con los tres
puestos, comprueba las columnas en la réplica, comprueba que `agrupar` las sube en el mismo
`create_order`, y **imprime el PDF del ticket que devolvió la venta** en vez de uno escrito a
mano al lado — que era lo que hacía antes, y por eso no habría notado nada.

**Y la foto del producto entró al carrito.** Es cómo se confirma de un vistazo que lo que entró
es lo que pidieron; el error de mandar el plato equivocado se descubre cuando ya está en la mesa.
No se congela en la línea —el nombre y el precio sí, son lo que se vendió— porque la foto no es
un dato de la venta: se busca en el catálogo mientras el carrito está abierto.

---

### 5.24 Las cuentas abiertas

Un cliente se sienta, pide, la cocina prepara, come, y paga al irse. Entre que pide y que paga
hay una orden **real** —con número, con ticket y en el tablero de la cocina— que todavía no
tiene la plata.

Hasta acá una orden solo podía existir pagada: `create_order` exigía `Σ pagos == total` y sin
eso no escribía nada. Es la regla que sostiene todo el dinero del sistema (5.11 y 5.15), y no
se afloja para todos.

#### Una venta cuadra exacto. Una cuenta nace en cero. Nada en el medio.

La primera versión aceptaba una cuenta con *menos* pagos que el total. Suena más flexible y es
peor: con esa regla, un error del cliente que escriba una venta cobrada de menos entra igual —
tiene pagos, no llegan al total, es una cuenta. Nadie se entera hasta el arqueo.

Con "cero exacto" esas dos cosas se vuelven a distinguir del lado del servidor. Una cuenta trae
`payments: []` y nada más; cualquier otra cosa con los pagos mal cuadrados sigue siendo lo que
siempre fue: un rechazo que va al buzón.

La excepción **se pide, no se deduce**: el payload lleva `abierta: true`, y sin la bandera el
invariante es exactamente el de antes. `is true` y no `= true`, para que un payload sin el
campo signifique "esta es una venta normal" y no "quién sabe".

#### No hay columna `pagada`

Una cuenta abierta es una orden cuya suma de pagos es menor que su total, y eso ya se puede
preguntar. Una columna sería una segunda definición de lo mismo — y la que se queda vieja el
día que un pago entre por otro lado. `esta_saldada()` da la respuesta en un solo sitio.

Por eso la bandera solo viaja hacia arriba: `agrupar` la deduce de la evidencia (la orden viene
sin un solo pago) en vez de leerla de una columna que no existe. Deducirla ahí no afloja nada,
porque el permiso se pidió antes y en el único sitio que puede escribir estas filas:
`nuevaOrdenSchema` exige la bandera explícita de la pantalla, y `crearOrden` valida el agregado
antes de tocar la réplica. Los tres eslabones comprueban, y ninguno se cree al anterior.

#### El cobro es aparte, y entero

`settle_order` cobra lo que falta, exacto, de una vez. **No admite abonos**: un abono parcial
suena útil y trae una cola entera atrás —cuánto queda debiendo, en qué turno entró cada parte,
qué pasa con el arqueo de un turno que cobró la mitad de una cuenta que se salda al día
siguiente—. Nada de eso lo pide el mostrador, y todo eso se puede agregar después sin romper
esto.

Idempotente por los ids de los pagos, que los genera el cliente (5.17). Nunca hace `UPDATE`
sobre la orden: que quede saldada es la consecuencia de que sus pagos sumen el total, no una
columna que alguien prenda.

En la cola de sync esto obligó a un cambio fino: `order_payments` salió de la lista de
huérfanas. Una línea suelta sigue siendo una orden partida (5.1) y va al buzón; un **pago**
suelto ya no, porque cobrar una cuenta escribe pagos sobre una orden creada horas antes y su
cabecera no tiene por qué volver a pasar.

#### Las cuentas se cierran antes que la caja

`close_shift` suma los pagos de las órdenes **del turno**. Cobrar una cuenta de un turno ya
cerrado le agregaría efectivo por la espalda a un arqueo que el dueño ya leyó (5.6), así que se
rechaza — en el servidor y en la réplica, con la misma regla.

La consecuencia es una regla de mostrador sana y fácil de decir, y la pantalla de cierre la
dice en el último momento en que se puede hacer algo. **No frena el cierre**: el dueño manda, y
una cuenta puede ser incobrable de verdad.

Una orden sin turno (se vendió sin caja abierta, 5.6) **sí** se puede saldar: no hay ningún
arqueo al que le cambie el número.

#### La salida de una cuenta que nadie va a pagar

De lo anterior sale un caso que hay que nombrar, porque no se ve leyendo ninguna de las dos
mitades por separado: cerrado el turno, esa cuenta **no se cobra nunca más**. `settle_order` la
rechaza para siempre, y `open_shift` no la vuelve a adoptar — solo adopta las que no tienen
turno.

Su única salida es anularla, y funciona porque no tiene un cinco de efectivo que devolver: el
bloque del `payout` se salta entero y no hace falta ninguna caja abierta. Eso lo fija un test,
porque es un `if (efectivo > 0)` que alguien puede "endurecer" sin ver qué sostiene.

Y el botón tiene que estar **en la lista de cuentas**: el tablero filtra por
`business_day = hoy`, así que una cuenta de ayer aparece en la lista y en ningún otro lado. Sin
ese botón la fila se queda para siempre, sumando a "Sin cobrar" una plata que ya no existe.
`Cuenta incobrable` es un motivo de anulación propio por la misma razón que los otros son
cerrados (5.16): mezclada en "el cliente se arrepintió", la comida servida y no cobrada deja de
ser un número que se pueda mirar a fin de mes.

#### Lo que las cuentas le rompieron al reporte

`total` suma lo **vendido** y `pagosPorMetodo` suma lo **cobrado**. Mientras toda orden nacía
pagada los dos daban igual; con las cuentas abiertas dejan de dar igual, y la diferencia se lee
exactamente igual que plata faltante.

Por eso `ventasPorDia` trae una columna `cuentas` —lo que le falta a cada orden para estar
saldada, que es `esta_saldada()` dicho en SQLite— y la pantalla muestra "En cuentas sin cobrar".
El reporte explica su propia resta en vez de dejársela a alguien que se acuerde.

La reconciliación diaria (5.19) **no** se tocó, y conviene decir por qué: compara local contra
servidor —los mismos ids, los mismos totales, la misma cantidad de pagos— y una cuenta abierta
está igual de impaga en los dos lados. Cuadra sola.

#### Una cuenta son varias órdenes. Cada una es una ronda

"Don Beto pidió otra cerveza" **no reescribe la orden de antes**, y esa es toda la decisión.

Una orden se escribe completa y no se retoca (5.1): sus líneas viajan con ella en una
transacción, y una línea suelta va al buzón. Eso no es una limitación que haya que rodear — es lo
que hace que una venta escrita sea un documento y no un carrito. Cuando alguien pide de nuevo,
esa orden ya salió a la cocina, ya tiene su ticket impreso y ya está en los reportes del día.

Así que agregar es **una orden nueva** que apunta a la primera, con su número y su ticket. Es
como funciona una comanda de restaurante: la mesa acumula rondas, no se tacha la primera.

| | |
|---|---|
| **La liga** | `orders.tab_id`, el id de la PRIMERA orden. **Nula en la primera**, que ES la cuenta: así no hay que reescribirla para ligarla, que sería un UPDATE sobre una orden ya escrita |
| **El grupo** | `coalesce(tab_id, id)`. La consulta saca una fila por ronda; junta `agruparLasCuentas`, que es puro y se prueba con un `expect` |
| **Quién puede** | Solo una orden que nace SIN pagos. Una venta cobrada colgada de una cuenta contaría su plata dos veces — lo rechazan el schema del cliente y `create_order` |
| **El cobro** | `settle_order` sigue cobrando UNA orden, exacta. Quien paga paga una vez, así que `repartirEntreLasOrdenes` reparte lo aplicado entre las rondas, partiendo un pago cuando cae en el medio |

**Agrupar en SQL habría sido más corto y peor.** Se perdería el detalle de cada ronda, y ese
detalle es lo que hace usable la otra mitad.

#### Quitar es anular la ronda, y no hay otra

No existe "sacarle un producto a una cuenta", y no es una funcionalidad pendiente: una orden
escrita es un documento contable. La ronda equivocada **se anula**, con su motivo, que es el
rastro que el negocio necesita para saber cuánto se pierde y por qué (5.16).

Con rondas eso además es barato: se anula la ronda equivocada, no la cuenta entera. Y funciona
con la caja cerrada, porque una cuenta sin pagos se salta el bloque del `payout` — lo fija un
test, por la misma razón de siempre.

Por eso el botón de anular vive **en cada ronda** y no en la cuenta: con una sola ronda es la
salida de la cuenta entera, y con tres es la diferencia entre corregir un error y tirar la mesa.

#### Cobrar no es entregar, y el tablero no lo decía

`settle_order` escribe los pagos y **no toca el estado de ninguna ronda**. Es correcto: la
plata y la cocina son dos cosas. Lo que faltaba era decirlo.

Pasó de verdad, probándolo: una cuenta de cuatro rondas, se entregó una, se cobró la cuenta
entera, y las otras tres se quedaron en Pendiente **sin nada que las distinguiera** de las que
todavía no se cobraron. El cliente pagó, se fue, y su comida seguía en el tablero.

Dos cosas lo arreglan, y las dos hacían falta:

- **Se pregunta al cobrar**, una sola vez y con la lista de siempre: *"Se cobró la cuenta de
  Don Beto, y quedan 3 órdenes sin entregar. ¿Quién las entregó?"*. Elegir a la persona las
  marca entregadas —de ahí que saltarse pasos tenga que ser legal (§5.20)—; **"Todavía no"** las
  deja donde están. Solo aparece si de verdad falta algo: un diálogo que sale siempre se cierra
  sin leer, y el día que importe también.
- **La tarjeta dice de qué cuenta es.** `ordenesDelDia` trae `coalesce(tab_id, id)` y la suma
  de sus pagos, así que el tablero puede marcar las hermanas repartidas entre las columnas —y
  teñir de aviso las que ya se cobraron y no han salido—. Con una sola ronda no se marca nada:
  una etiqueta que llevan todas no distingue a ninguna.

#### «Sin pagar», y el espacio que ocupaba mirarlo

Lo anterior marcaba la ronda **ya cobrada** que no había salido. Falta la otra mitad, que es la
más común: la ronda que **todavía no se cobró**. Una orden normal nace pagada —se cobra en el
mostrador y recién ahí se escribe (§5.1)—, así que un total en una tarjeta es plata que ya entró.
En una cuenta abierta no lo es, y en el tablero las dos se veían idénticas.

Ahora la tarjeta lleva **«Sin pagar»** pegada al monto, en aviso: es lo que ese número quiere
decir. Sale de `sinPagar(orden)` —`pagado < total` y no anulada— y no de la lista de cuentas, así
que también marca la ronda de una cuenta de ayer que todavía anda dando vueltas. Una anulada no
debe nada (§5.12) y no se marca: mandar a alguien a cobrar una orden que no existe es peor que no
decir nada.

Las otras dos son de espacio, y las dos salieron de usar la pantalla con datos de verdad:

- **El encabezado va primero.** Vivía adentro del tablero, o sea que se dibujaba *después* del
  panel de cuentas: con tres cuentas abiertas, el título de la pantalla y el «6 en curso ₡42 150»
  aparecían a media página. Salió a `EncabezadoDeOrdenes`, que la vista pone arriba de todo.
- **La lista de cuentas se recorre por dentro a partir de la tercera.** Cada cuenta es un bloque
  alto —nombre, monto, tres botones y el detalle de sus rondas—, y con cinco abiertas el tablero
  de la cocina empezaba fuera de la pantalla. El tope está en píxeles y no en `vh`, por lo mismo
  que el de las columnas (§5.20). Con el cobro o los motivos abiertos **el tope se suelta**: los
  dos se despliegan debajo de su fila, y recortados dejarían la casilla del efectivo a medias.

#### El mostrador en modo cuenta

Elegida la cuenta en Órdenes, el mostrador cambia el pie entero: **no cobra**. Una barra arriba
dice a qué mesa se está sumando, y abajo hay un solo botón. Cobrar una ronda suelta sería posible
y no se ofrece — partiría en dos la plata de una mesa que se levanta junta, y el arqueo tendría
que explicar por qué la mitad de una cuenta entró tres horas antes.

### 5.25 Los recordatorios

El alquiler, la patente, el agua, un salario, una deuda. Todo lo que tiene fecha y no tiene dónde
anotarse termina en la cabeza de alguien, y de ahí se cae. **Recordatorios** es una octava
vista, y es la más chica del proyecto a propósito: un renglón para anotar —qué, qué día, a qué
hora— y una lista. Sin categorías, sin repeticiones, sin prioridades; cada una de esas cosas es
una decisión más para anotar "pagar el agua el 22", y la pantalla que las pide es la que nadie
usa. Tampoco se edita: si la fecha se corrió, se borra y se anota de nuevo.

Lo que la vista no puede resolver sola es lo único que importa: **que la app avise mientras
alguien está haciendo otra cosa**. Cuatro veces —una semana antes, tres días, un día y el mismo
día—, con dos notas suaves y una tarjeta arriba a la izquierda, la única esquina que el contenido
de las ocho pantallas no usa. Y una **insignia** en la barra, que late mientras haya algo.

#### La insignia es una cuenta atrás, y se descuenta en la hora

Así se pidió, y está probado al pie de la letra: a tres días de un pago, la insignia dice **2**
(el aviso de la semana y el de los tres días); el día antes, 3; el mismo día, 4. **A la hora
programada se descuentan los cuatro.** La insignia dice "esto se viene", y a las 12 del 22 ya no
se viene: llegó.

Lo que no se pierde es el recordatorio. Uno que pasó su hora y nadie marcó queda **vencido** en
la lista, con la barra roja, hasta que alguien lo toque. Son dos cosas distintas: la insignia
avisa, la lista recuerda.

#### Tres decisiones que no se ven

**Se cuenta en días de calendario, no en horas.** "Faltan tres días" para un pago del 22 a
mediodía tiene que ser cierto el 19 entero, desde que se abre la caja. Con aritmética de
milisegundos el aviso saltaría a mediodía del 19 —con el mostrador lleno— y a las 8 de la noche
del 18 ya sería el 19 en UTC. Los días son del calendario **de Costa Rica**
(`diaCalendarioDe`), y la hora que se elige se convierte con `instanteLocal`, que es donde no
puede colarse el error de seis horas de leer "2026-09-22" como medianoche UTC.

**Cada aviso sale una vez, y lo que lo garantiza es la fila.** `reminders.notified` es cuántos
de los cuatro ya se mostraron y **nunca baja** —el UPDATE es `max(notified, ?)`, porque dos PC
que avisan a destiempo llegan en cualquier orden—. Con una bandera en memoria, abrir la app cada
mañana repetiría los avisos de todo lo pendiente. Y si la máquina estuvo apagada una semana,
sale **uno** con el número de hoy, no tres seguidos: lo que hace falta es enterarse, no ponerse
al día.

**La insignia no se guarda: se calcula.** `notified` y la insignia son dos preguntas distintas
—cuántos avisos ya se dieron, y cuántos tocan ahora— y la segunda cambia sola con el paso del
tiempo. Guardarla sería una columna que habría que reescribir todos los días para que siga
siendo cierta.

#### Por qué es una tabla y no un archivo en la PC

Guardarlo local habría sido más barato hoy, con una sola máquina, y habría estado mal:
reinstalar la app borraría los pagos programados —justo el momento en que a nadie se le ocurre
que había uno—, y el proyecto tiene **una** forma de guardar cosas. Una segunda, aunque sea un
JSON, es otra copia de seguridad que mantener y otro lugar donde buscar cuando algo falta.

Así que `reminders` es CRUD normal, como el catálogo: sin RPC —no toca ningún total ni ningún
arqueo—, con policies de insert y update y **sin la de delete**. La primera versión la creó como
`for all`, copiada de la migración de RLS original, y `for all` incluye DELETE; lo atrapó
`espejoDeRls.test.ts` antes de salir del repositorio, y lo corrige
`los_recordatorios_no_se_borran` — el mismo arreglo que el catálogo tuvo en
`arreglos_de_la_revision`. Y la consulta **no filtra lo eliminado**: lo baja marcado y lo saca
`armarLaLista`, que es la regla de todas las consultas del proyecto (lo cuida
`consultas.test.ts`, que también frenó la primera versión).

#### Lo que es cromo y lo que es vista

La **vista** (`features/reminders/`) es donde se anota. Los **avisos** y la **insignia** son del
shell: una vista que no está montada no puede avisar nada, y avisar mientras alguien está en
otra pantalla es la gracia entera. Por eso `AvisosDeRecordatorio` vive en `app/` —y puede usar
`position: fixed`, que en una vista rechaza `check-shells`—, y por eso los recordatorios se
consultan una vez en `App` y no dentro de su vista.

La insignia entró al contrato del shell como `ItemNavegacion.insignia`, que no sabe de
recordatorios: el día que otra vista necesite traer a alguien desde otra pantalla, ya está. El
latido es del fondo del item y de la insignia —no una sombra teñida, que es la regla 10— y se
apaga con `prefers-reduced-motion`: un latido sin fin es exactamente lo que esa preferencia
existe para apagar.

Los avisos son **sólidos y sin cristal**: el presupuesto de blur es 1 en reposo y 2 con un modal,
y tres avisos encimados serían tres fronteras. Lo que los despega del fondo es la sombra, como
en `Dialogo`. Y `role="status"`, no `alert`: un recordatorio no es una emergencia, y `alert`
interrumpe al lector de pantalla en medio de lo que esté diciendo — que puede ser el total de
una orden.

---

## 6. Cómo funciona el offline

```
                 ┌──────────────────────────────┐
                 │   Supabase (Postgres)        │
                 │   fuente de verdad           │
                 └───────┬──────────────▲───────┘
                  bajada │              │ subida
                (deltas, │              │ (uploadData
                realtime)│              │  → RPC create_order)
                 ┌───────▼──────────────┴───────┐
                 │   Motor de sync              │
                 └───────┬──────────────▲───────┘
                         │              │
                 ┌───────▼──────────────┴───────┐
                 │   SQLite (proceso principal) │
                 │   archivo · WAL · FULL       │
                 │   + cola de escrituras       │
                 └───────┬──────────────▲───────┘
                consulta │              │ escritura
                + avisos │              │
                de cambio│   ── IPC ──  │
                 ┌───────▼──────────────┴───────┐
                 │   Renderer (React)           │
                 └──────────────────────────────┘
```

**La interfaz nunca consulta a Supabase por red.** Siempre lee de la réplica local, que el
motor de sync mantiene al día contra Supabase. Un solo camino de datos significa una sola
clase de bugs. La única excepción son las edge functions (`auth-pin`), que son llamadas
puntuales, no datos.

Esto no le quita a Supabase su papel: sigue siendo la fuente de verdad (§5.2). Lo que cambia
es que la app no depende de que responda para poder trabajar.

Qué se difiere offline y qué no:

| Acción | Offline | Por qué |
|---|---|---|
| Crear orden | ✅ se encola | Es la operación crítica del negocio |
| Cambiar estado de orden | ✅ se encola | |
| Movimientos de caja | ✅ se encola | |
| Cierre de caja | ✅ se encola, **diferido** | Espera a que suban las ventas del turno (§5.6) |
| Marcar producto agotado | ✅ se encola | Reversible, de bajo riesgo |
| Crear/editar producto o precio | ❌ requiere red | Conflicto irresoluble entre editores (§5.1) |

**El borrador de la orden en curso vive en una tabla local-only.** Si la app se cierra a
mitad de una orden, el carrito sigue ahí al volver a abrir. Es gratis y evita un enojo real.

---

## 7. Modelo de datos

Tablas principales. El schema completo vive en `packages/db/prisma/schema.prisma`.

```
Category        id, name, sort_order, is_active, deleted_at?
Product         id, category_id, name, price, image_url, is_available, is_active
                (image_url guarda la LLAVE del objeto en el bucket privado
                 `menu`, no una URL: products/<uuid>.webp. Ver 5.21)
VariantGroup    id, product_id, name, min, max, deleted_at
Variant         id, group_id, name, price_delta, deleted_at

Order           id (uuid v7), device_id, seq, order_source, order_type, status,
                customer_name?, subtotal, discount_total, tax_total, total,
                business_day, employee_id, shift_id?, created_at, clock_offset_ms?,
                ticket_document,
                cancelled_by?, cancel_reason?
OrderItem       id, order_id, product_id, qty, unit_price,
                variant_selection, notes, line_total
OrderPayment    id, order_id, method, amount, reference_number?
OrderDiscount   id, order_id, order_item_id?, kind, value, reason, amount,
                applied_by, promotion_id?
OrderStatusHistory  id, order_id, status, changed_by, changed_at

Promotion       id, name, active, starts_at?, ends_at?, days_of_week?,
                start_time?, end_time?, priority, stackable, rule (jsonb)

CashShift       id, opened_at, opened_by, opening_amount, opening_breakdown,
                closed_at?, closed_by?, counted_amount?, expected_amount?,
                closing_breakdown?, cash_sales?, movements_total?, difference
CashMovement    id, shift_id, kind, amount, reason, order_id?, created_at

Employee        id, name, role ('owner' | 'employee'), pin_hash, is_active, deleted_at?

SyncOperation   id (uuid v7), kind, target_id, payload, attempts, applied_at?,
                rejected_at?, rejection            -- §5.17 y buzón de §5.11
```

Vocabulario cerrado, tal como lo define el demo:

```
order_source   'kiosk' | 'admin' | 'web' | 'app'
order_type     'dine_in' | 'pickup' | 'delivery'
status         'pending' | 'preparing' | 'ready' | 'delivered' | 'cancelled'
method         'cash' | 'sinpe' | 'card'
kind (caja)    'add' | 'drop' | 'payout'
kind (dcto)    'amount' | 'percent'
reason (dcto)  '2x1' | 'promo' | 'cortesia' | 'ajuste'
```

**Todos los montos son `integer` de colones enteros** (§5.15): `unit_price`, `line_total`,
`subtotal`, `discount_total`, `total`, `amount`, `opening_amount`, `counted_amount`,
`expected_amount`, `difference`. En Postgres `integer`, en el schema local `column.integer`.
Sin `numeric`, sin `real`, sin decimales.

Notas:

- **La clave de idempotencia (§5.17) no siempre es una columna nueva.** En todo INSERT el `id`
  ya es un UUID v7 que genera el cliente y no cambia entre reintentos: **ese id ES la clave**, y
  agregar un `idempotency_key` al lado sería un segundo identificador para lo mismo.
  Los **UPDATE** sí necesitan clave propia, porque no traen id nuevo: el cierre de turno y la
  adopción de órdenes huérfanas (§5.6). Van a una tabla `SyncOperation` —`id`, `kind`,
  `target_id`, `payload`, `applied_at`— con índice único en `id`, que además es donde vive el
  buzón de rechazos (§5.11). **Va desde la primera migración:** agregarla después obliga a
  inventar claves para el histórico.
- **`OrderPayment` es obligatoria, no opcional.** Una orden puede pagarse dividida entre
  efectivo y SINPE. Sin esta tabla el arqueo de caja no se puede calcular: `expected_amount`
  necesita saber cuánto del total entró en efectivo. El RPC valida `Σ pagos == total` y
  rechaza con `errcode 23514` si no cuadra.
- **`CashMovement.kind` lleva el signo en el monto**, garantizado por un CHECK: `add` es
  positivo, `drop` y `payout` son negativos. Así el total del turno es `sum(amount)` y no un
  `case` por tipo repetido en cada consulta.
- **`CashShift.difference` es columna generada** (`counted_amount - expected_amount`). No se
  calcula en el cliente: una sola definición, imposible de desincronizar.
- **Un empleado no se borra, se desactiva** (`is_active = false`). Sus órdenes, turnos y
  descuentos siguen apuntando a él: borrarlo dejaría meses de historial sin autor. `deleted_at`
  existe solo para que el soft delete se propague a la réplica local, igual que en el catálogo.
- **`OrderStatusHistory` es auditoría, no lujo.** Cuando el dueño pregunte por qué una orden
  quedó en `preparing` cuarenta minutos, es la única forma de responder. Desde F6 se lee desde
  la pantalla: cada tarjeta del tablero abre su recorrido —qué estados tuvo, a qué hora y quién
  la movió—. Un rastro que ninguna pantalla puede mirar no es un rastro, es una columna.
- **`OrderStatusHistory.changed_by` es la persona que se declaró en la pantalla**, no la de la
  sesión — y desde F6, `cash_shifts.opened_by` y `closed_by` también. Son la excepción de §5.8,
  con su costo escrito ahí.
- Las columnas `discount_total` y `tax_total` existen desde la primera migración aunque hoy
  vayan en cero (§12, decisiones pendientes). Agregarlas después es migrar todas las órdenes
  históricas.

- `Order.business_day` es **columna materializada**, no calculada al vuelo. Los reportes
  agrupan por ella con un índice; recalcular la zona horaria por fila en cada consulta es
  lento y da lugar a que dos consultas discrepen.
- **No existe una columna `number`.** El número visible (`42`) se arma con `device_id` +
  `seq`, que sí se guardan, con índice único sobre `(device_id, business_day, seq)`. Guardar
  además la cadena ya formateada sería un tercer dato que puede desincronizarse de los otros
  dos; el ticket ya impreso queda congelado aparte, en `ticket_document` (§5.7).
  **El número lo asigna el cliente en local, no el servidor** (§5.17) — offline el cajero lo
  necesita en el acto. El prefijo de dispositivo existe desde el inicio aunque hoy haya una
  sola PC: cambiar el esquema de numeración después es migración de datos.
- `Order.notes` es la nota de **toda** la orden: «para las 3pm», «sin cebolla en nada».
  `OrderItem.notes` sigue siendo la de la **línea** —«sin azúcar» pertenece a ese café y se
  imprime debajo de él— y son dos cosas distintas. Sin la primera, lo que aplicaba al pedido
  entero terminaba metido en la nota de una línea cualquiera, donde la cocina lo lee como si
  fuera sólo de ese plato. Va nulable y sin largo máximo en la base: la pantalla corta en 200 y
  el ticket la envuelve, y un `varchar(n)` acá convertiría un texto largo en una **venta
  rechazada** que se va al buzón, para proteger algo que no hace daño. En el papel va arriba de
  los productos, porque es lo que aplica a todos.
- `Order.ticket_document` guarda el ticket serializado (§5.7).
- Soft delete (`deleted_at`) en catálogo, para que los borrados se propaguen al cliente. Un
  `DELETE` duro nunca llega a una réplica que estaba desconectada.

---

## 8. Fases

Cada fase tiene un criterio de salida verificable. Una fase no está lista porque el código
compile: está lista cuando se cumple el criterio.

### F0 — Fundaciones + spike

Monorepo pnpm, Electron + electron-vite, `@agk/ui-glass` con tokens negro/verde, el contrato de
shell con sus dos shells, fondo animado, login por PIN y CI. **Y el spike de PowerSync (3 días).**

Cierra además las decisiones abiertas de [`DESIGN_RULES.md`](./DESIGN_RULES.md). **El kit se
escribe después de decidirlas**, no antes — cada regla rota en el kit se hereda a las siete
vistas.

Y nace **personalizable desde el primer componente**: tokens semánticos, los cuatro ejes de tema
(`paleta`, `cristal`, `fondo`, `densidad`), **dos variantes de cristal**, y el contrato de shell
con `ShellSidebar` completo más un `ShellNotch` mínimo.

Dos por eje, nunca uno. Un sistema de temas con un solo tema no está probado, y un contrato de
shell con un solo shell tampoco — es la misma lógica que verificar que `dependency-cruiser` falle
cuando debe, antes de que haya código que proteger.

> **Salida:** la app abre a 60 fps en la PC real del negocio, el spike cumple sus cinco
> criterios (§5.3), y el shell pasa la revisión de `DESIGN_RULES.md`.

Las fases F0 y F1 **las hacen los tres juntos**. Es donde se pactan los contratos; dividir
antes de eso garantiza integrar mal después.

### F1 — Contratos y datos

`@agk/core` completo (tipos, Zod, `money.ts`, `businessDayOf`, matriz de roles), Prisma
Postgres, migraciones de Supabase limpias, `AppSchema` + `check-parity`, auth por PIN con
soporte offline.

> **Salida:** contratos congelados. B y C quedan desbloqueados y ya no dependen de A.

### F2 — Motor de sync

`uploadData`, RPC transaccional de orden, **contrato de idempotencia** (§5.17), dependencia del
cierre de caja, offset de reloj, **respaldo nocturno** (§5.18) y **reconciliación diaria**
(§5.19).

Los attachments de imágenes estaban en esta lista y **se movieron a F3**, que es donde hay
fotos que guardar. No fue solo un cambio de orden: al mirarlos de cerca resultó que la cola de
adjuntos del SDK está en alpha y que los adaptadores hay que escribirlos igual (§5.3).

Acá nace el **panel de Ajustes**, porque diagnóstico y reconciliación necesitan dónde vivir.
Las demás secciones se agregan con su feature: impresora en F4, actualizaciones en F6.

> **Salida:** un día entero simulado sin internet —con el token vencido durante el corte y un
> apagón a media escritura— y al reconectar la reconciliación cierra en cero: mismas órdenes,
> mismos totales, cola vacía.

Ese día es un test, no un libreto a mano: `electron/sync/diaSimulado.test.ts`, con `E2E=1`. Abre
caja, corta la red, vende cuatro veces, le corre la fecha a la sesión para que el token venza,
mata un proceso con la base abierta a media transacción, vuelve, refresca el token solo, cierra
caja y reconcilia. Contra el Supabase de desarrollo, de punta a punta.

### F3 — Productos

CRUD de categorías y productos, precios, subida y recorte de imágenes, disponibilidad.

Acá llega también **la capa reactiva sobre IPC** que el §5.2 dejó escrita en F0: Productos es
la primera pantalla con datos, y hasta ahora el puente llevaba una versión, un reloj y un
informe.

> **Salida:** el catálogo real del negocio cargado y visible offline, con imágenes.

El camino entero se prueba contra el Supabase de desarrollo en
`electron/datos/catalogoReal.test.ts`, con `E2E=1`: una categoría y un producto suben con sus
booleanos como 0 y 1, los CHECK nuevos frenan un precio negativo y un nombre en blanco, el
borrado suave apaga dos columnas sin que salga ningún DELETE, y una foto sube, baja y vuelve
byte por byte.

### F4 — Tomar Orden + Órdenes + puerto de impresión

Catálogo → carrito → **descuentos** → cobro (con pago dividido). Tablero de órdenes, estados,
tiempos, anulación. Puerto de impresión con `PdfPreviewPrinter`.

> **Salida:** una orden con 2x1 y pago dividido entre efectivo y SINPE, tomada offline, con su
> ticket generado como PDF.

**Lo que decide esta pantalla y lo que no.** El carrito, los descuentos y los pagos los arma la
interfaz; el consecutivo, el día de negocio, la hora, el empleado que firma y el ticket los pone
el proceso principal (`ContextoDeOrden`). Cada uno de esos campos, puesto por el renderer, sería
un dato que se puede falsear: el rastro de un descuento a nombre de otra persona, o un
`business_day` escrito con un reloj corrido.

Y el consecutivo se calcula **dentro de la misma transacción** que escribe la orden. Afuera, dos
cobros seguidos leerían el mismo máximo y sacarían el mismo número — el índice único
`(device_id, business_day, seq)` rechazaría el segundo del lado del servidor, con la venta ya
cobrada.

El id del dispositivo vive en `dispositivo.json`, junto a la sesión y al reloj, y por defecto es
`K1`. Cuando llegue la segunda máquina hay que darle otro **antes** de que tome su primera
orden; si no, el mismo índice único la frena y sus órdenes terminan en el buzón — un fallo
ruidoso, no una venta perdida en silencio.

**La salida está demostrada**, no afirmada: `electron/printing/ordenDeF4.test.ts` toma la orden
en una réplica que nunca se conecta, le aplica el 2x1, la paga con efectivo y SINPE, comprueba
que `Σ pagos == total` es exacto, rearma el agregado desde la cola del motor de sync para probar
que se podría subir, y **levanta Electron de verdad** para sacar el PDF y confirmar que el
archivo empieza con `%PDF-`. Sin esa última parte, "genera un PDF" sería una afirmación sobre
código que nadie ejecutó nunca.

**La segunda mitad de la fase corrigió la primera.** El cobro, los descuentos y las variantes se
rehicieron después de una prueba de mostrador de dos minutos que encontró tres cosas mal
pensadas — está contado en §5.22, porque las tres son de la misma familia y vale no repetirlas.
Las pasadas siguientes —el menú grande, los grupos repetidos, el clic de más en el cobro y las
tres columnas que la pantalla no llenaba— están en §5.23. Ninguna de esas se veía leyendo el
código: todas aparecieron usando la app con datos de verdad.

Lo que la fase **agregó al puente de datos** y no estaba planeado: las consultas ahora aceptan
**parámetros**. El tablero necesita las órdenes de un día, y sin `where` habría que traer las
cien mil que existen para pintar las treinta de hoy. Los valores van por `?` —nunca
interpolados— y además validados de a uno contra el schema que la consulta declara: es la misma
regla de la lista cerrada de nombres, aplicada a lo que viaja adentro del SQL.

### F5 — Caja + Promociones + Dashboard + Reportes

Turnos, movimientos, arqueo. Motor de promociones: evaluador puro en `@agk/core` + pantalla de
administración. Pulso del día. Reportes históricos por rango. **Gestión de empleados** en
Ajustes: alta, edición, desactivación y cambio de PIN — la única sección que el `employee` no
ve (§5.8). Hasta acá los empleados vienen sembrados desde F1.

> **Salida:** el arqueo de caja cuadra con el reporte de ventas del mismo día de negocio, y un
> 2x1 configurado por el dueño se aplica solo en Tomar Orden, sin red.

**F5 está completa.** Abrir contando el cajón, anotar entradas y salidas, y cerrar contra lo que
debería haber — con las tres decisiones que salieron de construirla anotadas en §5.6. El
esqueleto del servidor existía desde F2 (`open_shift`, `add_cash_movement`, `close_shift` y el
cierre diferido); lo que faltaba era la mitad de arriba, y con ella una consulta que el puente
no tenía: **la de empleados**. Un rastro que ninguna pantalla puede leer —`opened_by`,
`closed_by`, `cancelled_by`— no es un rastro, es una columna (§5.8). El guardia del puente no
desapareció: se volvió más preciso, y lo que ahora no se puede leer es `pin_hash`.

Y apareció una costura sin vigilar: la lista de nombres de consulta existe **dos veces** —el
renderer no puede importar código del proceso principal— y hasta acá nadie comparaba las dos.
Un nombre en el renderer que el main no conoce compila perfecto y deja la pantalla en blanco al
abrirla. Lo cuida `scripts/check-consultas.mjs`, sexto guardia de CI.

**El motor de promociones** llegó completo: el evaluador puro en `@agk/core/promotions/apply.ts`
—37 pruebas, con el determinismo a la cabeza—, la pantalla donde el dueño lo configura, y la
mitad del carrito que lo aplica solo en cada toque. Las cuatro decisiones que salieron de
escribirlo están en §5.16.

**Reportes y el Tablero** cierran la mitad que cuenta. Cinco agregaciones que hace SQLite —no
se traen las órdenes del mes para sumarlas en JavaScript—, todas recortadas por `business_day` y
nunca por `created_at`: una venta de las 00:30 del miércoles es del martes (§5.5), y un reporte
que la ponga en el miércoles no cuadra con el arqueo del turno que la cobró.

Y el criterio de salida quedó **en pantalla**: mirando un solo día, Reportes pone el efectivo
que contó el reporte al lado del que calculó `close_shift`. Si coinciden, no falta ninguna
venta. Si no, la diferencia dice cuánto se quedó sin subir — un dato que antes había que deducir
mirando el buzón.

El Tablero contesta cuatro preguntas y ninguna más: cuánto llevamos hoy, qué está esperando en
el mostrador, si la caja está abierta y qué se está vendiendo. **No repite ninguna cuenta**:
reusa las mismas consultas que abre cada botón, porque un `SELECT` propio "para el dashboard" es
cómo el número de arriba termina diciendo algo distinto del de la pantalla de al lado.

**La gestión de empleados** cierra la fase, y con ella la única celda de la matriz que separa a
los dos roles. Tres decisiones que vale escribir:

**El PIN viaja en claro por el IPC y el hash se calcula en el proceso principal.** No es un
descuido: comprobar que un PIN no lo use nadie más exige leer TODOS los `pin_hash`, y esos no
cruzan al renderer nunca. Es el mismo camino que ya hace el login. La base no puede imponer esa
unicidad —con sal por empleado, el mismo PIN da hashes distintos, así que un índice único sobre
`pin_hash` no detecta nada— y por eso §5.8 se lo encarga a Ajustes; esto es Ajustes cumpliendo.

**Y no se puede cerrar la puerta por dentro.** Sin un dueño activo nadie puede dar de alta,
cambiar un PIN ni reactivar a nadie, y arreglarlo pide entrar a la base de datos. El servidor no
lo impide —las policies miran el JWT de quien escribe, no el estado que queda— así que lo impide
el cliente: no se desactiva ni se baja de rol al último dueño activo, y nadie se desactiva a sí
mismo.

**El PIN no se muestra nunca, ni el propio.** De un hash no se vuelve. Si alguien lo olvidó, el
dueño le pone uno nuevo — que además es lo correcto: un PIN que alguien más pudo leer dejó de
ser de esa persona.

#### El bug que vaciaba pantallas en silencio

Salió de usar la app, no de la suite, y es el peor que ha tenido este puente.

**La misma fila se valida dos veces, en dos procesos, con dos schemas.** El main la lee de
SQLite y la valida con el schema de la FILA, que además la transforma al dominio: entra
`{ device_id, seq }` y sale `{ numero }`. Lo que cruza el IPC es esa salida, y el renderer la
vuelve a validar — porque lo que cruza una frontera se valida (§11).

Pasarle al renderer el schema de la fila parece lo natural y es exactamente lo que no funciona:
espera `device_id`, recibe `numero`, y **descarta todas las filas**. La pantalla queda vacía, sin
ningún error visible, con la base llena. El tablero de órdenes estuvo así **desde F4**; la caja
decía "cerrada" con la caja abierta; y las promos, los empleados y los turnos de F5 nacieron con
el mismo defecto. Lo que sí funcionaba —el Tablero, los reportes— era lo que por casualidad no
transformaba nada.

Se cerró en tres capas, porque una sola no alcanza:

1. **El tipo.** `useConsulta` pide `ZodType<T, T>` —entrada igual a salida—, así que un schema
   con `transform` ya no compila. El compilador señaló los ocho lugares.
2. **El guardia.** `consultas.test.ts` pasa una fila cruda de ejemplo por el schema del main y
   comprueba que el del renderer acepta lo que salió, para **las dieciocho** consultas. Un
   renglón que falte lo dice otro test.
3. **El síntoma.** Una fila descartada en el renderer ya no se calla: la pantalla dice que los
   datos no tienen la forma que espera. Del otro lado sigue siendo indulgente a propósito —una
   fila rota no puede tumbar el catálogo—; acá un descarte es siempre un bug.

#### Dos pruebas que solo pasaban el día que se escribieron

Salieron del deep-check de esta tanda y valen por lo que enseñan.

`anulacionReal.test.ts` tenía el día de negocio **clavado a mano** (`'2026-09-02'`). Al día
siguiente `open_shift` —que abre con `now()`— ya no adoptaba esa orden, porque la adopción es
por `business_day` (§5.6): `cash_sales` salía en cero y la prueba fallaba sin que nada estuviera
roto. Y `cierreRealDiferido.test.ts` calculaba el día con `toISOString().slice(0, 10)`, que es
el día de **Greenwich**: entre las 6 de la tarde y la medianoche en Costa Rica ya es el día
siguiente allá. Las dos usan ahora `businessDayOf`, que es la función que el servidor tiene
espejada en SQL con su test de paridad detrás.

La tercera era más fina: el mismo test leía el rastro de estados `order=changed_at` **mezclando
dos relojes** — el `pending` con la hora de esta PC (va en el payload de `create_order`) y los
otros dos con el `now()` del servidor, porque no mandaba `changedAt`. Con la PC apenas
adelantada, el rastro salía `preparing, pending, ready`. El cliente de verdad manda siempre el
suyo, del reloj corregido; el test no lo hacía, y por eso probaba una forma de payload que la
app no usa.

### F6 — Endurecimiento y despliegue

Updater, firma de código, empaquetado NSIS, pruebas de corte de luz.

> **Salida:** instalable en la PC del negocio, actualizable, y sobreviviendo a un apagón a
> media orden sin corromper la base.

**El apagón está probado y no a mano** (`apagon.test.ts`): un proceso de verdad escribe
órdenes contra una réplica de verdad y se lo mata con SIGKILL **desde adentro de una
transacción**, con la cabecera escrita y sus líneas todavía no. Al reabrir se exige lo mismo
que el negocio necesita: la base íntegra, todas las órdenes que SQLite había confirmado, y
ninguna partida por la mitad.

Lo de "desde adentro" no es un detalle. La primera versión mataba el proceso entre dos
transacciones y pasaba **también con la atomicidad rota a propósito** — o sea que no probaba
nada. Se arregló haciendo que el hijo avise desde el medio de la transacción; con eso, sacarle
el `writeTransaction` hace fallar el test, que es la única forma de saber que sirve. Es el
mismo principio de `depcruise:verify` aplicado a la durabilidad.

Lo que ese test **no** prueba, y conviene tenerlo escrito: que el disco de la PC diga la
verdad cuando le piden un fsync. `synchronous = FULL` le ordena a SQLite esperar al disco; si
el disco miente, ninguna línea de código lo arregla. Eso es hardware y se cubre con una UPS.

**El instalable existe y está probado.** `pnpm dist` produce `Apple Green Setup <version>.exe`
(~106 MB) con su `.blockmap` para el diferencial y el `latest.yml` que lee el updater — sha512,
tamaño y las notas de `release-notes.md`. El `app-update.yml` que queda instalado lleva
owner/repo/provider/private **y ningún token**, como debe ser.

Verificado sobre el paquete armado, no sobre el código: que `better-sqlite3` cargue y escriba
con el Electron del propio paquete (ABI 146), que las dos piezas nativas queden fuera del asar,
y que la CSP del HTML empaquetado sea la que se espera.

**La firma de código sigue sin comprarse**, así que Windows SmartScreen advierte una vez por
instalación ("Editor desconocido" → Más información → Ejecutar de todas formas). No afecta a
la integridad: el updater verifica el sha512 de cada release, y eso es lo que impide instalar
un archivo alterado. La firma agrega la identidad del editor, no la integridad del paquete —
cuando se compre el certificado son tres líneas en `electron-builder.yml` y nada más cambia.

---

## 9. Reparto entre tres

Desde F2 en adelante (F0 y F1 son conjuntas):

| | Responsable de | Por qué |
|---|---|---|
| **A** | `packages/db`, `packages/core`, sync (`agrupar`, `conector`, `cierreDiferido`), proceso main, auth/PIN, zona horaria, puerto de impresión, updater, **Ajustes** (incluida la gestión de empleados), **evaluador de promociones** | El riesgo alto y lo que más contexto exige. Ajustes va acá porque es la cara de sus propios motores: diagnóstico, reconciliación, impresora, updates. El evaluador es dominio puro: misma casa que `money.ts` |
| **B** | `@agk/ui-glass` (dueño del kit), **Productos**, **Tomar Orden**, **admin de promociones** | Catálogo → carrito: la parte con más superficie de componentes |
| **C** | **Órdenes**, **Caja**, **Dashboard**, **Reportes** | Tablero, tiempos, arqueo y agregaciones — todo lo que cuenta y muestra |

El motor de promociones se parte en dos a propósito: **A escribe el evaluador** (función pura,
`applyPromotions`), **B escribe la pantalla** donde el dueño configura las promos y la
integración con el carrito. La frontera entre ambos es el tipo `PromotionRule`, que se congela
en F1 aunque el motor llegue en F5.

**Caja se parte por la misma costura.** C escribe las pantallas; **A escribe el diferido del
cierre en `electron/sync/cierreDiferido.ts`** (§5.6), porque esa dependencia con la cola es
infraestructura, no una feature. Es el principio del §3 aplicado: una rebanada no es dueña de
la cola.

`cash/expected.ts` sigue existiendo, pero **solo para mostrar**: mientras el turno está
abierto, la pantalla necesita decir cuánto debería haber en el cajón, y eso se calcula en local
con la réplica. **El número que se GUARDA lo calcula el servidor**, dentro de `close_shift`,
con las órdenes que llegaron. Guardar el del cliente cerraría un arqueo que cuadra en la PC y
no en los reportes cuando una venta se quedó en el buzón — el mismo "la caja no cuadra con el
reporte" que el §5.6 quiere evitar.

### Por qué el reparto queda parejo aunque las listas no lo parezcan

A carga más nombres, pero casi todo lo suyo se concentra en **F1 y F2**, mientras B y C
todavía tienen poco que hacer. Después se invierte: A queda con el evaluador y Ajustes
mientras B y C se llevan F3, F4 y F5 enteras. El reparto es parejo en el tiempo, no en el
largo de la lista.

Funciona porque las rebanadas no se importan entre sí: tres ramas, casi cero conflictos.

**Los únicos archivos compartidos son `app/navigation.ts` y `electron/sync/agrupar.ts`** — un
renglón por feature en cada uno. Se acuerdan por PR, nunca se editan sin avisar.

---

## 10. Flujo de trabajo

- `main` protegido. Nadie empuja directo.
- Ramas: `feat/<rebanada>-<cosa>`, `fix/<rebanada>-<cosa>`.
- PR con **una aprobación** antes de fusionar.
- CI obligatorio en cada PR:

```bash
pnpm verificar
```

Que hoy es `typecheck && lint && test && depcruise && depcruise:verify` mas los cuatro
guardias de estilo (`check-tokens`, `check-ejes`, `check-shells`, `check-diseno`) y el de
la costura del puente (`check-consultas`).

La paridad Postgres ↔ réplica local **no se sumó como paso aparte**: vive en
`packages/db/src/parity.test.ts` y ya corre dentro de `pnpm test`. Un paso más en esta línea
sería una segunda lista que puede quedarse vieja, que es justo lo que el CI evita ejecutando
esta línea y no una copia.

`pnpm depcruise` verifica las reglas de dependencia del §3 con **dependency-cruiser**.
`pnpm depcruise:verify` es el paso que casi nadie pone: escribe violaciones a proposito y
exige que cada regla las detecte. Una regla mal escrita pasa el CI en verde sin proteger nada;
esto es lo que lo impide. Las
reglas que dependen de que alguien las note en una revisión se violan en la tercera semana;
esta las convierte en un error de CI. La estrategia completa está en
[`TESTING.md`](./TESTING.md).

### Entornos

**Dos proyectos de Supabase: `dev` y `prod`.** Los tres devs trabajan contra `dev` y pueden
borrar y resembrar sin miedo. `prod` solo recibe migraciones ya fusionadas a `main`.

Con un solo proyecto compartido, el primero que corra un `db:push` con una migración a medio
hacer rompe a los otros dos. Cuesta $0 en tier free.

`pnpm db:seed` carga un catálogo de prueba en `dev` — los mismos datos para los tres, para
que los fallos sean comparables.

Las convenciones vinculantes viven en tres documentos y en ninguno más: este README (§3 y
§11), [`TESTING.md`](./TESTING.md) y [`DESIGN_RULES.md`](./DESIGN_RULES.md). Si una regla
estorba, se discute y se cambia el documento — no se ignora en un PR.

### Comandos

```bash
pnpm install                # instalar todo el workspace
pnpm dev                    # la app de escritorio (Electron)
pnpm build:app              # arma los tres procesos en apps/kiosk/out/
pnpm preview:app            # abre lo que armó build:app, cargando desde file://
pnpm app                    # solo el renderer, en un navegador: iterar sin Electron
pnpm verificar              # lo que corre el CI: el CI ejecuta ESTA línea, no una copia
pnpm typecheck              # TS en todos los paquetes
pnpm test                   # Vitest en todos los paquetes
pnpm lint
pnpm depcruise              # fronteras del §3
pnpm depcruise:verify       # que esas reglas fallen cuando deben fallar
pnpm check-tokens           # ningún color crudo fuera de la capa de primitivos
pnpm check-ejes             # que los cuatro ejes de tema sigan vivos
pnpm check-shells           # que una vista no dibuje cromo
pnpm check-diseno           # los 7 puntos mecanicos de la revision de DESIGN_RULES
pnpm check-consultas        # que las dos listas de consultas —main y renderer— digan lo mismo
pnpm banco                  # banco de pruebas del kit y de los dos shells

node scripts/usar-abi.mjs node|electron   # deja el binario nativo de SQLite listo
                            # para quien va a arrancar. Lo corren solos `dev`,
                            # `preview:app`, `test` y el empaquetado; a mano solo
                            # hace falta si se arranca Electron sin pasar por ellos

# Todavía no existen. Llegan con su fase; están acá para que el contrato de
# comandos se acuerde una sola vez y no se reinvente en F1.
pnpm db:new <nombre>        # F1 — nueva migración de Supabase
pnpm db:push                # F1 — aplicar migraciones
pnpm db:types               # F1 — regenerar database.types.ts
pnpm db:check-parity        # verificar paridad Postgres ↔ local (también corre en pnpm test)
pnpm package:app            # F6 — arma la carpeta sin instalador, para probarla
pnpm dist                   # F6 — el instalador NSIS, sin publicar
pnpm release                # F6 — build + publicar en GitHub Releases
```

Los tres de F6 escriben en `%LOCALAPPDATA%/AppleGreenKiosk/release/<version>/` y **no** en
el repo: el proyecto vive dentro de OneDrive, que retiene handles sobre lo que sincroniza y
hace fallar con EPERM el `rename` con el que electron-builder termina. Además evita
sincronizar 400 MB de binarios de Electron por cada build.

---

## 11. Convenciones

- **TypeScript estricto.** Sin `any`. Sin `@ts-ignore` sin comentario que lo justifique.
- **Zod en toda frontera**: IPC, respuestas de red, datos leídos de SQLite. Dentro del
  proceso, los tipos alcanzan.
- **Se testea la lógica pura**, no los componentes: todo `.ts` que no exporta React lleva
  test. Es lo que evita que un compañero rompa el cálculo de totales sin enterarse. Las
  convenciones de prueba están en [`TESTING.md`](./TESTING.md) y **no se repiten acá**, para
  que no puedan divergir. Lo que nunca se recorta está en su §14.
- **Los comentarios explican el porqué, no el qué.** El demo es el modelo a seguir en esto:
  cada decisión no obvia lleva su justificación al lado.
- **Sin texto de interfaz en el main.** El main emite estados y clases de error; los textos
  que ve el usuario se deciden en el renderer.
- **Todo cambio visual pasa la lista de [`DESIGN_RULES.md`](./DESIGN_RULES.md).** Son 18
  reglas del cliente para que la app no parezca hecha con IA. No se negocian en un PR.
- **Ningún color crudo dentro de un componente.** Se usan tokens semánticos; el componente pide
  un rol, nunca un valor. Es lo que permite que la app se personalice sin reescribirla, y lo que
  hará posible el kiosko de autoservicio reusando estos mismos componentes con otra densidad.
  La arquitectura está en `DESIGN_RULES.md` → *Multitemas*, y la verifica el CI.
- **Una vista dibuja contenido, nunca cromo.** Sin márgenes que esquiven el sidebar, sin anchos
  asumidos: la app tiene dos shells y el kiosko futuro usará el segundo. `DESIGN_RULES.md` →
  *Shells*.

---

## 12. Decisiones y riesgos

### Reglas de negocio — todas cerradas

Respondidas por el dueño. **No queda ninguna abierta.**

| Tema | Decisión | Consecuencia |
|---|---|---|
| IVA 13% | **Ya incluido en el precio del menú** | No se calcula nada. `tax_total = 0` |
| Servicio 10% | **No se cobra** | No existe la columna ni la regla |
| Redondeo a moneda | **No.** Si son 1695, se pagan 1695 | Ninguna operación produce fracciones |
| Factura electrónica | **No emite** | Fuera de alcance, ahora y en el plan |
| Reporte de IVA contenido | **No se construye** | Fuera de alcance |
| Descuentos | **Sí, poco frecuentes** (2x1, montos) | Tabla `OrderDiscount` en F4 (§5.16) |
| Descuentos: quién aplica | **Los dos roles** | Sin permiso especial; `applied_by` da la trazabilidad |
| Motor de promociones | **Sí, se construye** | F5, sobre la misma tabla de F4 (§5.16) |
| 2x1 con variantes pagas | **Se regala la unidad más barata completa** | Regla del motor (§5.16) |
| Cobrar sin turno de caja abierto | **Sí se puede.** Se avisa, y al abrir caja las órdenes se adjudican | `Order.shift_id` opcional (§5.6) |
| Qué puede hacer el `employee` | **Lo mismo que el dueño**, salvo gestionar empleados | Matriz de §5.8; el control es el rastro, no el permiso |
| Anular una orden | **Cualquiera de los dos roles** | `cancelled_by` + `OrderStatusHistory` (§5.12) |

**La última en cerrarse.** Un POS no bloquea una venta por un trámite interno: si el dueño
olvidó abrir caja y hay fila, se vende igual. Las reglas de adopción están en §5.6.

**Las tres primeras juntas son las que permiten §5.15** — el dinero como entero — que elimina
toda una clase de errores de punto flotante.

### Riesgos técnicos

| Riesgo | Estado | Dueño |
|---|---|---|
| Spike de PowerSync | **Cumplido.** F2 desbloqueada ([`SPIKE.md`](./SPIKE.md)) | A, hecho en F0 |
| RPC obligatorio para tablas de dinero (§5.11) | **Probado:** el INSERT directo da 403 por RLS | A, hecho en F0 |
| Sesión offline con token vencido | **Cerrado en F2.** El token se renueva solo al volver la red; `diaSimulado.test.ts` le corre la fecha a la sesión para vencerlo durante el corte y exige que la cola se vacíe sin que nadie teclee el PIN | A, hecho en F2 |
| Firma de código (certificado OV, ~$200–400/año) | **Decisión del cliente, pendiente.** El instalador sale sin firmar y SmartScreen advierte una vez | Cliente |
| Rendimiento del glass en la PC real | Sin medir. Ya hay app de escritorio con la que medirlo | Todos, F0 |
| Respaldo con una sola PC | Ver abajo | A, F6 |
| Impresora: modelo y ancho de papel | Sin comprar | Cliente |
| **ABI nativo del binario de SQLite** | **Cerrado en F6:** Electron fijado en 42, y cada entrada pide su ABI antes de arrancar (`scripts/usar-abi.mjs`). Ver abajo | A |

**Sobre el ABI nativo, que es lo que decidió la versión de Electron.**

`better-sqlite3` se distribuye como binario precompilado, y hay uno distinto por cada ABI: el
de Node (137 en Node 24) y el de cada Electron. Son incompatibles entre sí, y los dos se leen
del mismo archivo — `node_modules/better-sqlite3/build/Release/better_sqlite3.node` —, así que
no se pueden tener los dos puestos:

- `pnpm test` corre en Node y necesita el de **Node**.
- El instalador corre en Electron y necesita el de **Electron**.

electron-builder debería encargarse: llama a `@electron/rebuild` y hasta anuncia *"installing
native dependencies / completed"*. **En este workspace no hace nada**, porque con pnpm el
módulo vive en el `node_modules` de la raíz y `@electron/rebuild` busca en `apps/kiosk`. No
encuentra qué reconstruir, no se queja, y el empaquetador copia tranquilo el binario de Node
adentro del instalador. El resultado es un .exe que arranca, abre la ventana y muere al abrir
la base — con todos los tests en verde, porque los tests corren en Node.

```
The module '...better_sqlite3.node' was compiled against a different Node.js version
using NODE_MODULE_VERSION 137. This version of Node.js requires NODE_MODULE_VERSION 146.
```

**La primera solución arregló el empaquetado y rompió el desarrollo.** `scripts/empaquetar.mjs`
bajaba el prebuild de Electron, empaquetaba, y en un `finally` restauraba el de Node "para que
corran los tests". Correcto para los tests y equivocado para todo lo demás: **`pnpm dev`
también corre en Electron**. Así que después de armar un instalador, la app en desarrollo
arrancaba, abría la ventana, y `new PowerSyncDatabase` reventaba.

Y no se ve. `abrirYConectar` atrapa el error, escribe una línea en la consola del main y
devuelve `false`; la app sigue viva con `replica = null`, o sea sin catálogo, sin hashes de PIN
y sin dónde escribir una orden. La pantalla no dice "la base no abrió": dice que el negocio no
tiene productos. **Un menú vacío parece un dato**, y ese es el fallo entero.

**No hay un estado correcto en el que dejar el binario** — depende de quién lo abra después—,
así que ya no se intenta adivinar. Cada entrada declara contra qué ABI corre y lo pone al
arrancar, vía `scripts/usar-abi.mjs`:

| Entrada | Pide |
|---|---|
| `pnpm dev`, `pnpm preview:app` | Electron |
| `pnpm test`, `pnpm db:check-parity` | Node |
| `pnpm package:app` / `dist` / `release` | Electron, desde `empaquetar.mjs` |

Los dos binarios quedan cacheados en `node_modules/.cache/agk-abi/`, así que el cambio es una
copia de 1.9 MB — **0,18 s** — y no una descarga. Solo la primera vez de cada uno baja de la red.
Si un proceso tiene el `.node` cargado, la copia falla con EPERM y el script lo dice con esas
palabras, en vez de dejar el error de Windows suelto.

Lo comprueban dos tests en `empaquetado.test.ts`, y la regla mira **lo que el script invoca**,
no una lista escrita a mano: un `dev:loquesea` nuevo que llame a `electron-vite dev` queda
cubierto el día que alguien lo escriba. Rompiendo a propósito el `dev` de `apps/kiosk` el test
falla, y de paso encontró un segundo caso que nadie había mirado: `pnpm db:check-parity`
también corre vitest y tampoco pedía el ABI de Node.

**Y por eso Electron quedó en 42 y no en 44.** Los prebuilds de `better-sqlite3` llegan hasta
Electron 42 (ABI 146); con Electron 44 (ABI 149) no hay binario que bajar. Las otras dos
salidas se evaluaron y se descartaron:

| | Por qué no |
|---|---|
| **Compilar desde fuente** | Pide el workload C++ de Visual Studio (~7 GB) en **toda** máquina que arme el instalador, y suma minutos a cada build. El día que haya que sacar una corrección urgente, el build no puede depender de eso |
| **Backend `node:sqlite`** | El propio SDK lo declara *"not currently tested and highly unstable"*. Es la base de datos de un POS |

Antes de subir la versión mayor de Electron: comprobar que existe el prebuild del ABI nuevo.
Va escrito también en `electron-builder.yml`, al lado de la versión.

**Y una segunda cosa que solo se vio empaquetando: la CSP.** El main pone una política por
cabecera y el HTML del build lleva otra en un `<meta>`, porque `onHeadersReceived` **no se
dispara para `file://`** — o sea que en la app instalada manda la meta, y solo la meta. A la
meta le faltaba `agk-img:`, el esquema propio que sirve las fotos del catálogo: en desarrollo
se veían todas, y en la app instalada el menú salía entero sin una sola imagen. Las dos
políticas ahora las compara `csp.test.ts`, incluido lo que la cabecera deja bajo un ternario.

**Sobre el respaldo:** Supabase es el respaldo, pero solo de lo que ya sincronizó. Si el
disco muere con órdenes offline pendientes, esas órdenes solo existen en ese disco. Por eso
§5.18: `db.backup()` nocturno, siete copias en `userData/backups/`, y una de ellas copiada a la
carpeta de OneDrive del negocio. No es paranoia — es una sola PC en un negocio.

---

## 13. Proyectos de referencia

| Proyecto | Para qué sirve |
|---|---|
| `Apple Green Kiosk` (demo) | Arquitectura feature-sliced, patrón de cola offline, 31 migraciones de Supabase, edge function `auth-pin`, updater. **No borrar.** |
| `pos-modern-v2` | Sync a mano en Electron, manejo de SQLite con WAL y recuperación tras apagón, impresión térmica, empaquetado NSIS |
| `UI_Components/glassmorphism` | Kit visual de origen: tokens, botones, cards, inputs, sidebars, wireframes |

Dos advertencias sobre los referentes:

1. **`pos-modern-v2` tiene el schema duplicado** — Prisma para Postgres, DDL a mano en
   `electron/db.ts` para SQLite, sin nada que los compare. No copiar ese patrón; es la razón
   de existir de `check-parity` (§5.4).
2. **El demo decidió no diferir el catálogo offline** a propósito. Si el motor de sync nuevo
   lo encola por defecto, hay que bloquearlo explícitamente.
