# Reglas de diseño

Documento vinculante. Las dictó el cliente y **no se negocian en un PR**.

El objetivo es uno solo: que la app no parezca hecha con IA. Todo lo que sigue son patrones
que aparecen por defecto cuando nadie decide nada, y que juntos producen esa cara genérica
reconocible a diez metros.

> **Esto aplica desde F0, no "cuando lleguemos al diseño".** El kit `@agk/ui-glass` se
> construye en F0. Cada regla rota ahí se hereda a las siete vistas.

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

### Pero donde va, tiene que ser cristal de verdad

Advertencia escrita despues de equivocarse: aplicar las reglas 16 y 17 al pie de la letra lleva
a hacer **paneles oscuros con un poco de blur**, que no son vidrio. El vidrio no tapa el fondo:
lo deja pasar y le pone una pelicula clara encima.

Cuatro piezas, y las cuatro hacen falta. Si falta una, se ve plastico:

| Pieza | Que hace |
|---|---|
| **Tinte claro translucido** | La pelicula. Va en degradado direccional (150°), no plano — plano se lee como plastico |
| **Canto claro** | El borde donde el panel corta el fondo |
| **Brillo de 1px arriba** | `inset 0 1px 0`. **El** detalle que vende el material |
| **Sombra grande y suave** | `0 16px 40px`. Lo que lo hace flotar en vez de estar pegado |

Lo que concilia esto con la regla 17 es de donde sale el tinte: **no es blanco puro, deriva de
`--n-90`**, o sea que lleva el matiz de la paleta y cambia con ella. Es vidrio de esta marca, no
vidrio generico. El borde nunca es `rgba(255,255,255,.1)`.

Y sigue siendo selectivo: estas cuatro piezas se aplican con **una sola clase**, en pocas
superficies. La regla 16 prohibe el cristal en cada tarjeta, no el cristal.

Qué superficie lo lleva está en el **mapa de capas**, más abajo. Acá va la otra mitad:

- **El borde no es uniforme ni blanco.** Va donde dos superficies realmente se encuentran, y
  tintado hacia la paleta — nunca blanco puro sobre todo.

> **La regla de rendimiento del README §5.10 apunta a lo mismo**: listas largas sin blur por
> ítem, el blur en el contenedor. La restricción estética y la técnica piden que el cristal sea
> escaso. Cuando dos razones independientes apuntan a la misma decisión, la decisión es
> correcta.

---

## Multitemas: el componente nunca conoce el tema

**Requisito del cliente, vinculante desde el primer componente.** La app se va a personalizar:
cambiar el fondo, cambiar el estilo de cristal, cambiar la paleta. Si eso se contempla despues,
hay que reescribir cada componente que escribio un color a mano.

### El modelo: punteros de Windows

En Windows no existe "el cursor". Existen **roles** —seleccion normal, seleccion de texto,
ocupado— y un **esquema** que le asigna un archivo a cada rol. Cambias el archivo del rol
"texto" y solo cambia ese, porque ninguna aplicacion pide `flecha.cur`: pide *el cursor del rol
texto*, y el sistema resuelve cual es.

Eso, en interfaces, se llama **token semantico**, y la regla que lo hace funcionar es una sola:

> **El componente pide un rol, nunca un valor.**

Un boton no dice "fondo `#1a4d2e`". Dice "fondo de superficie flotante". Que color es eso lo
decide el tema, afuera, y el boton no se entera de que cambio.

### Tres niveles

```
1. PRIMITIVOS      --verde-900: oklch(0.22 0.05 155)
                   Valores crudos. NINGUN componente los toca.

2. SEMANTICOS      --superficie-flotante, --texto-primario,
                   --borde-encuentro, --acento-cobro
                   Lo UNICO que los componentes usan. Es el contrato.

3. DE COMPONENTE   --boton-fondo: var(--superficie-flotante)
                   Solo cuando un componente necesita su propia perilla.
```

Un tema es un mapeo distinto del nivel 2. Nada mas.

### No es un tema: son ejes independientes

Lo que el cliente pidio no es "claro / oscuro". Es poder cambiar el fondo **sin** tocar el
cristal, y el cristal **sin** tocar la paleta. Son ejes separados, y van como atributos
independientes en la raiz:

```html
<html data-paleta="verde-noche"
      data-cristal="sutil"
      data-fondo="aurora"
      data-densidad="mostrador">
```

Cada atributo redefine su propio grupo de tokens. Se mueve uno, se mueve solo lo suyo. Sin
recompilar y sin re-renderizar React: es la cascada de CSS haciendo su trabajo.

