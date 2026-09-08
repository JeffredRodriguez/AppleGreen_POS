import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// El orden importa: primitivos -> semanticos -> ejes -> componentes -> cromo.
import '../../../packages/ui-glass/src/tokens/fuentes.css';
import '../../../packages/ui-glass/src/tokens/primitivos.css';
import '../../../packages/ui-glass/src/tokens/semanticos.css';
import '../../../packages/ui-glass/src/tokens/ejes.css';
import '../../../packages/ui-glass/src/componentes.css';
import '../src/app/app.css';
import '../src/app/fondo.css';
import '../src/app/shells/shells.css';
import '../src/app/login.css';
import '../src/app/arranque.css';
import '../src/app/identidad.css';
import '../src/app/ajustes.css';
import './banco.css';

// Sin extension: el banco lo resuelve Vite, no tsc. En el codigo de los
// paquetes se sigue usando './algo.js', que es lo que compila tsc.
import { Banco } from './Banco';

const raiz = document.getElementById('raiz');
if (raiz === null) throw new Error('falta #raiz');
createRoot(raiz).render(
  <StrictMode>
    <Banco />
  </StrictMode>
);
