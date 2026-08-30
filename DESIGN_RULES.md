# Reglas de diseño

Documento vinculante. Las dictó el cliente y **no se negocian en un PR**.

El objetivo es uno solo: que la app no parezca hecha con IA. Todo lo que sigue son patrones
que aparecen por defecto cuando nadie decide nada, y que juntos producen esa cara genérica
reconocible a diez metros.

> **Esto aplica desde F0, no "cuando lleguemos al diseño".** El kit `@agk/ui-glass` se
> construye en F0. Cada regla rota ahí se hereda a las seis vistas.

---

## Las 18 reglas

### Color

| # | Prohibido | En su lugar |
|---|---|---|
| 1 | Gradientes morado-azul | Los fondos animados propios del cliente; verde profundo sobre negro |
| 2 | El morado de Tailwind | Paleta propia negra/verde, tokens escritos a mano — nunca la escala por defecto de Tailwind |
| 3 | Grises sobre negro | Neutros **con matiz**: derivados del verde a saturación muy baja, nunca `#888` |
| 9 | Sombra de acento bajo los botones | Elevación real, o ninguna. Nada de resplandor de color |
| 12 | Iconos dentro de un cuadrito redondeado de acento | El icono solo, sin contenedor decorativo |

Sobre la n.º 3: el gris puro sobre negro es lo que hace que una interfaz oscura se vea muerta.
Los neutros de este proyecto salen del verde de la marca desaturado, no de la escala de grises.

### Tipografía

| # | Prohibido | En su lugar |
|---|---|---|
| 4 | Inter en todo | **Bricolage Grotesque** (titulares) + **Instrument Sans** (texto y cifras) |
| 5 | Titulares grandes con tracking apretado | Tamaño y espaciado normales |
| 6 | Titulares con degradado | Color sólido — salvo orden explícita |
| 7 | Medias frases grises bajo cada título | Decir algo concreto, o no poner nada |
| 8 | Etiquetas en mayúsculas chiquitas sobre cada sección | El título hace ese trabajo |

Sobre la n.º 5: el kit heredado ya la rompe. `views.css` trae
`.view-h1 { letter-spacing: -0.02em }`. **Se quita al portar el kit.**

Sobre la n.º 8: la barra lateral de referencia agrupa la navegación con etiquetas
—`OPERACIÓN`, `NEGOCIO`, `GENERAL`—. Eso es agrupar una lista larga, no adornar una sección de
contenido, y se conserva. Lo prohibido es la etiqueta decorativa encima de un titular.

### Componentes

| # | Prohibido | En su lugar |
|---|---|---|
| 10 | Botón con flecha al final | El verbo solo: "Cobrar", no "Cobrar →" |
| 11 | Botón con borde degradado | Borde sólido, o sin borde |
| 13 | Emojis usados como iconos | SVG en línea, siempre |
| 14 | La "pastilla" sobre el titular | Nada |

### Superficie y forma

| # | Prohibido | En su lugar |
|---|---|---|
| 15 | Todo redondeado a 16px | Escala de radios variada y con intención |
| 16 | Tarjetas de vidrio esmerilado | Ver *Cristal selectivo*, abajo |
| 17 | Borde blanco translúcido en cada tarjeta | Ver *Cristal selectivo*, abajo |
| 18 | Cuadrícula de puntos de fondo | Los fondos animados del cliente |

Sobre la n.º 15: el kit ya trae una escala (`10 / 14 / 20 / 999`). Se conserva, y se usa con
criterio — un radio distinto por tipo de componente, no el mismo en todo.

---

## Cristal selectivo

Las reglas 16 y 17 chocan de frente con el estilo elegido: el proyecto **es** glassmorphism.

La lectura correcta no es "sin cristal". Es **sin el cristal genérico**: el que pone blur en
cada superficie y un borde `rgba(255,255,255,.1)` en cada tarjeta hasta que todo flota y nada
tiene jerarquía. Eso es lo que se ve hecho con IA.

