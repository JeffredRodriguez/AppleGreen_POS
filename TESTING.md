# Estrategia de pruebas

Documento vinculante. Complementa `README.md`.

La pregunta que responde este documento no es "¿cómo escribimos tests?", sino **"¿qué tiene
que ser imposible que se rompa sin que nos enteremos?"**. Todo lo que sigue sale de esa
pregunta.

---

## 1. Qué se prueba y qué no

**Se prueba** lo que puede estar mal sin que nadie lo vea:

- Aritmética de dinero.
- Cortes de tiempo (día de negocio, turno).
- Permisos por rol.
- Todo lo que atraviesa la frontera offline: cola, reintentos, idempotencia.
- Invariantes de datos que, si se violan, dejan la base inconsistente para siempre.

**No se prueba**:

- Componentes de React por su marcado. Un test que afirma que existe un `<div>` se rompe
  cada vez que alguien cambia el diseño y nunca atrapó un bug.
- El kit visual. Se revisa mirándolo.
- Código de terceros.
- Getters, mapeos triviales, barrel files.

**La métrica no es cobertura.** Es esta regla: **todo archivo `.ts` que no exporta React
tiene test.** Es binaria, se verifica en CI, y no admite discusión sobre porcentajes.

---

## 2. Las capas

| # | Capa | Herramienta | Cuándo corre |
|---|---|---|---|
| 1 | Dominio puro (`@agk/core`) | Vitest | Cada PR |
| 2 | Paridad (TS↔SQL, PG↔local) | Vitest + pg local | Cada PR |
| 3 | Lógica de rebanada | Vitest | Cada PR |
| 4 | Contratos (Zod en fronteras) | Vitest | Cada PR |
| 5 | Frontera de dependencias | dependency-cruiser | Cada PR |
| 6 | Sincronización | Vitest + servidor simulado | Cada PR |
| 7 | Extremo a extremo | Playwright (Electron) | Nocturno + pre-release |
| 8 | Resiliencia | Manual guiado | Pre-release |

Las capas 1 a 6 tienen que correr en **menos de 30 segundos en total**. Una suite lenta se
deja de correr, y una suite que no se corre no existe.

Los 30 segundos cuentan las pruebas, no el arranque del Postgres que necesitan las capas 2 y 6.
Ese contenedor se levanta una vez por corrida de CI y se reutiliza; si levantarlo por test se
vuelve la norma, la suite pasa de segundos a minutos y deja de correrse.

---

## 3. Capa 1 — Dominio puro

El corazón. Sin React, sin Electron, sin red, sin base de datos. Una función y un `expect`.

### `money.ts`

Aquí vive el dinero del negocio.

**El dinero es `integer` de colones enteros** (README §5.15). Sin IVA que calcular, sin
servicio y sin redondeo a moneda, no queda ninguna operación que produzca fracciones. Eso
elimina de raíz los tests de error de punto flotante — la aritmética es exacta por
construcción, no por cuidado.

```
✓ line_total = (precio_unitario + Σ deltas_de_variante) × cantidad
✓ subtotal = Σ line_total
✓ el orden de las líneas no altera el subtotal
✓ cantidad 0 no aporta
✓ delta de variante negativo nunca deja la línea bajo cero
✓ total = subtotal − discount_total
✓ tax_total siempre 0
✓ Σ line_total == subtotal            (invariante)
✓ todo monto devuelto es entero       (Number.isInteger)
```

Descuentos:

```
✓ descuento por monto se aplica tal cual
✓ descuento por porcentaje se redondea al colón más cercano AL APLICARLO
✓ 10% de 1695 → 170, no 169,5
✓ discount_total == Σ OrderDiscount.amount     (invariante)
✓ el descuento nunca supera el subtotal
✓ total nunca es negativo
✓ un 2x1 registra el precio de la unidad regalada con sus variantes (README §5.16)
✓ descuentos de línea y de orden se acumulan sin doble conteo
```

**Prueba basada en propiedades**, con miles de órdenes generadas:

```
∀ orden:  Σ pagos == total            (comparación EXACTA, no aproximada)
∀ orden:  total >= 0
∀ orden:  todos los montos son enteros
```

Con enteros, `Σ pagos == total` es una igualdad de verdad. Es la razón por la que esa
decisión de tipo vale más que cualquier test que podríamos haber escrito para compensarla.

El efectivo y su vuelto:

```
✓ un billete más grande que la cuenta paga la cuenta y devuelve el resto
✓ pagar justo no deja vuelto
✓ pagar de menos entra tal cual y no devuelve nada (es un pago parcial)
✓ lo aplicado nunca pasa de lo que se debía, para que Σ pagos == total siga exacto
✓ las sugerencias son el monto justo primero, después los billetes que alcanzan
✓ incluye el millar de arriba, que no es ningún billete: ₡3 712 se paga con ₡4 000
```

**El cuarto es el que arregla un bug real.** ₡5 000 sobre una cuenta de ₡4 950 anotaba el
billete entero como pago, la resta daba −50, y la pantalla decía "se pasó" con el botón de
cobrar apagado — una venta de todos los días que el sistema no dejaba hacer. Y guardar el
billete descuadraría el arqueo **todas las noches** por el vuelto de cada venta (README §5.22).

### `printing/aTexto.ts`

La maqueta del papel. Se prueba acá y no mirando un PDF porque los dos adaptadores —la vista
previa de hoy y el ESC/POS de cuando llegue el hardware— tienen que sacar **el mismo papel**.

```
✓ 58 mm son 32 columnas y 80 mm son 48
✓ ningún renglón pasa del ancho del papel, en los dos anchos
✓ el monto queda pegado a la derecha
✓ con una etiqueta larguísima se recorta la ETIQUETA, nunca el monto
✓ envolver parte por palabras; una palabra que no cabe se parte
✓ el número va arriba, que es lo que se lee en voz alta
✓ las variantes y las notas van sangradas bajo su línea
✓ el pago dividido sale como dos renglones
```

El segundo es el que importa: la grilla no se estira, y un renglón de más ancho corre el monto
de lugar en todos los de abajo.

### `promotions/apply.ts`

El evaluador del motor (README §5.16). Función pura: carrito + promos + instante → descuentos.

Un tipo de regla a la vez:

```
✓ buy_x_get_y: 2x1 con 2 unidades → 1 gratis
✓ buy_x_get_y: 2x1 con 3 unidades → 1 gratis, no 1,5
✓ buy_x_get_y: 2x1 con 4 unidades → 2 gratis
✓ buy_x_get_y: 1 sola unidad → sin descuento
✓ buy_x_get_y: se regala la unidad más barata, completa con sus variantes
✓ percent_off sobre categoría: no toca productos de otra categoría
✓ amount_off sobre la orden: se aplica una vez, no por línea
✓ combo_price: solo si están todos los productos del combo
```

