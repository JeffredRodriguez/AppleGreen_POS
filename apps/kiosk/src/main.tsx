import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// El orden importa: primitivos -> semanticos -> ejes -> componentes -> cromo.
// Es el mismo orden que documenta ui-glass/src/index.ts, y el motivo por el que
// los defaults llevan :where() — para no depender de el.
import '../../../packages/ui-glass/src/tokens/fuentes.css';
import '../../../packages/ui-glass/src/tokens/primitivos.css';
import '../../../packages/ui-glass/src/tokens/semanticos.css';
import '../../../packages/ui-glass/src/tokens/ejes.css';
import '../../../packages/ui-glass/src/componentes.css';
import './app/app.css';
import './app/fondo.css';
import './app/shells/shells.css';
import './app/login.css';
import './app/arranque.css';
import './app/identidad.css';
import './app/ajustes.css';

// Las hojas de las REBANADAS no se enlazan aca: cada una la importa su propio
// componente. No es preferencia — depcruise lo rechaza, y tiene razon: main.tsx
// alcanzando `features/products/productos.css` entra a una rebanada por un
// camino que no es su index.ts (README 3, regla 3).

import { App } from './app/App.js';

const raiz = document.getElementById('raiz');
if (raiz === null) throw new Error('falta #raiz');
createRoot(raiz).render(
  <StrictMode>
    <App />
  </StrictMode>
);
