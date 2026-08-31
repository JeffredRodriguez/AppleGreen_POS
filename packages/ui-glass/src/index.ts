// Kit visual: tokens + primitivos sin ninguna nocion de negocio.
// No sabe que es una orden (README 3).
//
// Los CSS se enlazan una vez, en este orden:
//   tokens/fuentes.css -> tokens/primitivos.css -> tokens/semanticos.css
//   -> tokens/ejes.css -> componentes.css
//
// fuentes.css va primero y trae los archivos: las fuentes son del kit, no del
// HTML de quien lo use. Sin el, los primitivos nombran dos familias que no
// existen y todo cae a Segoe UI sin un solo error.

export { Cristal } from './componentes/Cristal.js';
export type { CristalProps } from './componentes/Cristal.js';

export { Panel } from './componentes/Panel.js';
export type { PanelProps } from './componentes/Panel.js';

export { Boton } from './componentes/Boton.js';
export type { BotonProps } from './componentes/Boton.js';

export { Campo } from './componentes/Campo.js';
export type { CampoProps } from './componentes/Campo.js';

export { Estado } from './componentes/Estado.js';
export type { EstadoProps } from './componentes/Estado.js';

export { Cifra } from './componentes/Cifra.js';
export type { CifraProps } from './componentes/Cifra.js';

export {
  PRESUPUESTO_BLUR,
  creaPresupuesto,
  mensajeExceso,
  presupuestoBlur,
  reportarPresupuestoBlur
} from './componentes/presupuestoBlur.js';
export type { Presupuesto } from './componentes/presupuestoBlur.js';