Vigencia:

```
✓ promo inactiva no aplica
✓ fuera del rango de fechas no aplica
✓ día de la semana equivocado no aplica
✓ fuera de la franja horaria no aplica
✓ en el borde exacto de inicio SÍ aplica
✓ en el borde exacto de fin SÍ aplica
✓ la vigencia se evalúa contra la hora local del negocio, no UTC
```

Combinaciones — la parte que rompe los motores de promociones:

```
✓ dos promos apilables se aplican ambas
✓ una promo no apilable excluye a las demás
✓ el orden de evaluación respeta priority, luego id
✓ el mismo carrito produce SIEMPRE el mismo resultado  (determinismo)
✓ el orden en que se agregaron los productos no altera el resultado
✓ promos que suman más que el subtotal → total 0, nunca negativo
✓ una línea ya descontada a mano no recibe la misma promo dos veces
```

**El test de determinismo es el más importante.** Si dos evaluaciones del mismo carrito dan
totales distintos, dos cajeros cobran distinto por el mismo pedido y nadie puede reproducir el
problema después.

**Los 37 corren desde F5**, y la lista creció en tres renglones que salieron de escribirlo:

```
✓ una franja de 22:00 a 02:00 aplica a las once de la noche
✓ un combo más caro que sus partes no descuenta, tampoco cobra de más
✓ el orden en que llegan las promos tampoco altera el resultado
```

El primero es una falla que nadie habría reportado: con la comparación ingenua —`hhmm >= desde
&& hhmm <= hasta`— una franja que cruza la medianoche **no aplica nunca**, y una promo que no
se activa jamás se ve igual que una noche sin clientes.

Y **"una línea ya descontada a mano no recibe la misma promo dos veces"** se probó de la única
forma en que la firma congelada lo permite: el evaluador no ve los descuentos manuales —no
están en el carrito que recibe— así que lo que garantiza es que una promo emite **como mucho
una fila por línea**. La otra mitad la cubre `carrito.ts`, que vuelve a evaluar desde cero en
cada toque en vez de acumular; eso tiene sus propios tests en la capa 3.

### `time.ts`

```
✓ 2026-08-27 14:00 CR            → '2026-08-27'
✓ 2026-08-28 00:30 CR            → '2026-08-27'   (antes del corte)
✓ 2026-08-28 04:59:59 CR         → '2026-08-27'   (borde inferior)
✓ 2026-08-28 05:00:00 CR         → '2026-08-28'   (borde exacto)
✓ 2026-08-28 05:00:01 CR         → '2026-08-28'
✓ entrada en UTC produce el mismo día que la misma instancia en local
✓ 29 de febrero de año bisiesto
✓ cambio de mes y de año en el corte
```

Los bordes exactos son obligatorios. Un `<` en lugar de `<=` mueve las ventas de las 5:00 am
al día anterior y nadie lo nota hasta el cierre de mes.

### `roles.ts`

La matriz completa, las dos filas, todas las columnas (README §5.8).

```
✓ employee y owner obtienen el MISMO resultado en todo salvo empleados
✓ employee NO puede gestionar empleados
✓ employee NO puede cambiar el PIN de nadie
✓ owner sí puede
✓ employee SÍ puede: editar precios, ver reportes, abrir y cerrar turno, anular
✓ un rol desconocido no obtiene ningún permiso   (falla cerrado)
```

**El quinto existe para que no vuelva a apretarse por descuido.** La matriz de este proyecto
es deliberadamente casi plana: en un negocio de dos personas, un permiso que el empleado no
tiene obliga al dueño a estar presente para todo. El control es `applied_by`, `cancelled_by`,
`closed_by` — el rastro, no la puerta.

**Falla cerrado** es la otra clave: si mañana aparece un tercer rol —o las sucursales— y
alguien olvida agregarlo a la matriz, el resultado es "sin permisos", no "con todos".

---

## 4. Capa 2 — Paridad

Dos tests que existen porque el proyecto tiene dos fuentes de verdad y las dos pueden
separarse en silencio.

### 4.1 `businessDayOf` en TypeScript == en SQL

La misma tabla de casos del §3 se corre contra la función SQL en un Postgres local, y se
compara el resultado con el de TypeScript.

```ts
for (const caso of CASOS_DIA_DE_NEGOCIO) {
  const ts  = businessDayOf(caso.instante);
  const sql = await pg`select business_day_of(${caso.instante})`;
  expect(sql).toBe(ts);
}
```

**Por qué existe:** la app calcula el día al crear la orden; los reportes agrupan por él en
la base. Si divergen en un caso borde, los totales del mes se corren de a una venta y la
diferencia aparece como "la caja no cuadra".

### 4.2 Schema Postgres == schema local

`pnpm db:check-parity` compara los modelos de Prisma contra el `AppSchema` local: tablas
presentes, nombres de columna, tipos compatibles.

```
✓ toda tabla sincronizada de Prisma existe en AppSchema
✓ toda columna existe en ambos lados
✓ los tipos son compatibles (integer→integer, timestamptz→text, boolean→integer)
✓ ninguna columna de dinero es 'real' en ningún lado   (README §5.15)
✓ toda tabla local-only está declarada como tal, no filtrada por olvido
```

**Por qué existe:** es exactamente el drift que hoy tiene `pos-modern-v2`, donde el schema de
Postgres vive en Prisma y el de SQLite está escrito a mano sin nada que los compare.

---

## 5. Capa 3 — Lógica de rebanada

Todo `.ts` de feature que no sea React. Ejemplos concretos:

