import type { Sesion } from './sesion.js';

/** El vocabulario del README (5.8), no uno nuevo. */
const NOMBRE_DEL_ROL: Record<Sesion['rol'], string> = {
  owner: 'Dueño',
  employee: 'Empleado'
};

export interface PropsIdentidad {
  sesion: Sesion;
}

/**
 * Quien tiene la sesion abierta.
 *
 * No es decoracion, y por eso no cuelga de un indicador de red. La pantalla de
 * entrada no pregunta quien sos: se teclean seis digitos y `auth-pin` devuelve
 * la persona (README 5.8). Este nombre es la UNICA confirmacion de quien va a
 * quedar escrito en `applied_by`, `cancelled_by`, `opened_by` y `closed_by` —
 * y ese rastro es todo el control que tiene el negocio.
 *
 * Sin tono ni punto de color: no hay un estado bueno y uno malo de ser una
 * persona. Si el nombre esta mal, lo que corresponde es salir, y el boton de
 * salir esta al lado.
 */
export function Identidad({ sesion }: PropsIdentidad) {
  return (
    <span className="identidad">
      <span className="identidad-nombre">{sesion.nombre}</span>
      <span className="identidad-rol">{NOMBRE_DEL_ROL[sesion.rol]}</span>
    </span>
  );
}