**El cuarto eje es el que paga los otros tres.** `data-densidad` cambia tamanos de toque y
espaciado. El kiosko de autoservicio que se va a comprar necesita objetivos mucho mas grandes
que los del mostrador, y **va a reusar estos mismos componentes** con otra densidad. Los temas
dejan de ser cosmetica y pasan a ser lo que hace posible el kiosko sin reescribir la interfaz.

### La rampa de neutros sale de un solo numero

Cierra la decision abierta n.º 2. La regla 3 pide neutros derivados del verde de marca, nunca
gris puro. Con OKLCH eso no se escribe a mano:

```css
--marca-hue: 155;
--neutro-100: oklch(0.95 0.012 var(--marca-hue));
--neutro-500: oklch(0.55 0.020 var(--marca-hue));
--neutro-900: oklch(0.18 0.025 var(--marca-hue));
```

OKLCH es perceptualmente uniforme: bajar la luminosidad baja el brillo **que el ojo percibe**,
no un numero arbitrario. Una paleta nueva completa es cambiar `--marca-hue`, y la rampa entera
sigue — con la misma consistencia, y sin gris puro por construccion.

Corre en Electron, asi que controlamos el Chromium: OKLCH, `color-mix()` y `@property` estan
disponibles y no hay soporte que discutir.

### Lo que mata un sistema de temas

**Un color escrito a mano dentro de un componente.** Uno solo, y ese componente deja de
responder al tema para siempre. Nadie lo nota hasta que alguien prueba la segunda paleta y hay
un boton que quedo verde.

Se previene **con CI, no con revision**: un script que falla si aparece un hex, un `rgb()` o un
`oklch()` literal fuera de la capa de primitivos. Mismo patron que `dependency-cruiser`.

### Y lo segundo que lo mata, que es peor porque no se ve

**Un bloque de valores por defecto con especificidad.** Pasó de verdad, en F0, y estuvo así hasta
que alguien miró:

```css
[data-cristal='sutil']    { --cri-blur: 12px; }   /* 0,1,0 */
[data-cristal='presente'] { --cri-blur: 30px; }   /* 0,1,0 */
/* … 40 líneas más abajo, "los valores por defecto" … */
:root { --cri-blur: 12px; }                       /* 0,1,0 — y va después */
```

`:root` y `[data-cristal=…]` tienen **la misma especificidad**. Cuando empatan gana el que va
después en el archivo. El bloque de defaults iba al final, así que **los cuatro ejes estaban
muertos**: mover el selector no hacía nada, en ninguna de las cuatro dimensiones.

Lo grave no es el error, es que **no había nada que mirar**. Sin excepción, sin warning, sin
consola roja. La página se veía perfecta. Se descubrió porque el cliente dijo "no veo la
diferencia" — es decir, por casualidad.

> **Los valores por defecto van en `:where()`, siempre.**

`:where(:root)` tiene especificidad **0,0,0**: pierde contra cualquier eje, sin depender del orden
de los archivos ni de las líneas. Y aplica igual a `primitivos.css`, donde el mismo `:root`
sobrevivía solo porque su `<link>` va antes que el de `ejes.css` — una dependencia invisible entre
dos etiquetas HTML.

Lo verifica `scripts/check-ejes.mjs`, que también exige que **ningún eje tenga una sola variante**:
un eje con una opción no está probado, igual que un sistema de temas con un solo tema.

### Dos reglas que no se negocian

**Un tema pinta, nunca reordena.** Puede cambiar color, blur, radio, espaciado. Nunca **si** algo
se muestra ni **donde**. Un tema que esconde un boton dejo de ser un tema y es una bifurcacion de
producto.

**Un sistema de temas con un solo tema no esta probado.** Misma logica que
`scripts/verify-depcruise.mjs`: hasta que no exista un segundo tema visiblemente distinto, no se
sabe si los tokens estan bien puestos o si hay treinta colores hardcodeados esperando. Por eso
`@agk/ui-glass` **nace con dos variantes de cristal**, no con una.

### Cuando se hace cada cosa

| Momento | Que |
|---|---|
| **F0** | Estructura de tokens, los cuatro ejes definidos, dos variantes de cristal, y el chequeo de CI que prohibe colores crudos |
| **F5** | La pantalla en Ajustes donde el dueno elige. Para entonces es cambiar atributos en la raiz |

---

## Shells: dos estructuras, y por que NO son un tema

**Requisito del cliente.** Se va a poder elegir entre dos estructuras de aplicacion: barra
lateral, o una barra tipo *notch* pegada al borde superior.

### La distincion que hay que respetar

La regla de arriba dice *un tema pinta, nunca reordena*. Cambiar de sidebar a notch **reordena**:
mueve la navegacion de un costado al borde y cambia donde vive el contenido. Meterlo como quinto
eje de tema rompe esa regla el primer dia, y con ella toda la disciplina que la sostiene.

Son dos mecanismos distintos, y cuestan distinto:

| | Paleta · cristal · fondo · densidad | **Shell** |
|---|---|---|
| Que cambia | Valores de tokens CSS | El arbol de componentes |
| Como | Atributo en la raiz, cascada | Un componente por otro, en React |
| Quien decide | El CSS | El shell de la app (`src/app/`) |
| Costo de sumar uno | Un archivo de tokens | Probar las 7 vistas otra vez |

Los dos se eligen desde Ajustes y los dos se guardan igual. Pero se implementan distinto, y
confundirlos es como se termina con vistas que solo funcionan en un layout.

### El contrato

```
app/shells/
├─ TipoShell.ts          la interfaz: que recibe cualquier shell
├─ ShellSidebar.tsx
└─ ShellNotch.tsx
```

Los dos consumen `navigation.ts` —que ya existe y es uno de los dos unicos archivos
compartidos entre los tres devs (§9)— y reciben los mismos huecos: marca, navegacion, acciones
de la derecha, contenido.

### La regla que hace que esto no explote

> **Una vista dibuja contenido, nunca cromo.**

No sabe que existe una barra lateral, no sabe su ancho, y no pone margenes para esquivarla. Si
una vista escribe `margin-left: 240px` porque "ahi esta el sidebar", queda rota en notch para
siempre.

Es el mismo tipo de fuga que un color escrito a mano, y se previene igual: **en CI**, no en una
revision.

### Por que el segundo shell no es cosmetica

Un notch bar en un POS de mostrador es mas lindo pero **menos usable** que un sidebar: menos
etiquetas visibles, un dropdown de por medio, mas clics para lo mismo. Para el dueno tomando
ordenes ocho horas seguidas, el sidebar gana.

**Pero el shell notch es el shell del kiosko.** El cliente de autoservicio no necesita siete
items de navegacion: necesita dos o tres objetivos grandes y cromo minimo. Ese shell, con
`data-densidad="kiosko"`, **es esa pantalla** — sin reescribir ni una vista.

Igual que el eje de densidad, deja de ser una opcion cosmetica y pasa a ser infraestructura del
roadmap.

### Sobre el componente de referencia que paso el cliente

Sirve como referencia de forma. **No se copia**, por cinco razones concretas:

1. **Es Tailwind + shadcn.** El kit de este proyecto es propio, en `packages/ui-glass` (§2).
2. **Tiene los colores incrustados** —`bg-zinc-950`, `dark:bg-zinc-200`, `text-zinc-50`, decenas
   de veces—. Es literalmente lo que la arquitectura multitema prohibe: con eso adentro, el
   notch no responderia a ninguna paleta.
3. **Trae `framer-motion` por una sola cosa:** el `layoutId` de la pastilla que se desliza entre
   pestanas. **No se agrega.** Esa animacion es una transicion CSS sobre un elemento
   posicionado, y corremos en Chromium propio. Una libreria de animacion entera por un efecto
   contradice la lista de "deliberadamente ausentes" del §2. Se revisa si aparece un caso real
   de animacion coordinada.
4. **La mitad es responsive para movil** —breakpoints `xl:`, dropdown colapsado—. La app corre
   en una PC de mostrador; eso es codigo que hay que mantener y que nadie ejecuta. Parte puede
   servir para el kiosko, y ahi se recupera.
5. **`fixed inset-0 h-screen w-screen`** se aduena de la ventana entera, y en Electron eso choca
   con la barra de titulo y con el aviso del updater.

### Cuando se hace cada cosa

| Momento | Que |
|---|---|
| **F0** | El contrato, `ShellSidebar` completo, y `ShellNotch` funcional pero minimo — sin dropdown movil ni alas SVG pulidas. Suficiente para probar que la costura aguanta |
| **F5** | `ShellNotch` terminado, ya sabiendo como se ven las 7 vistas adentro, y el selector en Ajustes |

Un shell que solo existe en el papel no prueba nada, igual que un sistema de temas con un solo
tema.

---

## Decisiones abiertas — se cierran en F0

Prohibir no alcanza. Hay que decidirlas positivamente antes de escribir el kit.
**Las tres están cerradas.**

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

Esa última frase estuvo escrita acá un buen rato mientras el HTML las traía de
`fonts.googleapis.com`. No fallaba: en el local, sin internet, habrían caído a Segoe UI en
silencio y `tabular-nums` —el requisito que decidió toda esta sección— habría dejado de existir.
Los archivos viven ahora en `packages/ui-glass/src/tokens/fuentes.css`, que va **primero** en la
cadena de CSS. Las fuentes son del kit, no del HTML de quien lo use.

Dos cosas que se comprobaron midiendo, no leyendo:

- Los `@font-face` declaran `Instrument Sans Variable` y `Bricolage Grotesque Variable`, **con
  el sufijo**. `'Instrument Sans'` a secas no falla: cae al siguiente de la lista sin decir nada,
  que es exactamente el modo de fallar que esto vino a evitar.
- `tabular-nums` sigue vivo en los archivos variables: sobre el build real, `111111` y `000000`
  miden lo mismo con la feature (144 px) y muy distinto sin ella (91 px contra 163).

### 2. Rampa de neutros — CERRADA

Se deriva de `--marca-hue` con OKLCH. Ver *Multitemas*, arriba. Queda por elegir cuantos pasos
tiene la rampa y sus valores de luminosidad, que es trabajo de maquetar, no una decision de
arquitectura.

Lo que si queda fijo: **ningun gris puro, y ningun color crudo fuera de la capa de primitivos**,
verificado en CI.

### 3. Mapa de capas — CERRADA

**El cristal es del cromo, no del contenido.** El shell y los modales flotan sobre la app; todo
lo que vive dentro del área de contenido es sólido y se separa por contraste.

| Superficie | Cristal | Por qué |
|---|---|---|
| Shell — barra lateral o notch | **Sí** | Es lo único que está sobre el fondo animado del cliente. Es donde el material se ve |
| Modal, diálogo, hoja de cobro | **Sí** | Interrumpe. El blur separa lo activo de lo que quedó atrás, y ahí sí hace trabajo |
| Panel de orden | No — `--sup-panel` | Vive dentro del contenido. Es donde el cajero lee cifras ocho horas, y el texto sobre vidrio se lee peor |
| Tarjeta de producto, fila de lista | No — sólida | Son decenas. Es exactamente lo que §5.10 prohíbe |
| Popover, menú, toast | No — `--sup-elevada` | Chicos y transitorios. Un blur de 200 ms no se aprecia y sí se paga |

**Presupuesto de blur, que es lo que este mapa gasta:**

| Situación | Fronteras |
|---|---|
| En reposo | **1** — el shell |
| Con un modal abierto | **2** — el modal sobre el shell. El único 2 legítimo |
| Cualquier otra cosa | **3 nunca** |

Esto cierra una contradicción que estuvo escrita en los dos documentos: acá decía *"una frontera
por pantalla"* y el README §5.10 decía *"máximo 2–3"*, afirmando además que coincidían. Eran dos
cosas distintas mal escritas como una: **1 es el objetivo estético, 2–3 era el techo técnico.**
El presupuesto de arriba es el que rige.

> **El cristal significa "esto flota sobre la app", no "esto es importante".**

Si algo es importante, se resuelve con contraste, tamaño o el acento. En el momento en que el
cristal se usa para jerarquizar, aparece en todas partes y deja de significar nada.

---

## Revisión

**La mitad ya no se revisa a mano.** Una lista de dieciséis puntos se corre entera la primera
vez y después no, que es exactamente cómo este repo terminó afirmando "acá no se copia
ninguno" encima de once líneas copiadas. Los puntos con una definición mecánica los corre
`pnpm verificar`; los que necesitan ojos son los que quedan abajo.

**Automáticos** — fallan en CI, no hace falta mirarlos:

| Punto | Guardia |
|---|---|
| Cero morado, y ninguna paleta con hue morado | `check-diseno` |
| Ningún neutro con los tres canales iguales | `check-diseno` |
| Sin tracking negativo en titulares | `check-diseno` |
| Sin resplandor de color bajo un botón | `check-diseno` |
| Sin emojis como iconos | `check-diseno` |
| Radios de la escala, ninguno escrito a mano | `check-diseno` |
| El cristal es del cromo, nunca del contenido | `check-diseno` |
| Ningún color crudo fuera de los primitivos | `check-tokens` |
| Los cuatro ejes vivos, ningún default que los pise | `check-ejes` |
| La vista no dibuja cromo; los dos shells cumplen el contrato | `check-shells` |
| Presupuesto de blur: 1 en reposo, 2 con modal, nunca 3 | `presupuestoBlur`, en runtime |

**A ojo** — se agregan al PR de cualquier cambio visual:

```
□ Sin subtítulo gris de relleno bajo un título.
□ Sin flecha ni borde degradado en botones.
□ Sin pastilla sobre el titular.
□ Bordes tintados, no blancos, y solo donde dos superficies se encuentran.
□ Fondo: el animado del cliente. Sin cuadrícula de puntos.
□ Se ve bien en los DOS shells, no solo en el de siempre.
□ Se ve bien en las DOS variantes de cristal, no solo en la de siempre.
```

Si un punto no se cumple y hay una razón, se escribe en el PR. Si no hay razón, se corrige.
Y si un punto de la lista de abajo resulta ser mecanizable, sube a la tabla de arriba: la
lista corta es la que se lee de verdad.