| Archivo | Qué prueba |
|---|---|
| `orders/tablero.ts` | El orden del tablero —por estado y después la más vieja arriba, porque al revés la que lleva veinte minutos se hunde sola a medida que entran otras—, el tono de la espera, y que el siguiente paso salga de la tabla de transiciones de `@agk/core` y no de una copia |
| `printing/cola.ts` | De a uno y en orden; que lo reintentable se reintente y lo que no va a funcionar nunca no; que se rinda sin quedarse trabada, y que una excepción del adaptador no deje de imprimir todo lo que venga detrás |
| `take-order/carrito.ts` | Agregar, quitar, cambiar cantidad, variantes, **misma línea vs. línea nueva**, y los descuentos: que un porcentaje de línea use la línea como base y no el subtotal —con una sola línea los dos números coinciden, así que la prueba fácil no lo encuentra— y que sacar una línea se lleve sus descuentos, o el total puede quedar negativo. Y desde F5, `conLasPromos`: que reevaluar no acumule, que el id del descuento automático **no cambie** mientras la promo siga aplicando (es su clave de idempotencia), y que una cortesía del 100% deje a la promo sin lugar en vez de reventar `orderTotals` |
| `products/promociones.ts` | Que una promo se pueda **leer**: "Lleve 2, pague 1 en Batido verde", "martes, de 14:00 a 17:00". Es la mitad del argumento por el que el motor es una unión cerrada (§5.16), y el único lugar donde un 2x1 con el producto equivocado se ve **antes** de guardarse |
| `caja/arqueo.ts` (en `@agk/core`) | `expected = apertura + ventas_en_efectivo + Σ movimientos`, **para mostrar** mientras el turno está abierto; el que se guarda lo calcula `close_shift`. Y el conteo del cajón: que el monto salga del desglose y no de un campo aparte |
| `cash/turno.ts` | Lo que decide la pantalla: contar sin romperse mientras alguien corrige un renglón, y que la diferencia **no diga nada** hasta que se cuente algo — cero contado sobre ¢187 400 no es "faltan ¢187 400", es que todavía no empezó |
| `reportes/rango.ts` (en `@agk/core`) | Rangos preestablecidos sobre día de negocio, y **aritmética de texto, no de `Date`**: un día de negocio ya es una fecha resuelta, y convertirlo a instante para restarle 24 horas es cómo se pierde un día dos veces al año. Que "siete días" sean siete y no ocho; que el día sin ventas aparezca igual en la serie; y que el título del reporte no pase por ninguna zona horaria — `toLocaleDateString` sobre `'2026-09-02'` dice "1 de septiembre" en Costa Rica |
| `reports/grouping.ts` | Agrupación por producto, categoría, empleado. **Aterrizó como SQL**: las cinco agregaciones las hace SQLite y lo que se prueba es el `where` —que ninguna recorte por `created_at`, que lo vendido excluya las anuladas y lo cobrado no— porque ahí es donde el reporte deja de cuadrar con el arqueo |
| `products/catalogo.ts` | Qué se ve y en qué orden; **el precio que alguien teclea** —"1.500" son mil quinientos colones, no uno y medio: el punto es separador de miles—, el delta de una variante, que SÍ puede ser negativo (`precioDesdeTexto` convertiría −200 en 200 sin decir nada), y los productos huérfanos, que existen y no salen en ninguna lista |
| `products/recorte.ts` | El área de la foto que se recorta. Nunca se sale de la imagen: un encuadre corrido mete una franja del fondo adentro de la tarjeta. Y los escalones de calidad: que el bucle **termine** y que no baje del piso |
| `imagenes/almacen.ts` | Qué fotos sobran en el bucket, qué llave puede convertirse en un nombre de archivo, y qué es un webp de verdad. Las tres pueden hacer daño: una borra, otra escribe en el disco, la tercera es lo único que separa un webp de cualquier cosa con su etiqueta |
| `reports/series.ts` | Series temporales con días vacíos rellenados |

El de caja merece detalle, porque es donde el dinero se vuelve visible. **Aterrizó en
`@agk/core/caja/arqueo.ts` y no en la rebanada**: la suma es dominio puro —la misma que hace
`close_shift` en SQL— y la rebanada solo la muestra. Lo que quedó en `cash/turno.ts` es lo que
sí es de la pantalla: el conteo mientras alguien lo corrige, y cuándo se dice la diferencia.

```
✓ expected = apertura + efectivo + movimientos
✓ los pagos con SINPE y tarjeta NO entran en expected
✓ un movimiento 'drop' resta (signo negativo, garantizado por CHECK)
✓ un movimiento 'add' suma
✓ difference = counted − expected, puede ser negativa
✓ turno sin ventas ni movimientos → expected == apertura
✓ una orden anulada ANTES de cobrarse no aporta nada: no tiene pagos
✓ una orden anulada DESPUÉS de cobrarse aporta su efectivo, y el 'payout' lo saca
✓ una orden con descuento aporta su total, no su subtotal
```

Los dos últimos son los que se olvidan siempre, y los dos descuadran el arqueo.

**El monto contado no se teclea: sale del desglose.** Los dos payloads de la caja tienen un
`refine` que exige que las dos cosas cuadren, y derivando el monto de lo contado esa condición
no se puede violar — no existe la pantalla donde alguien escribe 50 000 y contó 48 000. La razón
de fondo no es el schema: un total suelto **no se puede auditar**. Cuando el arqueo no da, lo
único que permite encontrar dónde estuvo el error es el renglón: "anoté seis de mil y había
cinco".

**Las dos anuladas dicen cosas distintas a propósito.** La plata de una orden cobrada y después
anulada *entró* al cajón; lo que la saca es el `payout` que genera la anulación (§5.12).
Excluir la orden **y** restar el `payout` descontaría el mismo dinero dos veces, y el arqueo
cerraría con una diferencia que nadie puede explicar. Por eso `close_shift` suma el efectivo de
todas las órdenes del turno sin mirar su estado.

Órdenes huérfanas — vender sin caja abierta (README §5.6):

```
✓ una orden creada sin turno queda con shift_id nulo, no falla
✓ al abrir turno, las huérfanas del mismo business_day se adjudican
✓ una huérfana de otro business_day NO se adjudica
✓ una orden ya adjudicada nunca se reasigna a un turno nuevo
✓ un turno CERRADO no adopta nada, ni siquiera del mismo día
✓ tras cerrar un turno, su expected y su difference no cambian nunca más
✓ una huérfana no adoptada cuenta en las ventas del día pero en ningún arqueo
```

**La quinta y la sexta son las que importan.** Un arqueo que el dueño ya leyó y firmó no puede
cambiar de número solo. Si una huérfana aparece tarde, se reporta aparte — no se mete al turno
cerrado.

---

## 6. Capa 4 — Contratos

Todo lo que cruza una frontera se valida con Zod, y el schema se prueba en las dos
direcciones:

```
✓ una carga válida pasa
✓ falta un campo obligatorio → falla
✓ un campo de más → se ignora o falla (según el schema, pero explícito)
✓ tipo equivocado → falla
```

Fronteras que llevan schema obligatorio:

- **IPC** — todo mensaje entre main y renderer, en ambos sentidos.
- **Respuestas de red** — edge functions.
- **Lecturas de SQLite.** No es paranoia: el motor de sync no impone `NOT NULL` ni tipos
  estrictos, así que una columna puede llegar nula desde el servidor. Zod es lo único que
  hay entre ese dato y un `NaN` en pantalla.

---

### La costura entre los dos schemas de la misma fila

