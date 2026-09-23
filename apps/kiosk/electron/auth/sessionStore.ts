/**
 * DONDE VIVE LA SESION.
 *
 * En el proceso principal y cifrada con `safeStorage`, no en el renderer
 * (README 5.8). En Windows eso es DPAPI: la clave la administra el sistema y
 * queda atada a la cuenta de usuario de esa PC, asi que copiar el archivo a
 * otra maquina no sirve de nada.
 *
 * POR QUE IMPORTA, y no es teoria: el motor de sync necesita un JWT valido, y
 * sin red el token no se puede refrescar. Si vence durante un corte, al volver
 * la red no sincroniza hasta que alguien vuelva a autenticarse — y si el dueno
 * no esta, las ordenes del dia se quedan en la PC. El refresh token de larga
 * vida guardado aca es la mitigacion, y es el criterio de salida n.o 3 del
 * spike.
 *
 * Si `safeStorage` no esta disponible NO SE GUARDA NADA. Escribir el refresh
 * token en claro seria peor que perder la sesion al reiniciar: lo primero se
 * arregla volviendo a teclear seis digitos, lo segundo deja un token de larga
 * vida en un archivo que cualquiera lee.
 */
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, safeStorage } from 'electron';

export interface SesionGuardada {
  empleadoId: string;
  nombre: string;
  rol: 'owner' | 'employee';
  accessToken: string;
  refreshToken: string;
  /** Segundos desde epoch, como lo devuelve Supabase. */
  expiresAt: number;
  /** Cuando se guardo, para poder decir "hace cuanto que no se ve la nube". */
  guardadaEn: string;
}

const ARCHIVO = 'sesion.bin';

const ruta = (): string => join(app.getPath('userData'), ARCHIVO);

/** Si el sistema puede cifrar. En Windows con DPAPI, siempre; en Linux, depende. */
export function sePuedeGuardar(): boolean {
  return safeStorage.isEncryptionAvailable();
}

export function guardarSesion(sesion: SesionGuardada): boolean {
  if (!sePuedeGuardar()) {
    // Se avisa y se sigue: la app funciona, solo que hay que teclear el PIN
    // cada vez que se reinicia.
    console.error('[sesion] safeStorage no disponible: la sesion no se guarda');
    return false;
  }
  const cifrado = safeStorage.encryptString(JSON.stringify(sesion));
  writeFileSync(ruta(), cifrado);
  return true;
}

export function leerSesion(): SesionGuardada | null {
  if (!sePuedeGuardar() || !existsSync(ruta())) return null;
  try {
    const texto = safeStorage.decryptString(readFileSync(ruta()));
    const leido: unknown = JSON.parse(texto);
    // Sin Zod aca a proposito: este archivo lo escribimos nosotros y solo lo
    // puede descifrar esta cuenta de esta PC. Lo que si se revisa es que tenga
    // la forma, porque una version vieja del archivo si puede aparecer.
    if (
      typeof leido !== 'object' ||
      leido === null ||
      typeof (leido as SesionGuardada).refreshToken !== 'string' ||
      typeof (leido as SesionGuardada).empleadoId !== 'string'
    ) {
      return null;
    }
    return leido as SesionGuardada;
  } catch (causa) {
    // Descifrado fallido: el usuario de Windows cambio, o el archivo se
    // corrompio. No es un error del que haya que recuperarse — se vuelve a
    // teclear el PIN.
    console.error('[sesion] no se pudo leer la sesion guardada', causa);
    return null;
  }
}

export function borrarSesion(): void {
  rmSync(ruta(), { force: true });
}

/**
 * BORRARLA SOLO SI SIGUE SIENDO LA MISMA.
 *
 * Salir de la sesion ya no es instantaneo del lado del main: primero espera a
 * que la cola termine de subir (sync/esperarLaCola.ts), y eso necesita el
 * token puesto. Pero la pantalla vuelve al PIN enseguida, asi que alguien
 * puede entrar ANTES de que ese borrado ocurra — y entonces el borrado se
 * llevaria puesta la sesion nueva, dejando la app adentro pero sin sincronizar.
 *
 * Con esto, el borrado que llega tarde no hace nada.
 */
export function borrarSesionSiSigue(guardadaEn: string): void {
  const ahora = leerSesion();
  if (ahora === null || ahora.guardadaEn !== guardadaEn) return;
  borrarSesion();
}
