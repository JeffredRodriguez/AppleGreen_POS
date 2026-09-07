# Modificar una orden

**Estado: investigación cerrada, decisión pendiente.** No hay código escrito para esto.

El cliente pidió poder **modificar** una orden ya tomada — quitarle o agregarle productos,
cambiarle notas. Este documento es lo que hay que saber antes de elegir cómo, y una
recomendación. Se escribe aparte porque es una **sexta puerta a las tablas de dinero**
(README §5.11) y no se puede decidir de paso.

---

## 1. El hallazgo que decide todo

**Una orden normal nace ya pagada.**

`create_order` exige `Σ pagos = total` salvo que sea una cuenta abierta. O sea que toda orden
del tablero es una de dos cosas:

- **cobrada por completo**, en el mismo instante en que se escribió; o
- **una ronda de cuenta abierta**, con cero pagos.

No existe el estado intermedio "tomada pero sin cobrar" que tienen otros POS. Así que
**modificar la orden típica es mover plata**, no editar texto. Ese es el problema, y no la
interfaz.

---

## 2. Contra qué se choca

Cinco cosas, todas verificadas en el código:

| | |
|---|---|
| **No hay puerta** | `orders` y `order_items` tienen policy de `SELECT` y nada más. Todo lo demás entra por RPC `security definer`, y no existe ningún `update_order` |
| **La cola lo frena** | `agrupar.ts` rechaza cualquier `PATCH` sobre `orders` que no sea `status`, `cancelled_by` o `cancel_reason`, con ese mensaje: *"una venta cobrada no se reescribe"*. Un `DELETE` de `order_items` cae al buzón |
| **El papel ya salió** | El ticket se imprime al crear la orden y `ticket_document` queda congelado. La cocina tiene en la mano una versión que la pantalla ya no muestra |
| **Los totales son un invariante** | `create_order` comprueba `line_total = qty × (precio + variantes)`, `subtotal = Σ líneas`, `discount_total = Σ descuentos` y `Σ pagos = total`. Cambiar líneas sin rehacer todo eso lo rechaza el servidor |
| **Un turno cerrado no cambia de número** | `close_shift` congela `expected_amount` y se niega a recalcularlo. Cambiarle el total a una orden de ayer le mueve el arqueo a alguien que ya lo firmó |

Y una decisión ya tomada, en README §5.24:

> No existe "sacarle un producto a una cuenta", y no es una funcionalidad pendiente: una orden
> escrita es un documento contable. La ronda equivocada **se anula**, con su motivo.

Nada de esto dice que no se pueda hacer. Dice **cuánto cuesta cada forma de hacerlo**.

---

## 3. Las cuatro formas, con su precio

### A — Como hoy: anular y volver a tomar

Ya funciona. La orden se anula con su motivo, la devolución del efectivo sale sola, y se toma
otra desde cero.

- **Costo real:** hay que **volver a teclear el pedido entero**. Es la razón por la que el
  cliente pidió esto, no una molestia menor.
- Número nuevo, ticket nuevo, dos documentos.

### B — «Rehacer»: anular y precargar el carrito ← recomendada

Sin ningún cambio en el servidor. La pantalla lee la orden vieja, la carga en el mostrador,
la persona la corrige, y al confirmar se hacen **dos escrituras que ya existen**:

1. `create_order` de la orden corregida — **primero**;
2. `change_order_status(cancelled)` de la vieja, con motivo.

**Ese orden importa y es la mitad del diseño.** Las dos escrituras no son atómicas: si la
segunda falla, quedan dos órdenes —visible, y se arregla anulando una—. Al revés quedaría
una orden anulada y **ningún** reemplazo, que es una venta perdida y un cliente esperando
comida que nadie va a hacer.

- **La plata queda bien, y el libro de caja lo cuenta raro.** La anulación devuelve *todo* el
  efectivo y la orden nueva cobra su total: si a una orden de ₡5 000 se le quita algo de ₡500,
  el cajón registra un `payout` de −5 000 y una venta de +4 500. El arqueo cuadra —suma
  entradas y resta salidas— pero el movimiento no describe lo que pasó físicamente, que fue
  devolver ₡500.
