/**
 * LA FOTO DE LOS EMPLEADOS, PARA PODER ENTRAR SIN RED.
 *
 * Adaptador de `FuenteDeEmpleados` para F1. En F2 lo reemplaza la replica
 * local, que ya declara `employees.pin_hash` en el AppSchema; entonces este
 * archivo se borra y `offlineAuth.ts` no se toca. Para eso era la interface.
 *
 * Se guarda cifrado con `safeStorage`, por lo mismo que la sesion: son hashes
 * de PIN, y aunque un hash no es un PIN, un archivo en claro con TODOS los
 * hashes del negocio es un regalo innecesario. Si el sistema no puede cifrar,
 * no se guarda — y entonces no hay login sin red, que es una degradacion
 * honesta y no un silencio.
 *
 * La foto se toma al entrar CON red, leyendo `employees` con la sesion recien
 * emitida. Puede hacerlo porque la politica `empleados_lee` deja a cualquier
 * empleado leer la tabla, que es lo mismo que necesita el tablero para mostrar
 * quien tomo cada orden.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, safeStorage } from 'electron';
import type { EmpleadoLocal, FuenteDeEmpleados } from './offlineAuth.js';

const ARCHIVO = 'empleados.bin';

const ruta = (): string => join(app.getPath('userData'), ARCHIVO);

export function guardarFoto(empleados: readonly EmpleadoLocal[]): boolean {
  if (!safeStorage.isEncryptionAvailable()) {
    console.error('[auth] safeStorage no disponible: no habra login sin red');
    return false;
  }
  writeFileSync(ruta(), safeStorage.encryptString(JSON.stringify(empleados)));
  return true;
}

/**
 * La foto vive en disco y no en memoria: el corte de red puede pasar despues de
 * un reinicio, no solo durante la misma sesion.
 */
export const cacheDeEmpleados: FuenteDeEmpleados = {
  async activos(): Promise<readonly EmpleadoLocal[]> {
    if (!safeStorage.isEncryptionAvailable() || !existsSync(ruta())) return [];
    try {
      const leido: unknown = JSON.parse(safeStorage.decryptString(readFileSync(ruta())));
      if (!Array.isArray(leido)) return [];
      return leido.filter(
        (e): e is EmpleadoLocal =>
          typeof e === 'object' &&
          e !== null &&
          typeof (e as EmpleadoLocal).pinHash === 'string' &&
          typeof (e as EmpleadoLocal).id === 'string'
      );
    } catch (causa) {
      console.error('[auth] no se pudo leer la foto de empleados', causa);
      return [];
    }
  }
};
