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
     LOS DATOS. Un NOMBRE de consulta entra, filas salen (datos/consultas.ts).

     Lo que NO existe aca, y es el punto entero: una funcion que reciba SQL. En
     la replica tambien viven los `pin_hash` de los empleados, y este es el
     unico proceso que carga codigo de la red.
     ------------------------------------------------------------------------ */

  /** Mirar una consulta. La primera tanda vuelve en la respuesta. */
  suscribir: (nombre: string): Promise<unknown> =>
    ipcRenderer.invoke('datos:suscribir', nombre),
  desuscribir: (nombre: string): Promise<unknown> =>
    ipcRenderer.invoke('datos:desuscribir', nombre),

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
    ipcRenderer.invoke('fotos:subir', bytes)
});