- **Necesita caja abierta** si la vieja cobró efectivo. Es la regla de §5.12 y no se toca.
- **Distorsiona el conteo de anuladas.** `ventasPorDia` cuenta `anuladas` sin mirar el motivo,
  así que cada corrección se lee como una pérdida. **Se arregla con dos cosas chicas:** un
  motivo nuevo en `MOTIVOS_DE_ANULACION` —*"Se modificó el pedido"*— y un `CASE WHEN` más en
  esa consulta para separar correcciones de pérdidas.
- **Hay que reimprimir**, y el ticket nuevo tiene que decir a qué orden reemplaza. Si no, la
  cocina termina con dos papeles y ninguna forma de saber cuál vale.

### C — `revise_order`: lo mismo, pero atómico y ligado

Igual que B, pero un RPC nuevo hace las dos cosas en una transacción de Postgres, y la orden
nueva guarda a cuál reemplaza (`orders.revises`).

- **Lo que compra:** no existe el estado intermedio de dos órdenes; una sola clave de
  idempotencia; y el vínculo deja que los reportes **netear** la corrección en vez de contarla
  como una anulación más un a venta.
- **Lo que cuesta, y no es poco:** `agrupar.ts` reparte la cola *por tabla*, así que vería una
  orden nueva y un cambio de estado de otra orden, y emitiría **dos** RPC. Enseñarle a
  reconocer el par es trabajo real en la pieza más delicada del motor de sync — la que ya
  costó doce rechazos en el buzón cuando se le pidió un campo de más.
- Es el camino correcto **cuando el volumen de correcciones lo justifique**. Hoy no se sabe si
  van a ser dos por semana o veinte por día.

### D — Editar la orden de verdad

`UPDATE` sobre `orders` y `order_items` con un RPC nuevo.

Rompe el agregado atómico (§5.1), obliga a levantar el freno de `agrupar`, deja el ticket
impreso mintiendo, y puede cambiarle el esperado a un arqueo ya cerrado. Queda escrita para
que la opción exista; **no se recomienda**.

### E — La versión chica: solo antes de cobrar

Modificar habilitado únicamente en órdenes `pending` **sin pagos** — o sea, rondas de cuenta
abierta. No toca plata, no toca la caja, no toca reportes: es `create_order` de la ronda
corregida más `change_order_status(cancelled)` de la equivocada.

Es exactamente lo que §5.24 ya prescribe, con el carrito precargado para que nadie retipee.
**No cubre el caso más común**, que es la orden ya cobrada.

---

## 4. Lo que ninguna opción arregla

**El papel ya está en la cocina.** Cualquier modificación tiene que reimprimir, y el ticket
nuevo tiene que decir en el encabezado que reemplaza a otro. Sin eso, el mejor diseño de datos
del mundo termina en dos comandas contradictorias sobre la misma plancha.

---

## 5. Recomendación

**B ahora, C si los números lo piden.**

B entrega el 90 % de lo que el cliente pidió —no volver a teclear el pedido— **sin agregar ni
una línea al camino del dinero**: usa `create_order` y `change_order_status`, que están
probados, son idempotentes y ya saben trabajar sin internet. Su único defecto real, que no es
atómica, se neutraliza escribiendo primero la nueva.

Lo que hay que hacer con ella, completo:

1. Precargar el mostrador desde la orden vieja.
2. Escribir la nueva **antes** de anular la vieja.
3. Motivo nuevo: *"Se modificó el pedido"*.
4. Un `CASE WHEN` más en `ventasPorDia` para que una corrección no se cuente como pérdida.
5. El ticket nuevo dice a qué orden reemplaza.
6. Y un test que fije el orden de las dos escrituras — porque al revés la falla es una venta
   perdida, y eso no se ve leyendo el código.

C se justifica el día que las correcciones sean frecuentes y el libro de caja lleno de
`payout` empiece a molestar de verdad. Ahí el trabajo caro —enseñarle el par a `agrupar`—
compra algo medible.