El puente valida cada fila **dos veces, en dos procesos**: el main con el schema de la fila —que
además la transforma al dominio— y el renderer con el schema del dominio. Son dos, y tienen que
decir lo mismo.

```
✓ las 18 consultas: lo que sale del main entra en el schema del renderer
✓ y no falta ninguna en la lista de pares
```

**Cuando no coinciden no falla nada**, y ese es el problema: el renderer descarta todas las
filas y la pantalla queda vacía con la base llena. Pasó dos veces —el tablero de órdenes estuvo
así desde F4, y la caja decía "cerrada" con la caja abierta— y las dos se descubrieron usando la
app, no en CI.

El tipo de `useConsulta` (`ZodType<T, T>`) impide pasarle un schema que transforme; este test
cubre la otra mitad, que es que los dos schemas describan la misma forma.

---

## 7. Capa 5 — Frontera de dependencias

Las reglas del README §3 **se verifican con una herramienta, no con revisión de código.** Una
regla que depende de que alguien la note en un PR se viola en la tercera semana.

`dependency-cruiser` en CI, con estas reglas:

```
✗ features/*  →  features/*        (excepto a sí misma)
✗ packages/core  →  react | electron | @supabase | powersync
✗ packages/ui-glass  →  features/* | packages/core
✗ shared/*  →  features/*
✗ cualquier import que no pase por el index.ts de la rebanada
✗ ciclos de dependencia (cualquiera)
```

La regla del ciclo es la más valiosa. El demo documenta exactamente el ciclo que este
proyecto evita: si `features/offline` importara `features/orders` para enviar un cambio de
estado, y órdenes importara la cola para encolarlo, quedaría un ciclo. La solución es que la
cola viva fuera de las rebanadas —en `electron/sync/`, del lado del proceso principal— y esta
regla es lo que garantiza que siga siéndolo.

---

## 8. Capa 6 — Sincronización

Los tests que más valen del proyecto. Servidor simulado, sin red real, deterministas.

### Idempotencia

```
✓ enviar la misma orden dos veces → una sola orden en el servidor
✓ enviar la misma orden 50 veces → una sola orden
✓ el id lo genera el cliente y no cambia entre reintentos
✓ un reintento tras respuesta perdida no duplica
✓ la respuesta alreadyExisted se trata como ÉXITO, no como error
✓ tras alreadyExisted el elemento sale de la cola   (si no, se traba para siempre)
✓ TODA escritura lleva clave, no solo las órdenes   (§5.17)
✓ en un INSERT la clave es el id; no hay segunda columna de idempotencia
✓ un UPDATE repetido (cierre de turno, adopción) se aplica UNA vez vía SyncOperation
```

El consecutivo (`K1-042`), que se asigna en local (§5.17):

```
✓ el número existe apenas se cobra, sin red
✓ dos cobros seguidos dan seq consecutivos, nunca el mismo
✓ el seq reinicia al cambiar de business_day
✓ el servidor NO renumera: el número del ticket es el que queda en la base
✓ reenviar la misma orden no consume un seq nuevo
✓ el formato K1-042 se deriva de device_id + seq; no hay columna que pueda discrepar
```

El cuarto es el que se rompe callado: si el servidor renumera, el papel que tiene el cliente en
la mano y la orden en la base dejan de ser la misma orden.

El segundo y el tercero son los que fallan en la práctica: si el servidor responde "ya existe"
con un error de clave duplicada y el cliente lo trata como fallo, reintenta para siempre y la
cola deja de avanzar.

### Reconciliación (§5.19)

```
✓ local y servidor coinciden → cierra en cero
✓ falta una orden en el servidor → la nombra por id
✓ falta una orden en local → la nombra por id
✓ los totales difieren → lo reporta aunque la cantidad coincida
✓ con la cola no vacía, avisa antes de comparar
```

El cuarto importa: dos conjuntos del mismo tamaño con distinta suma es el fallo más difícil de
ver a ojo, y el único que significa que un monto se guardó mal. Por eso la comparación es
**orden por orden y no de agregados**: así además queda dicho *cuál* orden, que es lo único
accionable.

Los cinco corren en `reconciliacion.test.ts`; las dos consultas contra PostgREST —que la lista
del día venga completa y que el conteo de pagos sea el del día— en `reconciliacionReal.test.ts`
con `E2E=1`. El segundo es el frágil: PostgREST filtra por una tabla embebida **solo** con
`!inner`, y sin eso el conteo sale siendo el histórico completo. Lo que discrimina no es
comparar los dos lados de hoy —hoy pueden coincidir por casualidad— sino preguntar por un día
en que el negocio no existía: la respuesta correcta es 0 y la de un join roto es "todos".

**Hay tres veredictos y no un booleano.** Si la cola no está vacía, que el servidor tenga menos
es lo esperado y no una alarma: eso es `en-camino`. Confundir "todavía no subió" con "se perdió"
gasta la credibilidad del aviso, y a la semana nadie lo mira.

### Durabilidad (§5.18)

```
✓ la base abre tras un cierre abrupto a media transacción
✓ un agregado a medias no queda: o está entero, o no está
✓ la copia del respaldo abre y tiene los mismos datos
✓ el instalador NO sobrescribe una base existente
```

El tercero corre en `respaldo.test.ts` —se abre la copia como una base cualquiera y se le
pregunta— y otra vez en `reconciliacionReal.test.ts` con el motor **conectado**, que es la
condición real. El cuarto llega con el instalador, en F6.

**Y los pragmas se leen de vuelta**, en `pragmas.test.ts`. Es la regla que SPIKE.md dejó escrita
para F1 y que este proyecto incumplió durante toda F2: el comentario de `replica.ts` describía
`initializeConnection` y el código abría la base pasando solo el nombre del archivo, así que
corría con `synchronous = NORMAL`. Lo que lo hace peligroso es que **no falla**:

> La consulta responde bien, el pragma se aplicó de verdad… en la conexión equivocada. Si nadie
> lo verifica, el proyecto entero cree tener FULL y corre con NORMAL.

El SDK abre un pool —una conexión de escritura y cinco de lectura— y los pragmas de SQLite son
por conexión, así que el test comprueba **todas**, no una.

### La cola

```
✓ una escritura con la red caída queda encolada
✓ al reconectar se envía en orden de antigüedad
✓ un fallo transitorio reintenta con espera creciente
✓ un fallo permanente no bloquea al resto de la cola
✓ la cola sobrevive al reinicio de la app
✓ nada se pierde: elementos que entran == enviados + pendientes + rechazados
```

El buzón de rechazos (§5.11):

