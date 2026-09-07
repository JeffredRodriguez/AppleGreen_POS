import { useState } from 'react';
import { Boton, Campo, Cifra, Estado, Panel } from '@agk/ui-glass';
import {
  buscarProductos,
  comoSeLlamaLaCuenta,
  estaEnElMenu,
  formatearColones,
  gruposDelProducto,
  seMuestraLaCategoria,
  uuidV7
} from '@agk/core';
import type {
  Categoria,
  Colones,
  CuentaAbierta,
  GrupoDeVariantes,
  Producto,
  Promotion,
  Variante as VarianteDelCatalogo
} from '@agk/core';
import { urlDeFoto } from '../../shared/datos/index.js';
import {
  agregar,
  aplicarDescuento,
  conLasPromos,
  esAutomatico,
  nombreDeLaPromo,
  cambiarCantidad,
  TIPOS_DEL_MOSTRADOR,
  cambiarNota,
  carritoVacio,
  clienteDeLaOrden,
  ponerCliente,
  ponerNotaDeLaOrden,
  ponerTipo,
  precioDeUnaUnidad,
  quitar,
  quitarDescuento,
  sePuedeCobrar,
  seEscribeElNombre,
  totalDeLaLinea,
  totales,
  vaciarLaOrden
} from './carrito.js';
import type {
  Carrito,
  DescuentoAAplicar,
  PagoDelCobro,
  VarianteElegida
} from './carrito.js';
import { Cobrada } from './Cobrada.js';
import { IconoBasurero, IconoLapiz, IconoMas } from './iconos.js';
import { Confirmacion, PagoDeLaOrden } from '../../shared/ui/index.js';
import type { ResultadoDelCobro } from '../../shared/ui/index.js';
import { Descuento } from './Descuento.js';
import { NotaDeLaOrden } from './NotaDeLaOrden.js';
import { EleccionDeVariantes } from './EleccionDeVariantes.js';

/**
 * EL MOSTRADOR: el catalogo a la izquierda, la orden a la derecha.
 *
 * Es la pantalla donde se pasa el dia, asi que manda una sola cosa: **cuantos
 * toques cuesta una venta**. Un producto SIN variantes se agrega con un clic
 * —sin abrir nada, sin elegir cantidad— y la cantidad se ajusta despues si
 * hace falta, que es lo que pasa una de cada diez veces.
 *
 * Un producto CON variantes abre la eleccion en la columna del catalogo, con
 * la orden todavia a la vista. Solo los que tienen preguntas la abren: cobrarle
 * ese paso a los cien productos simples por los cinco que tienen tamaño seria
 * hacer mas lento lo que mas se repite.
 *
 * No sabe de IPC ni de la replica: recibe listas y devuelve una orden cobrada.
 * Es la misma costura que `ListaDeCatalogo`, y sirve para lo mismo — poder
 * mirarla en el banco sin levantar Electron.
 */

export interface MostradorProps {
  categorias: readonly Categoria[];
  productos: readonly Producto[];
  grupos: readonly GrupoDeVariantes[];
  variantes: readonly VarianteDelCatalogo[];
  /**
   * Las promos configuradas, TODAS: la vigencia la decide el evaluador, que es
   * donde esa regla vive y esta probada (README 5.16).
   */
  promociones?: readonly Promotion[];
  /**
   * QUE HORA ES, con el reloj CORREGIDO.
   *
   * Una funcion y no un `Date`: la vigencia de una promo se mide cuando el
   * carrito cambia, no cuando se montó la pantalla, y un mostrador abierto ocho
   * horas seguidas evaluaría toda la tarde con la hora de la mañana.
   *
   * El offset lo sabe el proceso principal (README 5.5). Con la hora cruda de
   * una PC atrasada, una promo "de 2 a 5" arranca cuando la PC dice que son las
   * dos — no cuando lo son.
   */
  ahora?: () => Date;
  /**
   * Escribe la orden. `ordenId` es la clave de idempotencia (README 5.17): la
   * misma en cada reintento del mismo cobro, para que dos toques del boton no
   * produzcan dos ventas.
   */
  alCobrar: (
    carrito: Carrito,
    ordenId: string,
    pagos: PagoDelCobro[]
  ) => Promise<ResultadoDelCobro>;
  /**
   * ABRE LA CUENTA: escribe la orden SIN pagos, para cobrarla cuando el
   * cliente se vaya. Ausente = este mostrador no ofrece cuentas.
   *
   * Lleva el mismo `ordenId` que `alCobrar` y por la misma razón: es la clave
   * de idempotencia (README 5.17), y abrir la cuenta dos veces por un toque
   * repetido dejaría dos comandas de lo mismo en la cocina.
   */
  alAbrirCuenta?: (carrito: Carrito, ordenId: string) => Promise<ResultadoDelCobro>;
  /**
   * LA CUENTA A LA QUE SE LE ESTA SUMANDO UNA RONDA, si hay una.
   *
   * ──────────────────────────────────────────────────────────────────────────
   * CON ESTO PUESTO, EL MOSTRADOR NO COBRA.
   *
   * Lo que se arme va a ser una orden NUEVA que apunta a esa cuenta —una orden
   * escrita no se edita (README 5.1)— y su plata entra cuando se cobre la
   * cuenta entera, no ahora. Por eso el pie de la orden cambia entero: en vez
   * de los métodos de pago hay un solo botón, y la salida es una.
   *
   * Cobrar una ronda suelta sería posible y no se ofrece: partiría en dos la
   * plata de una mesa que se va a levantar junta, y el arqueo tendría que
   * explicar por qué la mitad de una cuenta entró tres horas antes.
   * ──────────────────────────────────────────────────────────────────────────
   */
  cuentaDestino?: CuentaAbierta;
  /** Escribe la ronda. Mismo `ordenId` y misma idempotencia que las otras dos. */
  alSumarALaCuenta?: (carrito: Carrito, ordenId: string) => Promise<ResultadoDelCobro>;
  /** Salir del modo sin agregar nada. Lo maneja el shell, que es el dueño. */
  alSoltarLaCuenta?: () => void;
}

