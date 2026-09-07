import { contextBridge, ipcRenderer } from 'electron';

/**
 * El puente, del lado del main.
 *
 * Superficie minima a proposito: cada cosa que se expone aca es una cosa mas
 * que el JavaScript del renderer puede llamar, y el renderer es lo unico que
 * carga codigo de la red (las fuentes, hoy). Se agrega cuando hace falta, no
 * por si acaso.
 *
 * Corre con `sandbox: true`, asi que aca NO hay Node: ni `fs`, ni `path`, ni
 * `process`. Solo `ipcRenderer` y `contextBridge`, que es todo lo que un puente
 * necesita. El demo usa `sandbox: false` porque su preload lee del disco; este
 * no tiene por que heredar esa concesion.
 */
contextBridge.exposeInMainWorld('agk', {
  /** La version que se publica en GitHub Releases. Nunca se escribe en la UI. */
  version: (): Promise<unknown> => ipcRenderer.invoke('app:version'),

  /**
   * Seis digitos entran, un nombre y un rol salen. El PIN no se guarda de este
   * lado, y el token de sesion NUNCA cruza: se queda en el main, cifrado.
   */
  entrar: (pin: string): Promise<unknown> => ipcRenderer.invoke('auth:entrar', pin),
  salir: (): Promise<unknown> => ipcRenderer.invoke('auth:salir'),

  /** Si la hora de esta PC esta corrida contra la del servidor (README 5.5). */
  reloj: (): Promise<unknown> => ipcRenderer.invoke('reloj:estado'),

  /** Comparar la replica contra el servidor para el dia de hoy (README 5.19). */
  reconciliar: (): Promise<unknown> => ipcRenderer.invoke('sync:reconciliar'),

  /* ------------------------------------------------------------------------
     EL BUZON (README 5.11): lo que el servidor rechazo y sigue sin resolver.

     Mirar y reintentar no reciben nada: que hay adentro y que se puede
     reenviar lo decide el main. Descartar recibe un id Y UN MOTIVO, los dos
     obligatorios — es la unica operacion que da una venta por perdida, y el
     motivo escrito es lo unico que la separa de un borrado.
     ------------------------------------------------------------------------ */
  verElBuzon: (): Promise<unknown> => ipcRenderer.invoke('buzon:ver'),
  reintentarElBuzon: (): Promise<unknown> => ipcRenderer.invoke('buzon:reintentar'),
  descartarDelBuzon: (id: string, porque: string): Promise<unknown> =>
    ipcRenderer.invoke('buzon:descartar', id, porque),

  /* ------------------------------------------------------------------------
     LOS DATOS. Un NOMBRE de consulta entra, filas salen (datos/consultas.ts).

     Lo que NO existe aca, y es el punto entero: una funcion que reciba SQL. En
     la replica tambien viven los `pin_hash` de los empleados, y este es el
     unico proceso que carga codigo de la red.
     ------------------------------------------------------------------------ */

  /**
   * Mirar una consulta. La primera tanda vuelve en la respuesta.
   *
   * `parametros` son los valores de los `?` del SQL — nunca el SQL. El main los
   * valida de a uno contra el schema que la consulta declara.
   */
  suscribir: (nombre: string, parametros?: readonly unknown[]): Promise<unknown> =>
    ipcRenderer.invoke('datos:suscribir', nombre, parametros ?? []),
  desuscribir: (nombre: string, parametros?: readonly unknown[]): Promise<unknown> =>
    ipcRenderer.invoke('datos:desuscribir', nombre, parametros ?? []),

  /**
   * Enterarse de los cambios. Devuelve como dejar de escuchar — sin eso, cada
   * pantalla que se monta deja un oyente y el mismo cambio se procesa n veces.
   */
  alCambiar: (escuchar: (aviso: unknown) => void): (() => void) => {
    const oyente = (_evento: unknown, aviso: unknown): void => escuchar(aviso);
    ipcRenderer.on('datos:cambio', oyente);
    return () => ipcRenderer.off('datos:cambio', oyente);
  },

  /** Una operacion del catalogo, con nombre. El main la valida de nuevo. */
  escribir: (operacion: unknown): Promise<unknown> =>
    ipcRenderer.invoke('datos:escribir', operacion),

  /** Los bytes de un webp ya recortado. Devuelve la llave en el bucket. */
  subirFoto: (bytes: Uint8Array): Promise<unknown> =>
    ipcRenderer.invoke('fotos:subir', bytes),

  /* ------------------------------------------------------------------------
     LA IMPRESION. Cuatro verbos: mirar, elegir, reimprimir y abrir la carpeta.

     Imprimir una orden NUEVA no esta aca a proposito: eso lo dispara el main
     cuando la venta queda escrita. Si la pantalla pudiera pedirlo, un ticket
     podria salir sin que exista la orden.
     ------------------------------------------------------------------------ */
  estadoDeImpresion: (): Promise<unknown> => ipcRenderer.invoke('impresion:estado'),
  elegirImpresora: (tipo: string): Promise<unknown> =>
    ipcRenderer.invoke('impresion:elegir', tipo),
  reimprimir: (ordenId: string): Promise<unknown> =>
    ipcRenderer.invoke('impresion:reimprimir', ordenId),
  abrirLosTickets: (): Promise<unknown> => ipcRenderer.invoke('impresion:abrirCarpeta'),

  /* ------------------------------------------------------------------------
     LAS ACTUALIZACIONES (README 5.9). Tres verbos y un estado.

     Los tres verbos son PEDIDOS, no ordenes: el main decide si corresponde
     —no busca si ya hay una bajada, no baja dos veces— y lo unico que la
     pantalla puede afirmar es lo que diga el estado. Es la misma forma que la
     impresion: aca no hay ninguna funcion que reciba una URL ni una version.
     ------------------------------------------------------------------------ */
  actualizaciones: (): Promise<unknown> => ipcRenderer.invoke('updates:estado'),
  buscarActualizacion: (): Promise<unknown> => ipcRenderer.invoke('updates:buscar'),
  descargarActualizacion: (): Promise<unknown> => ipcRenderer.invoke('updates:descargar'),
  instalarActualizacion: (): Promise<unknown> => ipcRenderer.invoke('updates:instalar'),

  /**
   * El avance de la descarga llega solo, varias veces por segundo. Devuelve
   * como dejar de escuchar: sin eso, cada vez que alguien abre Ajustes queda
   * un oyente mas y el mismo avance se procesa n veces.
   */
  alCambiarLaActualizacion: (escuchar: (estado: unknown) => void): (() => void) => {
    const oyente = (_evento: unknown, estado: unknown): void => escuchar(estado);
    ipcRenderer.on('updates:estado', oyente);
    return () => ipcRenderer.off('updates:estado', oyente);
  }
});