```
✓ un rechazo permanente sale de la cola tras N intentos, no en bucle infinito
✓ un error de red NO cuenta como rechazo permanente (se sigue reintentando)
✓ el elemento rechazado se conserva entero, con carga y respuesta del servidor
✓ un rechazo se puede reintentar a mano y llega
✓ la reconciliación reporta el buzón no vacío
✓ nada se descarta jamás en silencio
✓ un rechazo irrecuperable se puede descartar A MANO, con el motivo escrito
✓ y el buzón no se puede borrar: `sync_operations` ya no tiene policy de DELETE
```

El último se agregó al construir el día simulado, y por una razón dura: sin él el buzón es una
**puerta de una sola dirección**. Un rechazo que no se puede reenviar —una orden cuya carga no
quedó guardada, un dato que ya no tiene arreglo— deja la reconciliación en "no cuadra" para
siempre, y a la semana nadie mira el informe. Es la misma "cola que nunca vacía" del §5.11,
movida de lugar. Descartar **con ruido** —una persona, a propósito, con el motivo guardado junto
al rechazo original— es otra cosa que descartar en silencio.

Y la validación local, que es lo que hace que el buzón casi nunca se use:

```
✓ una orden con Σ pagos != total NO se crea ni se encola: falla en el mostrador
✓ una transición inválida se rechaza en local, con el mismo código que en el servidor
```

### Crear una orden (§5.1)

```
✓ la cabecera, las líneas y los pagos se escriben en la MISMA transacción
✓ NO se escribe order_status_history: esa fila la crea el servidor
✓ el consecutivo se consulta antes de insertar, no después
✓ la misma orden dos veces no escribe dos veces
✓ si los pagos no dan el total, no se escribe NADA
✓ el descuento se firma con el empleado de la sesión, no con el que diga la pantalla
✓ el ticket se guarda serializado, con los nombres y los montos ya resueltos
```

El tercero es el que parece de más y no lo es: leer el `max(seq)` fuera de la transacción deja
que dos cobros seguidos saquen el mismo número, y el índice único del servidor rechaza el
segundo **con la venta ya cobrada**.

### Avanzar y anular una orden (§5.12, §5.20)

```
✓ avanzar escribe el UPDATE y su fila de rastro, en la misma transacción
✓ un salto que la tabla de transiciones no permite se frena en el cliente
✓ tocar dos veces el mismo botón lo dice, en vez de encolar dos cambios
✓ anular sin motivo no escribe nada
✓ anular una pagada por SINPE no mueve la caja
✓ anular una pagada en efectivo saca la plata de la caja, en negativo
✓ sin caja abierta, una anulación con efectivo no se puede hacer
✓ el rastro se firma con el empleado de la SESIÓN
```

Y del lado de `agrupar`, que es donde las tres filas se vuelven una llamada:

```
✓ avanzar sale como UNA llamada a change_order_status
✓ anular con devolución sale como UNA sola llamada, con el payout adentro
✓ un parche de estado sin su fila de rastro se rechaza
✓ un PATCH que toca el total de una orden se rechaza
✓ una devolución sin su anulación vuelve a add_cash_movement
✓ una orden recién creada que trae su propio rastro se rechaza
```

**El segundo de esa lista es el que evita el peor caso.** Subir las tres filas por separado
serían tres llamadas que se pueden cortar entre medio: una orden anulada sin devolver la plata,
o la plata devuelta con la orden todavía cobrada.

Y contra dev, en `anulacionReal.test.ts` —porque hay cosas del servidor que no se pueden deducir
leyendo el cliente—:

```
✓ la tabla de transiciones del servidor es la misma, no una que se le parece
✓ el reenvío del mismo cambio contesta alreadyExisted, no anula dos veces
✓ una anulación sin motivo se rechaza del otro lado también
✓ anular una pagada por SINPE no escribe ningún cash_movement
✓ sin caja abierta, la anulación con efectivo se rechaza
✓ el payout queda en el turno ABIERTO, en negativo
✓ close_shift: apertura + efectivo − devolución == lo esperado
```

**El último es el que justifica el archivo.** La orden anulada aporta +₡1 000 al efectivo y
−₡1 000 a los movimientos: su par suma cero dentro del arqueo. Eso son tres números que hay que
ver, no una lectura de código.

*(Los montos absolutos no se afirman: al abrir, el turno adopta las órdenes huérfanas del mismo
día de negocio (§5.6), y en dev hay las que dejaron otras pruebas. Lo que se afirma es la
identidad del arqueo y el par de esta orden.)*

**El último parece de más y no lo es.** La fila de rastro de una orden nueva la escribe
`create_order` del lado del servidor; una local llegaría duplicada al bajar.

### Lo que la pantalla frena antes de escribir (§5.22, §5.23)

```
✓ dos grupos con el mismo nombre en un producto se reconocen, sin tildes ni mayúsculas
✓ uno borrado no cuenta: su nombre se puede volver a usar
✓ el de otro producto tampoco
✓ un precio inválido se explica EN ESPAÑOL, no con el mensaje de fábrica de Zod
✓ y un grupo mal armado también
```

**Los dos últimos parecen cosméticos y no lo son.** *"Too small: expected number to be >=0"*
llegaba tal cual a la pantalla de productos cuando alguien escribía una letra en el precio. Un
mensaje que no está en el idioma de quien lo lee no es un mensaje.

### El cobro mientras se arma (§5.23)

`armarElCobro` es la aritmética que decide si el botón de cobrar se enciende. Vive en
`take-order/carrito.ts` —capa 3, sin React— porque **un error acá no se ve como un error: se ve
como un cobro equivocado**, y se descubre al cuadrar la caja de la noche.

```
✓ el billete grande paga la cuenta y deja vuelto (₡5 000 sobre ₡4 950)
✓ lo escrito cuenta sin anotarlo: 0 no arma pago, ₡2 000 sobre ₡1 700 cuadra
✓ el efectivo corto deja el resto pendiente y avisa que falta otro método
✓ sinpe y tarjeta cubren el faltante exacto sin teclear nada
✓ el comprobante viaja con el pago, y solo si lo escribieron
✓ lo anotado se descuenta antes de cobrar el resto (pago dividido)
✓ con la cuenta ya saldada no nace otro pago
✓ el total en cero cuadra sin pago en curso (la cortesía)
✓ ningún billete hace que se cobre de más
```

**El último es una propiedad, no un caso.** Se prueban los cinco billetes y en ninguno la suma
aplicada supera el total: `Σ pagos == total` es una igualdad exacta (§5.15), y lo que sobra es
vuelto — nunca un pago de más.

### Las tres columnas que la pantalla no llenaba (§5.23)

