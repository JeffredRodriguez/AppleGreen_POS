import { useCallback, useEffect, useState } from 'react';
import { Boton } from '@agk/ui-glass';
import { businessDayOf, recordatorioSchema } from '@agk/core';
import type { CuentaAbierta } from '@agk/core';
import { escribir, useConsulta } from '../shared/datos/index.js';
import { Ajustes } from './Ajustes.js';
import { AvisosDeRecordatorio } from './AvisosDeRecordatorio.js';
import { Caja } from './Caja.js';
import { Conexion } from './Conexion.js';
import { CortinaDeArranque } from './CortinaDeArranque.js';
import { Fondo } from './Fondo.js';
import { Identidad } from './Identidad.js';
import { Login } from './Login.js';
import { Reloj } from './Reloj.js';
import marca from './marca.png';
import { VistaPendiente } from './VistaPendiente.js';
import { LaCaja } from '../features/cash/index.js';
import { ElTablero } from '../features/dashboard/index.js';
import { Ordenes } from '../features/orders/index.js';
import { LosReportes } from '../features/reports/index.js';
import { Productos } from '../features/products/index.js';
import { LosRecordatorios, laInsignia } from '../features/reminders/index.js';
import { TomarOrden } from '../features/take-order/index.js';
import { ITEMS_NAVEGACION } from './itemsNavegacion.js';
import { ShellSidebar } from './shells/index.js';
import { estadoDelReloj, versionDeLaApp } from './puente.js';
import type { EstadoDelReloj } from './puente.js';
import { ErrorDeLogin, entrarConPin, salirDeLaSesion } from './sesion.js';
import type { Sesion } from './sesion.js';
import type { ViewId } from './navigation.js';

/**
 * La aplicacion: el fondo, la puerta y lo que hay detras.
 *
 * Es corta porque tiene que serlo. Todo lo que decide algo vive en otro lado —
 * el tema en la cascada, la estructura en el shell, la identidad en sesion.ts—
 * y aca solo se juntan.
 */

/**
 * Cual de los dos shells. El selector va en Ajustes (F5); hasta entonces es el
 * del mostrador, que es el que gana para alguien tomando ordenes ocho horas
 * (DESIGN_RULES -> Shells).
 */
const SHELL = ShellSidebar;

/** Con que vista abre. Tomar orden es lo que se hace todo el dia. */
const VISTA_INICIAL: ViewId = 'take-order';