**El cristal se gana, no se reparte.**

| Capa | Superficie |
|---|---|
| Barra lateral, modales, panel de orden | **Cristal.** Flotan de verdad sobre el fondo animado |
| Tarjetas dentro de un panel | **Sólidas.** Ya están sobre cristal; no se apila más |
| Filas de una lista | **Sólidas**, diferenciadas por contraste, no por blur |

Dos consecuencias:

- **Una frontera de blur por pantalla**, no cinco. La profundidad la da el contraste entre
  capas, no repetir el mismo efecto.
- **El borde no es uniforme ni blanco.** Va donde dos superficies realmente se encuentran, y
  tintado hacia la paleta — nunca blanco puro sobre todo.

> **Esto coincide exactamente con la regla de rendimiento del README §5.10** (máximo 2–3 capas
> de blur simultáneas, listas largas sin blur por ítem). La restricción estética y la técnica
> piden lo mismo. Cuando dos razones independientes apuntan a la misma decisión, la decisión
> es correcta.

---

## Decisiones abiertas — se cierran en F0

Prohibir no alcanza. Hay que decidirlas positivamente antes de escribir el kit.
**La primera ya está cerrada; quedan dos.**

### 1. Pareja tipográfica — CERRADA

**Bricolage Grotesque** para titulares, **Instrument Sans** para texto y cifras.

La regla 4 pide personalidad. Un POS además necesita **cifras tabulares**: si los montos bailan
de ancho al actualizarse, la columna de totales se vuelve ilegible. Ese era el requisito no
negociable, y es el que decidió.

Se inspeccionaron los archivos reales con `fontTools`, no la documentación:

| Cara | `tnum` | Features declaradas |
|---|---|---|
| **Instrument Sans** | **sí** | `ccmp kern liga locl mark mkmk pnum tnum` |
| **Bricolage Grotesque** | **sí** | `ccmp dnom frac kern locl mark mkmk numr pnum tnum` |
| General Sans | **no** | `aalt case ccmp dnom frac kern liga locl mark numr ordn salt sinf ss01 ss02 ss03 subs sups` |
| Cabinet Grotesk | **no** | `aalt case ccmp dlig frac kern liga locl mark mkmk ordn salt ss01 ss02 ss03 ss04 ss05 sups` |

La otra pareja candidata gustaba igual, pero su cara de texto no tiene cifras tabulares. No se
resuelve con CSS: `font-variant-numeric: tabular-nums` no hace nada si el archivo no trae la
feature.

Las dos elegidas son OFL vía Google Fonts, así que **se empaquetan con la app** sin depender de
red ni de un término de licencia que haya que interpretar.

### 2. Rampa de neutros

Regla 3. Se definen los pasos derivados del verde de marca a saturación baja, y se prohíbe
cualquier gris puro en los tokens. Se verifica leyendo `ui-glass/tokens.css`: si aparece un
hex con los tres canales iguales, está mal.

### 3. Mapa de capas

Dónde va cristal y dónde no, escrito antes de maquetar. Es lo que evita la discusión en cada
componente nuevo.

---

## Revisión

Se agrega al PR de cualquier cambio visual:

```
□ Cero morado. Cero gradiente morado-azul.
□ Ningún neutro con los tres canales iguales.
□ Sin tracking negativo en titulares.
□ Sin subtítulo gris de relleno bajo un título.
□ Sin flecha, borde degradado ni resplandor de color en botones.
□ Sin emojis como iconos.
□ Sin pastilla sobre el titular.
□ Radios variados, no 16px en todo.
□ Máximo una frontera de blur en la pantalla.
□ Bordes tintados, no blancos, y solo donde dos superficies se encuentran.
□ Fondo: el animado del cliente. Sin cuadrícula de puntos.
```

Si un punto no se cumple y hay una razón, se escribe en el PR. Si no hay razón, se corrige.