```
✓ el nombre del cliente se guarda tal como se escribe, y se recorta al armar la orden
✓ vacío o en blanco es no tener nombre, no un nombre vacío
✓ la nota de una línea se escribe, se borra y no toca las otras ni el total
✓ editarla hasta dejarla igual que otra no reúne las líneas
✓ con notas distintas SÍ son dos líneas: se cocinan distinto
✓ para llevar arranca apagado y no toca lo pedido
✓ el mostrador ofrece dos tipos, y ninguno es delivery
```

**El último escribe una decisión.** El schema acepta `delivery` y la pantalla no lo ofrece: no
es algo que alguien elige en el mostrador, es un canal. Sin la prueba, el día que alguien lo
agregue no va a saber si faltaba o si sobraba.

Y la vuelta entera —del carrito al papel— la da `ordenDeF4.test.ts`, que ahora **imprime el PDF
del ticket que devolvió la venta** y no uno escrito a mano al lado. Con uno de mentira, las tres
columnas podían no llegar nunca y el test seguía en verde.

### El catálogo (§5.21)

```
✓ un producto sube con is_available = 1 y Postgres lo guarda como boolean
✓ un DELETE de verdad NO sale a la red: no hay policy que lo permita
✓ el borrado suave apaga is_active y sella deleted_at en el MISMO update
✓ un precio negativo lo frena la base, no solo el formulario
✓ una foto sube, baja y vuelve byte por byte
✓ una llave con `..` no escribe fuera de la carpeta de caché
✓ la recolección saca la foto que ya no usa nadie y deja la que sí
✓ si no se pudo preguntar qué está en uso, no borra ninguna
✓ una foto recién subida no se borra aunque todavía nadie la nombre
✓ ninguna tabla de `public` tiene policy de DELETE
```

El último apareció escribiendo los demás, y encontró algo: **`sync_operations` sí la tenía**.
Su policy era `for all`, y `all` incluye DELETE — o sea que cualquiera con un token de empleado
podía borrar el registro de todas las ventas que no se pudieron subir. Nadie lo hacía; la puerta
estaba abierta sin que nadie la usara, que es la peor forma de estar abierta.

El de la gracia también vale la pena por cómo falló la primera vez: se escribió con un margen de
`gracia + 1` ms y falló contra dev sin que nada estuviera mal. `created_at` lo pone el
**servidor** y `Date.now()` es de la PC, así que medio segundo de desfase —justo el que mide el
§5.5— bastaba para proteger la foto que el test quería ver borrada.

El segundo es el que vale escribir dos veces, porque **falla sin fallar**. Probado contra dev
antes de escribir el arreglo:

```
DELETE /rest/v1/products?id=eq.<id>   ->  204
GET    /rest/v1/products?id=eq.<id>   ->  [{ ... sigue ahí }]
```

RLS no rechaza un DELETE que no puede hacer: lo **filtra**. Cero filas borradas es un 204 igual
de contento que uno que borró. El conector lo daba por bueno, completaba la transacción, y la
fila —que ya no estaba en la réplica— volvía a bajar en la siguiente sincronización. El
producto reaparecía solo, sin una línea en el log.

### El cierre de caja diferido

El caso especial que ningún motor de sync conoce:

```
✓ cierre encolado con ventas del turno pendientes → se difiere, no falla
✓ al subir la última venta del turno, el cierre se envía solo
✓ el orden de la cola por antigüedad NO adelanta el cierre
✓ un cierre diferido sobrevive al reinicio
```

Los cuatro corren de verdad en `cierreRealDiferido.test.ts` (capa 7, con `E2E=1`), y la espera
se provoca por el camino real y no por uno inventado: una de las órdenes del turno apunta a un
producto que no existe, el servidor la rechaza con una foránea y se va al buzón. La decisión
suelta —qué falta, y si se puede cerrar— se prueba sin red en `cierreDiferido.test.ts`.

**Se comparan conjuntos de ids, no cantidades**, y es una corrección con nombre propio: como
`open_shift` adopta las órdenes huérfanas del día *del lado del servidor* (§5.6), el servidor
puede tener órdenes que la réplica todavía no asocia al turno. Con `servidor = {A adoptada, B}`
y `local = {B, C sin subir}` los números empatan, y contar habría cerrado la caja dejando a C
—una venta cobrada— fuera del arqueo.

### La sesión

```
✓ token vencido durante el corte → se refresca al reconectar
✓ refresh fallido → estado visible, la cola no se descarta
✓ la app sigue operando con el token vencido (offline es offline)
```

### Invariantes del servidor

Se prueban contra un Postgres real, porque son constraints de la base:

```
✓ pagos que no suman el total → rechazado (errcode 23514)
✓ una orden nunca queda sin líneas
✓ order_payments no acepta INSERT directo, solo por el RPC
✓ dos turnos abiertos a la vez → rechazado por el índice único parcial
✓ un movimiento 'drop' con monto positivo → rechazado por CHECK
✓ cash_shifts con closed_at pero sin counted_amount → rechazado
```

Estos no son tests de nuestro código: son tests de que **las barandas siguen puestas**. Una
migración futura que las quite tiene que romper la suite.

---

## 9. Capa 7 — Extremo a extremo

Playwright contra la app de Electron empaquetada. **Cinco flujos, no más.** Los E2E son
lentos y frágiles; se reservan para lo que ninguna otra capa cubre.

| # | Flujo | Qué demuestra |
|---|---|---|
| 1 | Login con PIN → tomar orden → cobrar en efectivo → orden en el tablero | El camino feliz completo |
| 2 | Cortar red → tomar dos órdenes → restaurar red → ambas en el servidor | Offline de punta a punta |
| 3 | Abrir turno → vender → movimiento → cerrar turno → arqueo cuadra | Caja de punta a punta |
| 4 | Login como `employee` → Ajustes abre, pero Empleados no está y su ruta no responde | El único permiso que existe es real, no cosmético |
| 5 | Cerrar la app a media orden → reabrir → el carrito sigue ahí | Tabla local-only |

Corren de noche y antes de cada release. **No bloquean PRs**: un E2E intermitente que frena
merges se termina desactivando, y ahí se pierde del todo.

**El primero ya existe, sin Playwright.** `printing/ordenDeF4.test.ts` es la salida de F4 escrita
como prueba: toma la orden en una réplica PowerSync real que **nunca se conecta**, le aplica el
2x1, la paga con efectivo y SINPE, comprueba que `Σ pagos == total` es exacto, rearma el agregado
desde la cola del motor de sync para demostrar que se podría subir, y **levanta el binario de
Electron que trae el proyecto** para sacar el PDF y confirmar que el archivo empieza con `%PDF-`.