export function App() {
  const [sesion, setSesion] = useState<Sesion | null>(null);
  const [vista, setVista] = useState<ViewId>(VISTA_INICIAL);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aceptado, setAceptado] = useState(false);
  const [hayRed, setHayRed] = useState(() => navigator.onLine);
  const [version, setVersion] = useState<string | undefined>(undefined);
  /**
   * LA CORTINA DE ARRANQUE, y lo único que esta pantalla le aporta.
   *
   * `arrancando` es si sigue puesta. `maquinaLista` es uno de sus tres pasos:
   * que el proceso principal haya contestado. Se sabe acá porque acá se le
   * pregunta la versión, y preguntárselo otra vez desde la cortina serían dos
   * IPC por arranque para enterarse de lo mismo.
   *
   * Es una bandera aparte y no `version !== undefined`: en el navegador
   * (`pnpm app`) no hay proceso principal y la versión es `undefined` para
   * siempre, así que ese paso nunca se daría por hecho y la cortina se quedaría
   * puesta hasta el techo.
   */
  const [arrancando, setArrancando] = useState(true);
  const [maquinaLista, setMaquinaLista] = useState(false);
  const [reloj, setReloj] = useState<EstadoDelReloj | undefined>(undefined);
  /**
   * LA CUENTA A LA QUE SE LE ESTA SUMANDO UNA RONDA, o `null`.
   *
   * ──────────────────────────────────────────────────────────────────────────
   * VIVE ACA ARRIBA PORQUE CRUZA DOS VISTAS.
   *
   * Se elige en Órdenes —"agregale algo a lo de don Beto"— y se arma en el
   * mostrador, que es la unica pantalla que sabe tomar una orden. Ninguna de
   * las dos puede ser dueña del dato: Órdenes se desmonta al navegar, y el
   * mostrador no tiene por que conocer la lista de cuentas.
   *
   * Es lo mismo que ya pasa con `dia` y con el reloj: lo que dos vistas
   * comparten lo tiene el shell.
   * ──────────────────────────────────────────────────────────────────────────
   */
  const [cuentaDestino, setCuentaDestino] = useState<CuentaAbierta | null>(null);

  /*
   * LOS RECORDATORIOS SE CONSULTAN ACA ARRIBA, y no adentro de su vista.
   *
   * Los necesitan tres cosas que viven en el cromo: los avisos que flotan sobre
   * las ocho pantallas, la insignia de la barra y el latido del item. Una vista
   * que no esta montada no puede alimentar nada de eso — y esa es justo la
   * gracia de un recordatorio: avisa mientras alguien esta haciendo otra cosa.
   *
   * Es UNA suscripcion: la vista recibe las filas por props en vez de abrir la
   * suya.
   *
   * ──────────────────────────────────────────────────────────────────────────
   * PERO NO SE PREGUNTA ANTES DE ENTRAR.
   *
   * Esto vive en el cromo, y el cromo existe desde la pantalla del PIN — donde
   * la replica ni siquiera se encendio: se enciende AL ENTRAR (sync/replica.ts).
   * Sin la pausa, la consulta salia en el arranque, el main contestaba
   * 'sin-replica', y ahi se quedaba: despues del login el efecto no tiene por
   * que volver a correr, asi que la seccion decia "la base local todavia no
   * abrio" hasta que alguien recargara la ventana — y los avisos y la insignia,
   * que son lo que hace util un recordatorio, no salian NUNCA.
   * ──────────────────────────────────────────────────────────────────────────
   */
  const recordatorios = useConsulta('recordatorios', recordatorioSchema, undefined, {
    pausada: sesion === null
  });
  const anotados = recordatorios.estado === 'listo' ? recordatorios.filas : [];

  // La version la sabe el proceso principal, no la UI. Corriendo en el
  // navegador (`pnpm app`) no hay ninguno y el pie del login la omite.
  useEffect(() => {
    let vivo = true;
    void versionDeLaApp().then((v) => {
      if (!vivo) return;
      setVersion(v);
      // Contestó, con versión o sin ella: para la cortina lo que importa es que
      // el puente responde, no qué respondió.
      setMaquinaLista(true);
    });
    return () => {
      vivo = false;
    };
  }, []);

  /* Estable a propósito: la cortina programa su desmontaje con esto, y una
     función nueva en cada pintada le reiniciaría el temporizador. */
  const terminarArranque = useCallback(() => setArrancando(false), []);

  /**
   * LA HORA CORREGIDA, como función y estable.
   *
   * Se pasa a las vistas que evalúan algo contra "ahora" —la vigencia de una
   * promoción, cuánto falta para un recordatorio— y una función nueva en cada
   * pintada reiniciaría el temporizador de los avisos en cada tecla que alguien
   * toque en el mostrador.
   */
  const ahora = useCallback(
    () => new Date(Date.now() - (reloj?.offsetMs ?? 0)),
    [reloj]
  );

  /** Sube el contador de avisos ya mostrados. Ver `AvisosDeRecordatorio`. */
  const marcarAvisado = useCallback((id: string, avisado: number) => {
    void escribir({ nombre: 'avisarRecordatorio', id, avisado });
  }, []);

  /**
   * El reloj se consulta al ENTRAR y no al arrancar: antes del login no hay
   * nada que avisar, y la medicion cuesta una peticion de red que en la
   * pantalla del PIN no sirve para nada.
   *
   * El main mide una sola vez por arranque y despues responde de memoria, asi
   * que entrar y salir varias veces no vuelve a preguntar (README 5.5).
   */
  useEffect(() => {
    if (sesion === null) return undefined;
    let vivo = true;
    void estadoDelReloj().then((r) => {
      if (vivo) setReloj(r);
    });
    return () => {
      vivo = false;
    };
  }, [sesion]);

  /**
   * `navigator.onLine` solo sabe si hay red LOCAL: con el wifi pegado al router
   * y el internet caido mas adelante dice `true` todo el tiempo. Alcanza para
   * avisar antes de teclear, no para decidir por donde entra el login — eso lo
   * decide el timeout del lado de auth, en F1.
   */
  useEffect(() => {
    const mirar = () => setHayRed(navigator.onLine);
    window.addEventListener('online', mirar);
    window.addEventListener('offline', mirar);
    return () => {
      window.removeEventListener('online', mirar);
      window.removeEventListener('offline', mirar);
    };
  }, []);

  const alEntrar = (pin: string) => {
    setOcupado(true);
    entrarConPin(pin)
      .then((quien) => {
        setError('');
        // Primero el verde y despues la app: el acierto se confirma antes de
        // que cambie la pantalla.
        setAceptado(true);
        window.setTimeout(() => setSesion(quien), 500);
      })
      .catch((causa: unknown) => {
        // Al empleado se le dice que hacer; aca queda QUE paso. Sin esto, un
        // login que falla por una razon nueva se ve igual que uno con el PIN
        // equivocado, y no hay por donde empezar a mirar.
        console.error('[auth] el login falló', causa);
        // El texto lo trae sesion.ts, que es quien conoce las clases de error
        // que emite el main. Poner "PIN incorrecto" fijo aca haria que una PC
        // sin conexion o una IP frenada dijeran que el PIN esta mal.
        setError(
          causa instanceof ErrorDeLogin ? causa.message : 'No se pudo verificar el PIN.'
        );
      })
      .finally(() => setOcupado(false));
  };

  const salir = () => {
    // Primero la pantalla y despues el borrado: que el archivo de sesion tarde
    // en irse no puede dejar a alguien mirando la caja de otro.
    setSesion(null);
    setAceptado(false);
    setError('');
    setVista(VISTA_INICIAL);
    void salirDeLaSesion();
  };

  const etiqueta = ITEMS_NAVEGACION.find((i) => i.id === vista)?.etiqueta ?? vista;

  /* La insignia es una CUENTA ATRAS: crece al acercarse la fecha y se descuenta
     en el momento programado. La calcula `laInsignia`, no esta pantalla. */
  const avisos = laInsignia(anotados, ahora());
  const items = ITEMS_NAVEGACION.map((item) =>
    item.id === 'reminders' && avisos > 0 ? { ...item, insignia: avisos } : item
  );

  /* EL DIA DE NEGOCIO, una sola vez y en el unico lugar que conoce el offset
     del reloj (README 5.5). A las 11 de la noche del martes la orden —y el
     turno— siguen siendo del martes. */
  const dia = businessDayOf(new Date(Date.now() - (reloj?.offsetMs ?? 0)));

  return (
    <>
      <Fondo />

      {sesion === null ? (
        <Login
          alEntrar={alEntrar}
          error={error}
          ocupado={ocupado}
          aceptado={aceptado}
          hayRed={hayRed}
          {...(version === undefined ? {} : { version })}
        />
      ) : (
        <SHELL
          items={items}
          activo={vista}
          alNavegar={setVista}
          marca={
            /* EL MISMO archivo que el login y que el icono del .exe. Una sola
               marca en el proyecto: el dia que cambie, cambia en un lugar.

               `alt` vacio a proposito: el texto de al lado ya dice "Apple
               Green", y un alt lo haria sonar dos veces seguidas. */
            <>
              <img className="marca-logo" src={marca} alt="" draggable={false} />
              <span>Apple Green</span>
            </>
          }
          acciones={
            /* Cuatro cosas distintas y no pegadas: la red es de la maquina,
               la caja es del turno, el nombre es de la persona, y salir es una
               accion. La caja va junto a la red porque las dos son estado que
               sigue siendo verdad en las ocho pantallas — no de la vista que
               este abierta. */
            <>
              <Conexion hay={hayRed} />
              <Caja />
              <Identidad sesion={sesion} />
              <Boton variante="fantasma" onClick={salir}>
                Salir
              </Boton>
            </>
          }
        >
          {/* Arriba de la vista, no dentro: el reloj es de la maquina y sigue
              corrido en las ocho pantallas. */}
          <Reloj estado={reloj} />
          {/* ──────────────────────────────────────────────────────────────
              TOMAR ORDEN NO SE DESMONTA. Se esconde.

              Es la unica pantalla con trabajo SIN GUARDAR: el carrito, las
              variantes elegidas, la nota de una linea y el reparto del cobro
              viven en el estado de `Mostrador` hasta que alguien cobra. En el
              chero de vistas —donde estaba— mirar el tablero de ordenes un
              segundo desmontaba el arbol y la orden a medio armar se perdia
              sin decir nada, con el cliente enfrente.

              Solo esta. Ordenes, Reportes, Tablero y Caja se vuelven a leer
              de la replica al abrirlas, asi que dejarlas montadas costaria
              suscripciones vivas a cambio de nada. Lo que se mantiene vivo es
              lo que se perderia, no todo.

              `hidden` y no un `display:none` escrito a mano: tambien la saca
              del arbol de accesibilidad, asi que un lector de pantalla no
              recorre un mostrador invisible mientras se mira otra cosa.

              LO QUE ESTO **NO** HACE: sobrevivir a cerrar la app ni a salir de
              la sesion. Al salir, el arbol entero se desmonta a proposito — un
              carrito es de quien lo estaba armando, y firma con su nombre
              (README 5.8).
              ────────────────────────────────────────────────────────────── */}
          <div className="vista-viva" hidden={vista !== 'take-order'}>
            {/* La hora CORREGIDA, como función: la vigencia de una promo se mide
                cuando el carrito cambia, no cuando se montó la pantalla — un
                mostrador abierto ocho horas evaluaría toda la tarde con la hora
                de la mañana. */}
            <TomarOrden
              ahora={ahora}
              {...(cuentaDestino === null ? {} : { cuenta: cuentaDestino })}
              alSoltarLaCuenta={() => setCuentaDestino(null)}
            />
          </div>

          {/* Ajustes nacio en F2 porque la reconciliacion necesitaba donde
              vivir; Productos es F3 y Tomar orden es F4. Las otras cuatro
              siguen siendo relleno con su fase. */}
          {vista === 'take-order' ? null : vista === 'settings' ? (
            <Ajustes rol={sesion.rol} />
          ) : vista === 'products' ? (
            <Productos ahora={ahora} />
          ) : vista === 'orders' ? (
            /* El dia de negocio sale del reloj CORREGIDO y del corte de las 5
               am (README 5.5): a las 11 de la noche del martes la orden sigue
               siendo del martes. Se calcula aca, donde ya se conoce el offset,
               y no adentro de la pantalla. */
            <Ordenes
              dia={dia}
              /* Se elige acá y se arma en el mostrador: una cuenta se le suma
                 desde donde se la ve, y la orden se toma donde se toman las
                 órdenes. Navegar es parte de la acción — quedarse en Órdenes
                 después de tocar "Agregar" dejaría a alguien buscando dónde
                 seguir. */
              alAgregarACuenta={(cuenta) => {
                setCuentaDestino(cuenta);
                setVista('take-order');
              }}
            />
          ) : vista === 'dashboard' ? (
            /* El pulso junta lo que las otras cuatro cuentan por separado, y
               los botones llevan a cada una: es la pantalla de entrada, y
               volver al mostrador no debería costar buscar en el menú. */
            <ElTablero
              dia={dia}
              ahora={Date.now() - (reloj?.offsetMs ?? 0)}
              alIrA={setVista}
            />
          ) : vista === 'reports' ? (
            /* El MISMO día de negocio que la caja y el tablero: es lo que hace
               que los tres números se puedan comparar (README 5.5). */
            <LosReportes dia={dia} />
          ) : vista === 'reminders' ? (
            /* La consulta ya está abierta arriba: el cromo la necesita igual,
               y dos suscripciones a la misma serían dos por lo mismo. */
            <LosRecordatorios recordatorios={recordatorios} ahora={ahora} />
          ) : vista === 'cash' ? (
            /* La caja necesita el MISMO dia de negocio, y por una razon mas
               dura que el tablero: con el `OR` de las huerfanas, un dia
               equivocado suma al turno las ventas de otro dia (README 5.6). */
            <LaCaja dia={dia} />
          ) : (
            <VistaPendiente id={vista} etiqueta={etiqueta} />
          )}
        </SHELL>
      )}

      {/* LOS AVISOS DE LOS RECORDATORIOS, sobre las ocho pantallas y solo con
          la sesión abierta: un aviso del negocio no se le muestra a nadie que
          todavía no dijo quién es. Van antes de la cortina para que el arranque
          los tape — no para esconderlos, sino porque durante la cortina nadie
          está mirando la pantalla. */}
      {sesion === null ? null : (
        <AvisosDeRecordatorio
          recordatorios={anotados}
          ahora={ahora}
          alAvisar={marcarAvisado}
        />
      )}

      {/* ──────────────────────────────────────────────────────────────────
          LA CORTINA, ÚLTIMA Y ENCIMA DE TODO.

          Va acá abajo y no arriba a propósito: el login se MONTA detrás de
          ella, así que cuando la cortina se va la pantalla ya está pintada en
          vez de aparecer un cuadro después. Lo que no puede pasar —que el
          teclado llegue al PIN mientras nadie ve la pantalla— lo resuelve la
          cortina tragándose las teclas, no dejando la app sin montar.
          ────────────────────────────────────────────────────────────────── */}
      {arrancando ? (
        <CortinaDeArranque
          maquinaLista={maquinaLista}
          {...(version === undefined ? {} : { version })}
          alTerminar={terminarArranque}
        />
      ) : null}
    </>
  );
}