export function Mostrador({
  categorias,
  productos,
  grupos,
  variantes,
  promociones = [],
  ahora = () => new Date(),
  alCobrar,
  alAbrirCuenta,
  cuentaDestino,
  alSumarALaCuenta,
  alSoltarLaCuenta
}: MostradorProps) {
  const [carrito, ponerCarrito] = useState<Carrito>(carritoVacio());
  const [categoriaActiva, setCategoriaActiva] = useState<string | null>(null);
  /** El producto cuyas variantes se estan eligiendo, si hay uno. */
  const [eligiendo, setEligiendo] = useState<Producto | null>(null);
  /**
   * BUSCAR ES MAS RAPIDO QUE ENCONTRAR LA PESTAÑA.
   *
   * Con veinte categorias, las pestañas ocupaban tres filas y un tercio de la
   * pantalla, y encontrar una era leerlas todas. Escribir "bat" cruza el menu
   * entero en dos toques. Mientras hay texto las pestañas no se muestran: no
   * aplican, y dejarlas encendidas hace creer que el resultado esta filtrado
   * por la que este activa.
   */
  const [buscado, setBuscado] = useState('');
  /** La linea cuya nota se esta escribiendo, si hay una. */
  const [notando, setNotando] = useState<string | null>(null);
  /**
   * LO QUE SE VA A SACAR DE LA ORDEN, ESPERANDO EL SI.
   *
   * ──────────────────────────────────────────────────────────────────────────
   * POR QUE SACAR UNA LINEA PREGUNTA, SI ES UN TOQUE.
   *
   * Porque el error no se ve. La orden es una lista que se mira de reojo
   * mientras se habla con quien pide, y la × vive pegada al monto de la linea,
   * en una fila de 2px de separacion: el dedo que apunta al monto y cae en la
   * × saca un producto sin dejar rastro. Eso se descubre en la cocina, o
   * peor, en el vuelto.
   *
   * Un toque de mas cuesta un segundo. Un producto que no se cobro cuesta el
   * producto.
   *
   * `null` es "no hay nada preguntando". Guarda el id y no la linea entera
   * porque la linea puede cambiar mientras el dialogo esta abierto —el `+` de
   * otra fila, una promo que se recalcula— y lo que hay que sacar es esa
   * linea, no la copia de como estaba.
   * ──────────────────────────────────────────────────────────────────────────
   */
  const [sacando, setSacando] = useState<string | null>(null);
  /** Si se esta preguntando por vaciar la orden entera. */
  const [vaciando, setVaciando] = useState(false);
  /** Si se esta preguntando por sumarle esta ronda a la cuenta. */
  const [sumando, setSumando] = useState(false);
  /** Mientras se escribe la ronda. Igual que `ocupado` en el panel de cobro. */
  const [sumandoAhora, setSumandoAhora] = useState(false);
  /** Lo que salio mal al sumar la ronda, si algo salio mal. */
  const [errorDeLaRonda, setErrorDeLaRonda] = useState('');
  /**
   * SI QUIEN COBRA YA CERRO EL CAMPO DEL NOMBRE.
   *
   * El campo ocupaba una etiqueta, una casilla y su hueco —tres renglones— en
   * el panel más apretado de la app, y el 90% del tiempo ya tenía la respuesta
   * adentro. Escrito, el nombre se va a la cabecera y el campo se cierra; el
   * lápiz lo vuelve a abrir con el foco puesto, que es todo lo que hace falta
   * para corregir un "Conrad" mal oído.
   *
   * Se guarda tecla por tecla, igual que la nota de una línea, así que Enter y
   * salir del campo no GUARDAN nada: cierran. Que las dos cosas cierren es
   * porque las dos significan lo mismo —"ya está"— y una sola dejaría la mitad
   * de la gente buscando la otra.
   *
   * ──────────────────────────────────────────────────────────────────────────
   * DICE "LO CERRE", NO "LO ESTOY ESCRIBIENDO", Y ESA VUELTA ES EL ARREGLO.
   *
   * Antes era `nombrando` = "estoy escribiendo", y solo el lápiz la encendía.
   * Como el campo se dibujaba mientras no hubiera nombre, la PRIMERA letra
   * dejaba el nombre puesto con la bandera todavía en falso — y el campo se
   * desmontaba encima de quien estaba tecleando. Escribir "wade" daba "w" en
   * la cabecera y había que abrir el lápiz una vez por letra.
   *
   * Al revés, ninguna tecla toca este estado: escribir no puede cerrar nada,
   * y no porque alguien se acuerde de encender una bandera en el `onChange`
   * —esa línea se borra sin que ningún test se entere— sino porque no hay qué
   * encender. El bug deja de ser posible en vez de quedar arreglado.
   * ──────────────────────────────────────────────────────────────────────────
   */
  const [nombreCerrado, setNombreCerrado] = useState(false);
  /**
   * QUE EL CAMPO ENTRE CON EL FOCO PUESTO. Solo lo pide el lápiz: el gesto es
   * "corregir esto" y pedir un toque más sería cobrar dos veces por lo mismo.
   *
   * Aparte de `nombreCerrado` porque son dos preguntas distintas — el campo
   * también se abre solo cuando todavía no hay nombre, y ahí robarle el foco a
   * quien está tocando productos sería un teclado que aparece sin que nadie lo
   * pida.
   */
  const [focoEnElNombre, setFocoEnElNombre] = useState(false);
  /**
   * EL ID DE LA ORDEN, QUE ES LA CLAVE DE IDEMPOTENCIA (README 5.17).
   *
   * Nace en el PRIMER intento de cobro y no se mueve hasta que uno sale bien:
   * si el primero falla —se cayó la red a media escritura— y alguien vuelve a
   * darle, tiene que ser el mismo id. Generarlo en cada toque produciría dos
   * ventas de una, y la segunda entraría sin que nadie la pida.
   *
   * Antes nacía al ENTRAR a la pantalla de cobro. Esa pantalla ya no existe,
   * así que el momento pasó a ser el toque de "Cobrar".
   */
  const [idDelCobro, setIdDelCobro] = useState<string | null>(null);
  /**
   * LO QUE SE ACABA DE COBRAR, o `null`.
   *
   * Mientras no sea nulo, esa pantalla ocupa todo: el número de orden y el
   * vuelto son lo único que hay que hacer en ese momento, y un mostrador vacío
   * detrás de una frase chiquita no lo dice.
   */
  const [cobrada, setCobrada] = useState<{
    numero: string | undefined;
    cliente: string | undefined;
    vuelto: Colones;
    /**
     * QUE PASO, en dos palabras. Cobrar no es lo unico que termina una orden.
     *
     * La misma pantalla la usan las tres salidas, y decir "Cobrado" sobre una
     * cuenta que se abrio —o sobre una ronda que se le sumo a otra— es decir
     * que entro plata que no entro. En una app de dinero eso no es un detalle
     * de redaccion.
     */
    hecho: string;
  } | null>(null);

  /**
   * CERRAR EL CAMPO DEL NOMBRE, en un solo sitio.
   *
   * Lo piden cuatro cosas —Enter, Escape, salir del campo, y una orden que se
   * fue— y las cuatro tienen que mover los DOS estados. Sueltas, la que se
   * olvidara del foco dejaría el próximo lápiz abriendo un campo muerto.
   */
  const cerrarElNombre = (): void => {
    setNombreCerrado(true);
    setFocoEnElNombre(false);
  };

  /**
   * Y VOLVER AL PRINCIPIO cuando la orden se fue. El carrito queda vacío, así
   * que el campo ni se dibuja; lo que se deshace es el "ya lo cerré" de la
   * orden anterior, para que la próxima vuelva a preguntar el nombre sola.
   */
  const reiniciarElNombre = (): void => {
    setNombreCerrado(false);
    setFocoEnElNombre(false);
  };

  /*
   * TODO CAMBIO DEL CARRITO PASA POR ACA, y por eso las promos no se pueden
   * quedar viejas: el motor es una funcion del carrito, y se vuelve a evaluar
   * entero en cada toque en vez de ir sumando lo que fue pasando (README 5.16).
   *
   * Se reevalua al MOVER el carrito y no en cada render: una promo que cambia
   * de vigencia a mitad de una orden ya armada movería el total mientras
   * alguien lo lee en voz alta. En el próximo toque entra.
   */
  const setCarrito = (siguiente: Carrito | ((c: Carrito) => Carrito)): void => {
    ponerCarrito((antes) => {
      const c = typeof siguiente === 'function' ? siguiente(antes) : siguiente;
      return conLasPromos(c, promociones, categoriaDelProducto, ahora());
    });
  };

  /** La categoría de un producto, para el alcance de las promos. */
  const categoriaDelProducto = (productoId: string): string =>
    productos.find((p) => p.id === productoId)?.categoriaId ?? '';

  const visibles = categorias.filter(seMuestraLaCategoria);
  /*
   * `null` ES "TODO EL MENU", y es con lo que abre.
   *
   * Antes abria en `visibles[0]`, o sea en la categoria que quedara primera por
   * `sort_order`: un recorte arbitrario que escondia el resto del menu sin
   * decirlo. Con la pestaña de todo, la primera pantalla muestra lo que hay y
   * las categorias sirven para lo que sirven — recortar cuando alguien quiere
   * recortar.
   */
  const activa = categoriaActiva;
  const buscando = buscado.trim() !== '';
  const enElMenu = productos.filter(estaEnElMenu);
  const delMenu = buscando
    ? buscarProductos(enElMenu, buscado)
    : enElMenu.filter((p) => activa === null || p.categoriaId === activa);

  const cuenta = totales(carrito);

  /* LA LINEA POR LA QUE SE ESTA PREGUNTANDO. Se busca cada vez y no se guarda
     una copia: si mientras el diálogo está abierto esa línea se fue por otro
     camino, `find` devuelve `undefined` y la pregunta desaparece sola en vez
     de ofrecer sacar algo que ya no está. */
  const laLineaQueSeSaca = carrito.lineas.find((l) => l.id === sacando);

  /*
   * EN CUANTO QUEDA LA ORDEN SI SE HACE ESTO.
   *
   * El número que contesta la pregunta, y no se puede sacar restando: sacar
   * una línea también se lleva sus descuentos, y puede DESARMAR una promoción
   * —el 2x1 que dejó de tener par vuelve a cobrarse entero— así que el total
   * de después no es el de antes menos la línea. Se calcula con el mismo
   * `conLasPromos` que usa `setCarrito`, o sea con el resultado de verdad.
   */
  const comoQuedaria = (c: Carrito): number =>
    totales(conLasPromos(c, promociones, categoriaDelProducto, ahora())).total;

  /*
   * LA FOTO DE LA LINEA SE BUSCA, NO SE CONGELA.
   *
   * El nombre y el precio SI se congelan al agregar —son lo que se vendió— pero
   * la foto no es un dato de la venta: es cómo se reconoce el producto mientras
   * el carrito está abierto. Guardarla en la línea la haría viajar hasta la
   * orden escrita sin que nadie la use.
   */
  const fotoDelProducto = (productoId: string): string | null =>
    productos.find((p) => p.id === productoId)?.foto ?? null;

  const meter = (p: Producto, elegidas: readonly VarianteElegida[] = []): void => {
    setCarrito((c) =>
      agregar(c, {
        productoId: p.id,
        nombre: p.nombre,
        precioUnitario: p.precio,
        variantes: elegidas
      })
    );
  };

  if (cobrada !== null) {
    return (
      <Cobrada
        numero={cobrada.numero}
        cliente={cobrada.cliente}
        vuelto={cobrada.vuelto}
        hecho={cobrada.hecho}
        alSeguir={() => setCobrada(null)}
      />
    );
  }

  const preguntas = eligiendo === null ? [] : gruposDelProducto(grupos, variantes, eligiendo.id);

  return (
    <div className="mostrador">
      <section className="mostrador-catalogo">
        {eligiendo !== null && preguntas.length > 0 ? (
          <EleccionDeVariantes
            producto={eligiendo}
            grupos={preguntas}
            alCancelar={() => setEligiendo(null)}
            alAgregar={(elegidas) => {
              meter(eligiendo, elegidas);
              setEligiendo(null);
            }}
          />
        ) : (
          <>
            <div className="mostrador-buscar">
              <Campo
                etiqueta="Buscar en el menú"
                value={buscado}
                placeholder="Nombre del producto"
                onChange={(evento) => setBuscado(evento.target.value)}
              />
              {buscando ? (
                <Boton variante="fantasma" onClick={() => setBuscado('')}>
                  Ver por categoría
                </Boton>
              ) : null}
            </div>

            {buscando ? (
              <p className="mostrador-resultados">
                {delMenu.length === 1
                  ? '1 producto en todo el menú'
                  : `${String(delMenu.length)} productos en todo el menú`}
              </p>
            ) : (
              /* UNA SOLA FILA QUE SE DESLIZA. Envueltas en varias filas, veinte
                 categorías se comen un tercio de la pantalla — y lo que hay
                 abajo es lo que se vende. */
              <div className="mostrador-pestanas" role="tablist" aria-label="Categorías">
                {/* TODO EL MENU, primero y siempre. Sin esta pestaña el menu
                    completo solo se podia ver buscando algo, o sea sabiendo de
                    antemano que se busca — y la pregunta del mostrador suele
                    ser justo la contraria: "¿qué tienen?". */}
                <Boton
                  variante={activa === null ? 'normal' : 'fantasma'}
                  onClick={() => setCategoriaActiva(null)}
                >
                  Todo el menú
                </Boton>
                {visibles.map((c) => (
                  <Boton
                    key={c.id}
                    variante={c.id === activa ? 'normal' : 'fantasma'}
                    onClick={() => setCategoriaActiva(c.id)}
                  >
                    {c.nombre}
                  </Boton>
                ))}
              </div>
            )}

            {delMenu.length === 0 ? (
              <Panel>
                <p>
                  {buscando
                    ? `Nada en el menú se llama así.`
                    : visibles.length === 0
                      ? 'Todavía no hay catálogo. Cargalo en Productos.'
                      : activa === null
                        ? /* Con la pestaña de todo puesta, "en esta categoría"
                             seria mentira: no hay categoría. Y el motivo es
                             otro — hay catálogo, pero está todo agotado. */
                          'Todo el menú está agotado por hoy.'
                        : 'No hay nada disponible en esta categoría.'}
                </p>
              </Panel>
            ) : (
              <div className="mostrador-cuadricula">
                {delMenu.map((p) => (
                  <BotonDeProducto
                    key={p.id}
                    producto={p}
                    tieneVariantes={gruposDelProducto(grupos, variantes, p.id).length > 0}
                    alTocar={() => {
                      // La pregunta se hace UNA vez, aca: si el producto no
                      // tiene grupos vivos, entra derecho al carrito.
                      if (gruposDelProducto(grupos, variantes, p.id).length > 0) {
                        setEligiendo(p);
                      } else {
                        meter(p);
                      }
                    }}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </section>

      <section className="mostrador-orden">
        <Panel nivel="elevada">
          <div className="orden">
            {/* SUMANDO A UNA CUENTA: se dice arriba de todo y no se puede no
                verlo. Lo que se arme acá no se va a cobrar —va a la cuenta— y
                confundir las dos cosas es mandar comida sin cobrarla, o cobrar
                dos veces la misma mesa.

                Con su salida al lado: quien entró por error tiene que poder
                volver sin buscar el menú. */}
            {cuentaDestino === undefined ? null : (
              <div className="orden-en-cuenta">
                <div className="orden-en-cuenta-que">
                  <span>Sumando a la cuenta de</span>
                  <strong>{comoSeLlamaLaCuenta(cuentaDestino)}</strong>
                </div>
                <Boton variante="fantasma" onClick={() => alSoltarLaCuenta?.()}>
                  Salir
                </Boton>
              </div>
            )}

            <header className="orden-encabezado">
              <h2>Orden en curso</h2>

              {/* EL NOMBRE, ARRIBA Y A LA DERECHA. Es de la orden entera —no de
                  una línea— así que va donde está el título de la orden. Es un
                  botón porque su único gesto es corregirlo: el lápiz dice qué
                  pasa al tocarlo, y el nombre entero es zona de toque para que
                  no haya que apuntarle a un icono de 16px. */}
              <div className="orden-encabezado-acciones">
                {/*
                 * CERRADO SIN NOMBRE TAMBIEN TIENE PUERTA DE VUELTA.
                 *
                 * Antes solo estaba el lápiz, y el lápiz necesita un nombre que
                 * corregir. Cerrar el campo en blanco dejaba la orden sin
                 * ninguna forma de nombrarla, y por eso el campo se abría solo
                 * mientras no hubiera nombre — la excepción que arrastraba el
                 * bug de la primera letra (ver `seEscribeElNombre`).
                 *
                 * Con esta puerta, cerrar en blanco es una salida legítima: la
                 * cabecera dice "Ponerle nombre" y el campo puede quedarse
                 * cerrado sin dejar a nadie encerrado.
                 */}
                {seEscribeElNombre(carrito, nombreCerrado) || carrito.lineas.length === 0 ? null : (
                  <button
                    type="button"
                    className="orden-cliente-puesto"
                    data-vacio={clienteDeLaOrden(carrito) === undefined ? 'si' : 'no'}
                    aria-label={
                      clienteDeLaOrden(carrito) === undefined
                        ? 'Ponerle un nombre a la orden'
                        : `Corregir el nombre: ${clienteDeLaOrden(carrito) ?? ''}`
                    }
                    onClick={() => {
                      setNombreCerrado(false);
                      setFocoEnElNombre(true);
                    }}
                  >
                    <span>{clienteDeLaOrden(carrito) ?? 'Ponerle nombre'}</span>
                    <span className="orden-cliente-lapiz" aria-hidden="true">
                      <IconoLapiz />
                    </span>
                  </button>
                )}

                {/* VACIAR LA ORDEN. Aparece con la primera línea y se va con la
                    última: un basurero sobre una orden vacía es un botón que no
                    puede hacer nada, y ocupa el mismo sitio que el nombre.

                    Es un icono sin palabra porque comparte la línea con el
                    título; y va en la cabecera —no al pie, entre los botones de
                    cobrar— porque pertenece a la orden entera, no al cobro. */}
                {carrito.lineas.length === 0 ? null : (
                  <button
                    type="button"
                    className="orden-vaciar"
                    aria-label="Vaciar la orden"
                    onClick={() => setVaciando(true)}
                  >
                    <IconoBasurero />
                  </button>
                )}
              </div>
            </header>

            {/* PARA COMER AQUÍ O PARA LLEVAR. Se elige antes de agregar nada,
                que es cuando la persona lo dice, y sale impreso en el ticket.
                Hasta ahora el mostrador mandaba siempre "para comer aquí". */}
            {/*
             * PARA COMER AQUI O PARA LLEVAR, COMO UN CONTROL DE DOS POSICIONES.
             *
             * ────────────────────────────────────────────────────────────────
             * ANTES SE VEIA UNA SOLA OPCION, Y ESE ERA EL PROBLEMA.
             *
             * Eran dos `Boton`, el elegido en `normal` y el otro en `fantasma`
             * —sin borde y con el texto tenue—. Sobre el panel oscuro eso no se
             * lee como "la otra opción": se lee como una palabra apagada al
             * lado de un botón, o directamente como un título. Quien no sabía
             * que "Para llevar" existía no tenía cómo enterarse.
             *
             * Un control de dos posiciones dibuja el CARRIL entero: se ve que
             * hay dos casillas, que una está tomada y que la otra está libre.
             * La forma dice cuántas opciones hay antes de leer una palabra.
             *
             * `role="group"` con `aria-pressed` y no el `role="tablist"` que
             * había: no eran pestañas —nada cambia de panel— y un tablist sin
             * hijos `role="tab"` le miente al lector de pantalla. Dos botones
             * que se pueden presionar es lo que esto es.
             * ────────────────────────────────────────────────────────────────
             */}
            <div className="orden-tipo" role="group" aria-label="Cómo se lleva">
              {TIPOS_DEL_MOSTRADOR.map((t) => (
                <button
                  key={t.valor}
                  type="button"
                  className="orden-tipo-opcion"
                  aria-pressed={carrito.tipo === t.valor}
                  onClick={() => setCarrito((c) => ponerTipo(c, t.valor))}
                >
                  {t.texto}
                </button>
              ))}
            </div>

            {carrito.lineas.length === 0 ? (
              <p className="orden-vacia">Tocá un producto para empezar.</p>
            ) : (
              <ul className="orden-lineas">
                {carrito.lineas.map((l) => (
                  <li className="orden-linea" key={l.id}>
                    <FotoDeLinea foto={fotoDelProducto(l.productoId)} />

                    {/* LOS ± SE VEN COMO BOTONES. En `fantasma` quedaban en
                        texto tenue sin borde: dos símbolos de un carácter con
                        3,3:1 de contraste, que es el gesto que más se repite
                        una vez que la orden está armada. Se leen como control
                        porque lo son. La × sí se queda tenue: sacar una línea
                        no se invita, se permite. */}
                    <div className="orden-linea-cantidad">
                      <Boton
                        variante="normal"
                        /* BAJAR DE UNO ES SACAR LA LINEA, asi que pregunta lo
                           mismo que la ×. `cambiarCantidad` con cero ya llamaba
                           a `quitar` —el − era una segunda puerta al mismo
                           borrado— y sin esto quedaba la puerta sin timbre. */
                        onClick={() => {
                          if (l.cantidad <= 1) {
                            setSacando(l.id);
                            return;
                          }
                          setCarrito((c) => cambiarCantidad(c, l.id, l.cantidad - 1));
                        }}
                        aria-label={`Quitar uno de ${l.nombre}`}
                      >
                        −
                      </Boton>
                      <Cifra>{String(l.cantidad)}</Cifra>
                      <Boton
                        variante="normal"
                        onClick={() => setCarrito((c) => cambiarCantidad(c, l.id, l.cantidad + 1))}
                        aria-label={`Agregar uno de ${l.nombre}`}
                      >
                        +
                      </Boton>
                    </div>

                    <div className="orden-linea-que">
                      <span className="orden-linea-nombre">{l.nombre}</span>
                      {l.variantes.length === 0 ? null : (
                        <span className="orden-linea-detalle">
                          {l.variantes.map((v) => v.name).join(' · ')}
                        </span>
                      )}
                      <span className="orden-linea-detalle">
                        {formatearColones(precioDeUnaUnidad(l))} c/u
                      </span>

                      {/* LA NOTA PARA LA COCINA. Cerrada es una línea de texto
                          tenue, no un campo: un formulario por producto llenaría
                          la orden de cajas vacías. Abierta se escribe y se
                          guarda tecla por tecla — no hay botón de guardar
                          porque no hay nada que confirmar. */}
                      {notando === l.id ? (
                        <input
                          className="orden-linea-nota"
                          value={l.notas ?? ''}
                          autoFocus
                          maxLength={60}
                          placeholder="sin cebolla, para llevar…"
                          aria-label={`Nota para ${l.nombre}`}
                          onChange={(evento) => {
                            setCarrito((c) => cambiarNota(c, l.id, evento.target.value));
                          }}
                          onBlur={() => setNotando(null)}
                          onKeyDown={(evento) => {
                            if (evento.key === 'Enter' || evento.key === 'Escape') {
                              setNotando(null);
                            }
                          }}
                        />
                      ) : (
                        <button
                          type="button"
                          className="orden-linea-nota-abrir"
                          data-tiene={l.notas === undefined ? 'no' : 'si'}
                          onClick={() => setNotando(l.id)}
                        >
                          {/* EL MAS SOLO CUANDO NO HAY NOTA. Vacío, esto es una
                              invitación y el signo dice qué gesto es; con la
                              nota escrita lo que importa es leerla, y un icono
                              al lado del texto de cocina compite con él. */}
                          {l.notas === undefined ? (
                            <span className="orden-linea-nota-mas" aria-hidden="true">
                              <IconoMas />
                            </span>
                          ) : null}
                          {l.notas ?? 'Agregar una nota'}
                        </button>
                      )}
                    </div>

                    <Cifra>{formatearColones(totalDeLaLinea(l))}</Cifra>

                    {/* UN BASURERO Y NO UNA ×. La × es la de cerrar: está en
                        cada ventana, cada aviso y cada modal de esta app, y
                        significa "salir de acá". Sobre una línea de la orden
                        decía "quitar esto" con el dibujo de "dejalo como
                        está", que son cosas distintas y una es irreversible.

                        El de la cabecera es el mismo dibujo porque es el mismo
                        gesto sobre otro alcance: uno saca una línea, el otro
                        vacía la orden. Lo que se saca lo dice cada pregunta. */}
                    <Boton
                      variante="fantasma"
                      onClick={() => setSacando(l.id)}
                      aria-label={`Sacar ${l.nombre}`}
                    >
                      <span className="orden-linea-sacar" aria-hidden="true">
                        <IconoBasurero />
                      </span>
                    </Boton>
                  </li>
                ))}
              </ul>
            )}

            {carrito.descuentos.length === 0 ? null : (
              <ul className="orden-descuentos">
                {carrito.descuentos.map((d) => (
                  <li key={d.id} data-automatico={esAutomatico(d) ? 'si' : 'no'}>
                    <span>
                      {/* LA PROMO SE NOMBRA, el descuento a mano se motiva.
                          "¿Por qué esta orden tiene ¢500 menos?" se contesta
                          con "2x1 en batidos", no con la palabra "promo"
                          (README 5.16). */}
                      {nombreDeLaPromo(d, promociones) ?? comoSeLlamaElMotivo(d.reason)}
                      {d.kind === 'percent' ? ` ${String(d.value)}%` : ''}
                      {d.lineaId === undefined
                        ? ''
                        : ` · ${nombreDeLaLinea(carrito, d.lineaId)}`}
                    </span>
                    <Cifra>−{formatearColones(d.amount)}</Cifra>
                    {/*
                      UNA PROMO NO SE SACA A MANO. El motor la vuelve a poner en
                      el toque siguiente, así que la × sería un botón que
                      deshace algo por un segundo — la peor clase de control.
                      Lo que se apaga es la promo, y eso se hace en su pantalla.
                    */}
                    {esAutomatico(d) ? (
                      <span className="orden-descuento-auto" aria-label="Promoción automática">
                        auto
                      </span>
                    ) : (
                      <Boton
                        variante="fantasma"
                        onClick={() => setCarrito((c) => quitarDescuento(c, d.id))}
                        aria-label="Quitar el descuento"
                      >
                        ×
                      </Boton>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {!seEscribeElNombre(carrito, nombreCerrado) ? null : (
              /* EL NOMBRE, ENTRE LO QUE PIDIERON Y EL TOTAL. Se pregunta
                 mientras se arma la orden, que es cuando la persona está
                 enfrente; en la pantalla de cobro ya se fue a buscar la plata.
                 Vacío es válido: con el número de orden alcanza.

                 Quién decide si esto se dibuja es `seEscribeElNombre`, que está
                 en `carrito.ts` con sus pruebas. Vivía escrita acá adentro y
                 acá adentro se torció sin que nadie lo viera. */
              <div className="orden-cliente">
                <Campo
                  etiqueta="¿A nombre de quién? (opcional)"
                  value={carrito.cliente ?? ''}
                  maxLength={40}
                  /* Abierto con el lápiz entra con el foco puesto; abierto solo
                     —porque todavía no hay nombre— no, que sería un teclado
                     apareciendo mientras alguien toca productos. */
                  autoFocus={focoEnElNombre}
                  placeholder="Para llamar la orden"
                  onChange={(evento) => {
                    /* ESCRIBIR NO TOCA NINGUNA BANDERA, y esa es toda la
                       gracia: una tecla no puede cerrar el campo porque no
                       tiene con qué. */
                    setCarrito((c) => ponerCliente(c, evento.target.value));
                  }}
                  /* Enter y salir del campo hacen LO MISMO: cerrar. El nombre
                     ya se guardó tecla por tecla, así que no hay nada que
                     confirmar — lo que cambia es que deja de ocupar sitio.
                     Escape también, y ahí sí sin cerrar nada más: es la salida
                     de quien abrió el lápiz por error. */
                  onBlur={() => cerrarElNombre()}
                  onKeyDown={(evento) => {
                    if (evento.key === 'Enter' || evento.key === 'Escape') {
                      cerrarElNombre();
                      evento.currentTarget.blur();
                    }
                  }}
                />
              </div>
            )}

            {/* LOS DOS ATAJOS DE LA ORDEN, en una fila y pegados al total.

                Son lo único del carrito que no es un producto ni el cobro: se
                usan en una de cada muchas órdenes y por eso no merecen un
                botón de ancho completo cada uno, pero tienen que estar donde
                se piensa en ellos —mirando el total— y no escondidos en un
                menú. Juntos y con la misma forma se leen como lo que son: dos
                cosas opcionales del mismo rango. */}
            <div className="carrito-atajos">
              <NotaDeLaOrden
                carrito={carrito}
                alEscribir={(nota) => setCarrito((c) => ponerNotaDeLaOrden(c, nota))}
              />
              <Descuento
                carrito={carrito}
                alAplicar={(que: DescuentoAAplicar) => {
                  const r = aplicarDescuento(carrito, que);
                  if (!r.ok) return r.motivo;
                  setCarrito(r.carrito);
                  return null;
                }}
              />
            </div>

            <dl className="orden-cuenta">
              <div>
                <dt>Subtotal</dt>
                <dd>
                  <Cifra tamano="tenue">{formatearColones(cuenta.subtotal)}</Cifra>
                </dd>
              </div>
              {cuenta.discountTotal === 0 ? null : (
                <div>
                  <dt>Descuentos</dt>
                  <dd>
                    <Cifra tamano="tenue">−{formatearColones(cuenta.discountTotal)}</Cifra>
                  </dd>
                </div>
              )}
              <div className="orden-total">
                <dt>Total</dt>
                <dd>
                  <Cifra tamano="total">{formatearColones(cuenta.total)}</Cifra>
                </dd>
              </div>
            </dl>

            {/*
             * COBRAR, ACA MISMO.
             *
             * Antes esto eran tres atajos que llevaban a otra pantalla. El
             * cobro entero cabe debajo del total —los métodos, la casilla del
             * efectivo con su vuelto, y el reparto cuando hace falta— y ahorra
             * la ida y la vuelta en el gesto que más se repite en el día.
             *
             * El panel no sabe de la réplica ni del id de la orden: arma los
             * pagos y los entrega. Lo que se hace con ellos es de acá.
             */}
            {/*
             * EL PIE DE LA ORDEN CAMBIA ENTERO CUANDO SE LE SUMA A UNA CUENTA.
             *
             * No es que se apaguen los métodos de pago: es que acá no se cobra
             * nada. Lo que se arma va a ser una orden nueva que apunta a esa
             * cuenta, y su plata entra cuando se cobre la mesa entera. Dejar
             * "Cobrar" visible y apagado invitaría a tocarlo; dejarlo vivo
             * partiría en dos la plata de una mesa que se levanta junta.
             */}
            {cuentaDestino === undefined || alSumarALaCuenta === undefined ? (
              <PagoDeLaOrden
                total={cuenta.total}
                habilitado={sePuedeCobrar(carrito)}
                /* Solo para poder preguntar "¿Abrir la cuenta de Marcela?" en vez
                   de "¿Abrir la cuenta?", que obliga a acordarse de cuál. */
                {...(clienteDeLaOrden(carrito) === undefined
                  ? {}
                  : { nombreDeLaCuenta: clienteDeLaOrden(carrito) ?? '' })}
                alCobrar={async (pagos, vueltoTotal) => {
                  /* El id se fija en el primer intento y sobrevive a un fallo:
                     reintentar el MISMO cobro no puede producir dos ventas. */
                  const id = idDelCobro ?? uuidV7();
                  if (idDelCobro === null) setIdDelCobro(id);

                  // El nombre se lee ANTES de vaciar: la pantalla de cobrada es
                  // lo único que queda, y es con lo que se llama la orden.
                  const cliente = clienteDeLaOrden(carrito);
                  const r = await alCobrar(carrito, id, pagos);
                  if (r.ok) {
                    setCobrada({ numero: r.numero, cliente, vuelto: vueltoTotal, hecho: 'Cobrado' });
                    setCarrito(carritoVacio());
                    setIdDelCobro(null);
                    reiniciarElNombre();
                  }
                  return r;
                }}
                /*
                 * SIN NOMBRE NO HAY CUENTA, y es la única regla que esta función
                 * agrega al mostrador.
                 *
                 * Una cuenta abierta es plata que hay que ir a cobrar dentro de
                 * un rato, y para eso hay que poder decirle a alguien de quién
                 * es. "K1-042" no sirve: el papel se queda en la mesa. Cobrar sí
                 * se puede sin nombre —el cliente está enfrente— y por eso la
                 * regla es de la cuenta y no de la orden.
                 *
                 * SIN NOMBRE NO SE PASA LA FUNCION, así que el botón no existe.
                 * Antes se pasaba siempre y el panel lo dibujaba apagado con la
                 * regla escrita debajo: un control muerto y dos renglones de
                 * instrucciones fijos en el pie de la pantalla que más se usa. La
                 * regla ahora la dice la forma —se escribe el nombre y el botón
                 * aparece— y el panel de cobro no tiene que conocerla.
                 */
                {...(alAbrirCuenta === undefined || clienteDeLaOrden(carrito) === undefined
                  ? {}
                  : {
                      alAbrirCuenta: async () => {
                        const id = idDelCobro ?? uuidV7();
                        if (idDelCobro === null) setIdDelCobro(id);

                        const cliente = clienteDeLaOrden(carrito);
                        const r = await alAbrirCuenta(carrito, id);
                        if (r.ok) {
                          /* La misma pantalla de siempre, con vuelto cero: no
                             entró plata. Lo que importa acá es el número, que es
                             con lo que se va a buscar la cuenta después. */
                          setCobrada({
                            numero: r.numero,
                            cliente,
                            vuelto: 0,
                            /* NO dice "Cobrado": no entro un colon. Lo que
                               paso es que la orden salio a la cocina y la
                               plata queda para cuando el cliente se vaya. */
                            hecho: 'Cuenta abierta'
                          });
                          setCarrito(carritoVacio());
                          setIdDelCobro(null);
                          reiniciarElNombre();
                        }
                        return r;
                      }
                    })}
              />
            ) : (
              <>
                {errorDeLaRonda === '' ? null : (
                  <Estado forma="barra" tono="error">
                    <span>{errorDeLaRonda}</span>
                  </Estado>
                )}
                <Boton
                  variante="acento"
                  peso="principal"
                  ancho="completo"
                  disabled={!sePuedeCobrar(carrito) || sumandoAhora}
                  onClick={() => setSumando(true)}
                >
                  {sumandoAhora ? 'Agregando…' : 'Agregar a la cuenta'}
                </Boton>
              </>
            )}

            {/* LAS DOS PREGUNTAS QUE SACAN ALGO DE LA ORDEN.

                Van al final del panel y no pegadas al botón que las abre: son
                hermanas del `<Panel>`, se dibujan encima de la columna entera
                y da igual desde qué fila se pidieron. Escritas junto a la ×
                habría una por línea en el árbol. */}
            {laLineaQueSeSaca === undefined ? null : (
              <Confirmacion
                /* LA PREGUNTA NOMBRA EL PRODUCTO. "¿Estás seguro?" obliga a
                   mirar atrás para saber qué se está contestando, y atrás está
                   el velo. */
                titulo={`¿Sacar ${laLineaQueSeSaca.nombre} de la orden?`}
                resumen={[
                  {
                    que: `${String(laLineaQueSeSaca.cantidad)} × ${formatearColones(
                      precioDeUnaUnidad(laLineaQueSeSaca)
                    )}`,
                    cuanto: `−${formatearColones(totalDeLaLinea(laLineaQueSeSaca))}`
                  },
                  {
                    que: 'La orden queda en',
                    cuanto: formatearColones(comoQuedaria(quitar(carrito, laLineaQueSeSaca.id))),
                    destacado: true
                  }
                ]}
                queHace="Sacar de la orden"
                alCerrar={() => setSacando(null)}
                alConfirmar={() => {
                  setCarrito((c) => quitar(c, laLineaQueSeSaca.id));
                  setSacando(null);
                }}
              />
            )}

            {!vaciando ? null : (
              <Confirmacion
                titulo="¿Vaciar la orden entera?"
                ayuda="Se sacan todos los productos y el nombre. No se puede deshacer."
                /* CUANTO SE PIERDE, EN NUMEROS. "Se van todas las líneas" es lo
                   mismo que dice el botón; el conteo, el total y el nombre son
                   lo que deja ver si esta es la orden que se quería tirar. */
                resumen={[
                  {
                    que:
                      carrito.lineas.length === 1
                        ? '1 producto'
                        : `${String(carrito.lineas.length)} productos`,
                    cuanto: formatearColones(cuenta.total)
                  },
                  ...(clienteDeLaOrden(carrito) === undefined
                    ? []
                    : [{ que: 'A nombre de', cuanto: clienteDeLaOrden(carrito) ?? '' }])
                ]}
                queHace="Vaciar la orden"
                alCerrar={() => setVaciando(false)}
                alConfirmar={() => {
                  setCarrito((c) => vaciarLaOrden(c));
                  reiniciarElNombre();
                  setVaciando(false);
                }}
              />
            )}

            {/* Y LA TERCERA, que no saca nada: suma esta ronda a una cuenta.

                Pregunta por lo mismo que las otras dos —lo que va a pasar no
                se puede deshacer con un toque—: la ronda sale para la cocina y
                se anula, no se borra. Y el número que importa está escrito: en
                cuánto queda la mesa después de esto. */}
            {!sumando || cuentaDestino === undefined || alSumarALaCuenta === undefined ? null : (
              <Confirmacion
                titulo={`¿Agregar a la cuenta de ${comoSeLlamaLaCuenta(cuentaDestino)}?`}
                ayuda="Sale para la cocina con su propio número. La plata entra cuando se cobre la cuenta entera."
                resumen={[
                  { que: 'Esta ronda', cuanto: formatearColones(cuenta.total) },
                  {
                    que: 'La cuenta pasa a',
                    cuanto: formatearColones(cuentaDestino.falta + cuenta.total),
                    destacado: true
                  }
                ]}
                queHace="Agregar a la cuenta"
                /* `acento` porque no saca nada: es la salida que se está
                   pidiendo, igual que abrir una cuenta. */
                tono="acento"
                alCerrar={() => setSumando(false)}
                alConfirmar={() => {
                  setSumando(false);
                  /* El mismo id en cada reintento, igual que al cobrar: dos
                     toques no pueden dejar dos rondas de lo mismo en la
                     cocina (README 5.17). */
                  const id = idDelCobro ?? uuidV7();
                  if (idDelCobro === null) setIdDelCobro(id);

                  const cliente = clienteDeLaOrden(carrito);
                  setSumandoAhora(true);
                  setErrorDeLaRonda('');
                  void alSumarALaCuenta(carrito, id).then((r) => {
                    setSumandoAhora(false);
                    if (!r.ok) {
                      setErrorDeLaRonda(r.motivo);
                      return;
                    }
                    setCobrada({
                      numero: r.numero,
                      /* El nombre de la mesa si la ronda no traia uno propio:
                         es el mismo que se le escribio a la orden. */
                      cliente: cliente ?? cuentaDestino.cliente ?? undefined,
                      vuelto: 0,
                      hecho: 'Anotado en la cuenta'
                    });
                    setCarrito(carritoVacio());
                    setIdDelCobro(null);
                    reiniciarElNombre();
                    /* Se sale del modo: la ronda ya está. Quedarse adentro
                       haría que la siguiente orden se le sumara a la misma
                       mesa sin que nadie lo pidiera. */
                    alSoltarLaCuenta?.();
                  });
                }}
              />
            )}
          </div>
        </Panel>
      </section>
    </div>
  );
}

/** Como se dice cada motivo en la orden. Los mismos cuatro del enum. */
const MOTIVOS: Record<string, string> = {
  promo: 'Promoción',
  cortesia: 'Cortesía',
  '2x1': '2x1',
  ajuste: 'Ajuste'
};

const comoSeLlamaElMotivo = (reason: string): string => MOTIVOS[reason] ?? reason;

const nombreDeLaLinea = (carrito: Carrito, lineaId: string): string =>
  carrito.lineas.find((l) => l.id === lineaId)?.nombre ?? 'una línea';


/**
 * LA FOTO DE UNA LINEA DEL CARRITO.
 *
 * Chiquita y al lado del nombre: sirve para confirmar de un vistazo que lo que
 * entró es lo que pidieron, que es el error que más caro sale — se descubre
 * cuando el plato ya está en la mesa equivocada.
 *
 * Un producto sin foto muestra su hueco en vez de correr la columna: si la
 * imagen apareciera y desapareciera, cada línea quedaría a un ancho distinto y
 * la lista dejaría de leerse de arriba abajo.
 */
function FotoDeLinea({ foto }: { foto: string | null }) {
  const [sinBajar, setSinBajar] = useState(false);
  const direccion = foto === null || sinBajar ? null : urlDeFoto(foto);

  return direccion === null ? (
    <span className="orden-linea-foto orden-linea-foto-hueca" aria-hidden="true" />
  ) : (
    <img
      className="orden-linea-foto"
      src={direccion}
      alt=""
      onError={() => setSinBajar(true)}
    />
  );
}

/**
 * UN PRODUCTO, como boton.
 *
 * La foto va de fondo y el nombre encima: en el mostrador se reconoce por la
 * imagen, y el nombre esta para desempatar. Un producto sin foto muestra su
 * hueco y se lee igual — el precio es lo que no puede faltar.
 *
 * Los que tienen variantes lo DICEN: sin la marca, el toque abre una pantalla
 * que no se esperaba, y esa sorpresa cuesta mas que el paso.
 */
function BotonDeProducto({
  producto,
  tieneVariantes,
  alTocar
}: {
  producto: Producto;
  tieneVariantes: boolean;
  alTocar: () => void;
}) {
  const [sinBajar, setSinBajar] = useState(false);
  const direccion = producto.foto === null || sinBajar ? null : urlDeFoto(producto.foto);

  return (
    <button className="producto" type="button" onClick={alTocar}>
      {direccion === null ? (
        <span className="producto-foto producto-foto-hueca" aria-hidden="true" />
      ) : (
        <img className="producto-foto" src={direccion} alt="" onError={() => setSinBajar(true)} />
      )}
      <span className="producto-nombre">{producto.nombre}</span>
      <span className="producto-pie">
        <Cifra>{formatearColones(producto.precio)}</Cifra>
        {tieneVariantes ? (
          <Estado forma="punto" tono="neutro" hueco>
            <span className="producto-elige">elegir</span>
          </Estado>
        ) : null}
      </span>
    </button>
  );
}