Esa última parte no es adorno: comprobar el HTML solamente no diría nada sobre si Chromium sabe
paginar `@page { size: 80mm auto }`, que es justo lo que se puede romper. Y usa **las mismas
opciones de `printToPDF`** que el adaptador —viven en una constante compartida— porque una
prueba que imprime distinto no prueba nada sobre lo que sale en el mostrador.

**El tercero también, y por la misma vía.** `datos/cajaDeF5.test.ts` abre turno, vende, anota un
retiro y cierra —todo sobre una réplica PowerSync real que nunca se conecta— y después vacía la
cola del motor de sync por `agrupar` para ver salir `open_shift`, `add_cash_movement` y
`close_shift`.

Lo que cubre y ninguna otra capa podía cubrir: **`escrituras.ts` y `agrupar.ts` no se importan
entre sí y no comparten ningún tipo**. Uno escribe filas y el otro las lee de la cola; que
encajen es una coincidencia sostenida a mano, y la única forma de comprobarla es hacerla pasar
por una base de verdad. Es exactamente la clase de agujero que F4 encontró con `order_type` y
`customer_name`: tramos sueltos en un cable que se veía entero. Un cierre que `agrupar` rechaza
no se ve como un error — se ve como una caja que quedó abierta.

Y de paso deja escrito el número que tiene que cuadrar: **la venta cobrada antes de abrir la
caja cuenta igual**. Nunca recibió `shift_id` —la adopción pasa en el servidor (§5.6)— así que
la consulta local la busca por "sin turno y del mismo día de negocio", que es el mismo conjunto
que `open_shift` adopta. Sin eso, el arqueo sale más bajo por el monto de esa venta y la
diferencia queda escrita para siempre.

---

## 10. Capa 8 — Resiliencia

Manual, guiado por libreto, antes de cada release. No se automatiza porque simula fallas
físicas.

| Prueba | Cómo | Qué debe pasar |
|---|---|---|
| Apagón | Cortar la corriente a media orden | La base abre sin corrupción; la orden está o no está, nunca a medias |
| Wifi intermitente | Cortar y restaurar cada 30 s durante 10 min | Ni duplicados ni pérdidas |
| Corte largo | 8 horas sin red, operación normal | Todo sube al reconectar |
| Reloj corrido | Adelantar el reloj del sistema 30 min | Aparece el aviso de deriva |
| Reloj muy corrido | Adelantar el reloj 8 horas y tomar una orden | La orden queda sellada con `clock_offset_ms`; se identifica y se recalcula |
| Disco lleno | Llenar el disco | Error visible, no corrupción silenciosa |
| Actualización | Instalar sobre una versión con cola pendiente | La cola sobrevive |

**El del apagón no es opcional.** Es un negocio de comida con una sola PC; va a pasar.

**Y ya no es solo manual.** `diaSimulado.test.ts` lo hace de verdad: lanza un proceso aparte
que abre la réplica, empieza una transacción y **se mata con SIGKILL**. No es una metáfora — el
proceso muere sin cerrar el archivo. Después la app reabre la base, comprueba que abre, que la
transacción sin confirmar se deshizo entera y que **la cola sobrevivió**, que es lo único que
importa: son ventas cobradas que solo existen en ese disco.

**Y desde F6 hay un segundo apagón que corre en cada PR**, sin red y sin Supabase:
`corteDeLuz.test.ts`. Aquel comprueba que la transacción sin confirmar se deshizo; este
pregunta las otras tres cosas — que el archivo no se corrompió (`PRAGMA integrity_check`), que
**todo lo que SQLite ya había confirmado sigue ahí**, y que después del corte se puede volver a
escribir. Esa última importa: la primera venta tras un apagón pasa con un cliente enfrente, y
que la base abra "para leer" no alcanza.

#### Un test de apagón que no ve una corrupción no prueba nada

La primera versión mataba el proceso **entre** dos transacciones. Pasaba. Y seguía pasando con
la atomicidad rota a propósito —sacándole el `writeTransaction` al hijo—, o sea que estaba en
verde sin comprobar nada: matar en el hueco entre dos transacciones es el caso fácil, y ahí la
base queda entera aunque las escrituras vayan sueltas.

Se arregló haciendo que el hijo avise **desde adentro** de la transacción, con la cabecera
escrita y sus líneas todavía no, y que el padre mate justo ahí. Con eso, romper la atomicidad
hace fallar el test — que es la única prueba de que sirve. Es `depcruise:verify` aplicado a la
durabilidad: la regla se verifica rompiéndola.

La pausa que el hijo mete adentro de la transacción no inventa un escenario. En la vida real
ese microsegundo existe y el apagón puede caer justo ahí; lo único que hace la pausa es
volverlo reproducible en vez de dejarlo librado a una carrera.

#### Y dos guardias que solo existen porque empaquetamos de verdad

`empaquetado.test.ts` y `csp.test.ts` no prueban lógica: prueban que lo que sale del
empaquetador sea lo que la app necesita. Los dos nacieron de fallos reales encontrados
arrancando el .exe, con la suite entera en verde — el instalador salía sin `better-sqlite3`
adentro, y con una CSP que bloqueaba las fotos del catálogo. Ninguno de los dos se ve mirando
el código, y los dos rompen el negocio entero.

Es la lección que vale más allá de F6: **la corrida de tests prueba el repositorio, no el
producto.** Todo lo que decide un empaquetador —qué entra, contra qué ABI, qué política rige
en `file://`— necesita su propio guardia o no está probado.

Lo que ninguno de los dos apagones prueba, y conviene tenerlo escrito: que el disco diga la
verdad cuando le piden un fsync. `synchronous = FULL` le ordena a SQLite esperar al disco; si el disco
miente —caché de escritura sin batería—, ninguna línea de código lo arregla. Eso es hardware.

Lo que el guion automático **no** cubre y por eso la tabla sigue arriba: cortar la corriente de
verdad —con el disco a medio escribir a nivel de hardware—, el wifi intermitente, el disco lleno
y la actualización sobre una cola pendiente.

**De las dos filas del reloj, la primera ya está medio automatizada.** La cuenta del desfase,
el umbral de dos minutos, la pluralización del aviso y la compuerta que decide si el aviso se
dibuja corren en `clockOffset.test.ts`, `desfase.test.ts` y `avisoDelReloj.test.ts`; con `E2E=1`
se mide además contra el Supabase de verdad, que es lo único que prueba que la cabecera `Date`
existe y que la contesta GoTrue y no un portal cautivo. Lo que **no** se puede simular —y por
eso sigue en esta tabla— es mover el reloj del sistema operativo y ver qué hace la app entera
con él.

---

## 11. Qué corre cuándo

