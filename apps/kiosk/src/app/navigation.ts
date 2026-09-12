// Uno de los dos unicos archivos compartidos entre los tres devs (README 9).
// Un renglon por vista. Se acuerda por PR, no se edita sin avisar.
export const VIEWS = [
  'dashboard',
  'take-order',
  'orders',
  'products',
  'cash',
  'reports',
  'reminders',
  'settings'
] as const;

export type ViewId = (typeof VIEWS)[number];
