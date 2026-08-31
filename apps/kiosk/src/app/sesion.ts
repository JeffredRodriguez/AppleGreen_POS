/**
 * El costuron donde entra la autenticacion de verdad.
 *
 * Hoy NO verifica nada. La pantalla de entrada es lo visual de F0; quien
 * decide si un PIN sirve es la edge function `auth-pin`, con `offlineAuth.ts`
 * detras para el caso sin red, y las dos llegan en F1 (README 5.8).
 *
 * Que esto sea un archivo aparte y no tres lineas dentro de App.tsx es
 * deliberado: cuando llegue F1, lo que cambia es este archivo y nada mas.
 */

export interface Sesion {
  nombre: string;
  rol: 'owner' | 'employee';
}

/**
 * El nombre dice lo que es. Se muestra en el shell a proposito: mientras
 * aparezca en pantalla, nadie puede creer que el login ya funciona.
 */
const SESION_SIN_VERIFICAR: Sesion = { nombre: 'Sesión sin verificar', rol: 'employee' };

/**
 * Acepta cualquier PIN, y **se niega a existir en una build de produccion**.
 *
 * Un placeholder que solo esta documentado se olvida; uno que rompe el arranque
 * si alguien empaqueta la app, no. Es la misma idea que los guardias de CI: la
 * regla que depende de que alguien se acuerde se viola en la tercera semana.
 */
export async function entrarConPin(pin: string): Promise<Sesion> {
  if (import.meta.env.PROD) {
    throw new Error(
      'El login todavia no verifica nada. auth-pin y offlineAuth llegan en F1 (README 5.8).'
    );
  }
  if (pin.length === 0) throw new Error('PIN vacio');
  return SESION_SIN_VERIFICAR;
}