```bash
# En cada PR — bloquea el merge (< 30 s)
pnpm typecheck && pnpm lint && pnpm test && pnpm depcruise && pnpm db:check-parity

# Nocturno
pnpm test:e2e

# Antes de cada release
pnpm test:e2e && libreto de resiliencia (§10)
```

---

## 12. Convenciones

- **El test vive junto al código.** `boardMerge.ts` + `boardMerge.test.ts`. Sin carpeta
  `__tests__` — separar el test del código hace que se olvide al mover el archivo.
- **Nombres en español, describiendo el comportamiento**, no la función:
  `it('difiere el cierre si quedan ventas del turno sin subir')`, no `it('test close')`.
- **Preparar, ejecutar, verificar.** Tres bloques, en ese orden.
- **No se simula lo propio.** Si un test necesita simular tres módulos nuestros, el problema
  es el acoplamiento, no el test. Se simula solo la frontera: red, reloj, sistema de archivos.
- **Fixtures compartidos en `packages/core/test/fixtures`** — un catálogo de prueba, un turno,
  una orden. Que los tres devs usen los mismos datos hace comparables los fallos.
- **Un test que falla de forma intermitente se arregla o se borra el mismo día.** Un test
  intermitente enseña al equipo a ignorar el rojo, y entonces todos los tests dejan de servir.
- **Lo que una prueba crea en dev, esa prueba lo apaga.** `catalogoReal.test.ts` dejaba una
  categoría y un producto vivos por corrida; veinte corridas después, la pantalla de tomar
  orden mostraba tres filas de "Prueba 1a06…" arriba de todo — y ahí es donde se vende. Se
  apagan con el borrado suave de siempre (`is_active` + `deleted_at`), que es reversible, y
  los productos antes que su categoría: una categoría apagada con productos vivos adentro los
  deja huérfanos, fuera de toda pantalla.
- **Los montos absolutos de dev no se afirman.** La base de desarrollo la comparten las
  pruebas y el uso a mano, y `open_shift` adopta las órdenes huérfanas del día. Lo que se
  afirma es la identidad —`expected == apertura + efectivo + movimientos`— y el aporte de la
  fila que la prueba acaba de escribir.

---

## 13. Definición de "listo" por fase

Ninguna fase cierra sin sus tests. No es una fase de testing al final: es parte de cada fase.

| Fase | Tests que tienen que existir y pasar |
|---|---|
| **F0** | CI en verde; `dependency-cruiser` configurado y fallando ante una violación de prueba |
| **F1** | Capa 1 completa (`money`, `time`, `roles`) + paridad de schema |
| **F2** | Capa 6 completa, incluidos el cierre diferido y el token vencido, **y el día simulado de `diaSimulado.test.ts` cerrando en cero** |
| **F3** | Lógica de catálogo, **y `catalogoReal.test.ts` contra dev**: el camino entero —subir, frenar lo inválido, borrar suave, foto de ida y vuelta, y los grupos de variantes con su CHECK de rango— sin carrito, que todavía no existe |
| **F4** | `carrito` (con el 2x1 calculado), `tablero`, `cola` de impresión, `aTexto`, avanzar y anular; **`anulacionReal.test.ts`** contra dev; **y `ordenDeF4.test.ts`**: la orden con 2x1 y pago dividido, tomada offline, anulada offline, con su PDF generado por Electron de verdad |
| **F5** | `expected`, adopción de huérfanas, `promotions/apply`, `dateRange`, `grouping`, `series`; E2E n.º 3 y 4. **Están todos**: el arqueo (`caja/arqueo.ts`), la lógica de la pantalla (`cash/turno.ts`), el evaluador (37 pruebas), el rango del reporte (`reportes/rango.ts`), la gestión de empleados —PIN único, y que no quede el negocio sin dueño activo— y el E2E n.º 3 sin Playwright, en `datos/cajaDeF5.test.ts` |
| **F6** | Libreto de resiliencia completo, en la PC real del negocio |

---

## 14. La lista corta

Si algún día hay que recortar, esto es lo que **no** se recorta:

1. `Σ pagos == total` — exacto, sobre enteros.
2. `discount_total == Σ OrderDiscount.amount`.
3. `businessDayOf` TS == SQL, en los bordes exactos.
4. Idempotencia: enviar N veces == una orden.
5. La cola no pierde nada, ni al reiniciar.
6. El cierre de caja espera a sus ventas.
7. `expected` de caja, incluidas la orden anulada y la orden con descuento.
8. El motor de promociones es determinista.
9. `alreadyExisted` se trata como éxito y saca el elemento de la cola.
10. La reconciliación detecta una orden faltante y la nombra.
11. La base abre tras un cierre abrupto.
12. Ninguna columna de dinero es `real`.
13. Sin ciclos de dependencia.
14. Un rechazo permanente va al buzón, nunca al vacío.
15. Un turno cerrado no cambia de número nunca más.
16. El instalador lleva adentro la base de datos, y con el ABI de su Electron.
17. La CSP del HTML empaquetado permite lo mismo que la cabecera del main.
18. Cada entrada que arranca algo pide el binario nativo del ABI contra el que corre.

Dieciocho cosas. Las quince primeras cubren todos los fallos que dejarían al dueño con números
equivocados o con una orden perdida — que son los únicos dos fallos que este negocio no puede
tolerar. Las tres últimas se sumaron en F6 por el mismo motivo: las otras quince estaban en
verde mientras el instalador salía sin la base de datos adentro y con el catálogo sin fotos.
Un test que solo mira el código no ve lo que el empaquetador dejó afuera.

#### Y la decimoctava, que se sumó arreglando la decimosexta

`better-sqlite3` tiene **un** archivo compilado para **dos** ABI incompatibles: la de Node y la
de Electron. La primera solución dejaba el de Node al terminar de empaquetar, "para que corran
los tests" — y `pnpm dev` también corre en Electron. O sea que arreglar el instalador rompió el
desarrollo, y el síntoma fue el peor posible: la app arranca, `abrirYConectar` atrapa el error,
deja `replica = null`, y la pantalla muestra el catálogo vacío. **No dice que la base no abrió.
Dice que el negocio no tiene productos.**

La lección de prueba no es "acordarse del ABI". Es que **un estado global compartido entre dos
consumidores incompatibles no se deja en un sitio: se pide al arrancar**. El test lo verifica
mirando lo que cada script invoca —`electron-vite dev`, `vitest`— y no una lista escrita a mano,
que es lo que lo mantiene vivo cuando alguien agregue un script nuevo. Rompiéndolo a propósito
falla; y encontró de paso un segundo caso que nadie había mirado (`pnpm db:check-parity`).
