// Dominio puro: sin React, sin Electron, sin Supabase, sin red.
// Todo lo que vive aca se prueba con una funcion y un expect (README 4).
// Lo cuida la regla 'core-es-puro' de .dependency-cruiser.cjs.
//
// Este es el paquete que congela los contratos para que B y C avancen sin
// esperar a A (README 9). Lo que se exporta aca no se cambia sin avisar.

export {
  lineTotal,
  maxDiscountFor,
  orderTotals,
  paymentsBalance,
  percentDiscountAmount,
  subtotalOf,
  sumOfAmounts,
  unitPriceWithVariants
} from './money.js';
export type { Colones, LineaCobrable, TotalesDeOrden } from './money.js';

export { BUSINESS_DAY_CUTOFF_HOUR, BUSINESS_TZ, businessDayOf } from './time.js';

export { AREAS, CAPABILITIES, ROLES, areasFor, can, canSee } from './roles.js';
export type { Area, Capability, Role } from './roles.js';
