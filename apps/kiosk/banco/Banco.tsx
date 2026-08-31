import { useEffect, useState } from 'react';
import {
  Boton,
  Estado,
  PRESUPUESTO_BLUR,
  mensajeExceso,
  presupuestoBlur,
  reportarPresupuestoBlur
} from '@agk/ui-glass';
import { Fondo } from '../src/app/Fondo';
import { ITEMS_NAVEGACION } from '../src/app/itemsNavegacion';
import { ShellNotch, ShellSidebar } from '../src/app/shells';
import type { TipoShell } from '../src/app/shells';
import type { ViewId } from '../src/app/navigation';
import { Catalogo } from './Catalogo';
import { LoginEjemplo } from './LoginEjemplo';
import { VistaEjemplo } from './VistaEjemplo';

// En ambito de modulo, no en un efecto: React corre los efectos de los HIJOS
// antes que los del padre, asi que un <Cristal> ya se conto y ya reporto a la
// consola antes de que el padre alcance a instalar nada. Aca se instala al
// importar, que es antes de que exista el primer componente.
reportarPresupuestoBlur(() => undefined);

type Eje = 'paleta' | 'cristal' | 'fondo' | 'densidad';

const EJES: { eje: Eje; titulo: string; valores: string[] }[] = [
  { eje: 'paleta', titulo: 'Paleta', valores: ['verde-noche', 'carbon'] },
  { eje: 'cristal', titulo: 'Cristal', valores: ['sutil', 'presente', 'solido'] },
  { eje: 'fondo', titulo: 'Fondo', valores: ['aurora', 'plano'] },
  { eje: 'densidad', titulo: 'Densidad', valores: ['mostrador', 'kiosko'] }
];

export function Banco() {
  const [modo, setModo] = useState<'catalogo' | 'shell' | 'login'>('catalogo');
  const [shell, setShell] = useState<TipoShell>('sidebar');
  const [vista, setVista] = useState<ViewId>('take-order');
  const [exceso, setExceso] = useState<string | null>(null);
  const [ejes, setEjes] = useState<Record<Eje, string>>({
    paleta: 'verde-noche',
    cristal: 'sutil',
    fondo: 'aurora',
    densidad: 'mostrador'
  });

  // Sin lista de dependencias a proposito: se lee el contador DESPUES de cada
  // render, que es la unica forma de que el numero sea el de la pantalla que
  // se esta viendo. setExceso con el mismo string no re-renderiza, asi que no
  // hay bucle.
  useEffect(() => {
    const vivos = presupuestoBlur.vivos;
    setExceso(vivos > PRESUPUESTO_BLUR ? mensajeExceso(vivos) : null);
  });

  const moverEje = (eje: Eje, valor: string) => {
    // El eje se aplica en la raiz y lo resuelve la cascada: sin recompilar y
    // sin re-renderizar el arbol (DESIGN_RULES -> Multitemas).
    document.documentElement.dataset[eje] = valor;
    setEjes((previo) => ({ ...previo, [eje]: valor }));
  };

  const Shell = shell === 'sidebar' ? ShellSidebar : ShellNotch;

  return (
    <>
      <Fondo />

      <div className="mando">
        {EJES.map(({ eje, titulo, valores }) => (
          <div className="mando-grupo" key={eje}>
            <span>{titulo}</span>
            <div className="mando-opciones">
              {valores.map((v) => (
                <Boton
                  key={v}
                  variante={ejes[eje] === v ? 'acento' : 'normal'}
                  aria-pressed={ejes[eje] === v}
                  onClick={() => moverEje(eje, v)}
                >
                  {v}
                </Boton>
              ))}
            </div>
          </div>
        ))}

        <div className="mando-grupo">
          <span>Shell</span>
          <div className="mando-opciones">
            <Boton variante={shell === 'sidebar' ? 'acento' : 'normal'} onClick={() => setShell('sidebar')}>
              sidebar
            </Boton>
            <Boton variante={shell === 'notch' ? 'acento' : 'normal'} onClick={() => setShell('notch')}>
              notch
            </Boton>
          </div>
        </div>

        <div className="mando-grupo">
          <span>Qué mirar</span>
          <div className="mando-opciones">
            <Boton variante={modo === 'catalogo' ? 'acento' : 'normal'} onClick={() => setModo('catalogo')}>
              componentes
            </Boton>
            <Boton variante={modo === 'shell' ? 'acento' : 'normal'} onClick={() => setModo('shell')}>
              shell
            </Boton>
            <Boton variante={modo === 'login' ? 'acento' : 'normal'} onClick={() => setModo('login')}>
              login
            </Boton>
          </div>
        </div>
      </div>

      {exceso === null ? null : (
        <p className="aviso" role="status">
          {exceso}
        </p>
      )}

      {modo === 'catalogo' ? (
        <Catalogo />
      ) : modo === 'login' ? (
        <LoginEjemplo />
      ) : (
        <Shell
          items={ITEMS_NAVEGACION}
          activo={vista}
          alNavegar={setVista}
          marca={<span>Apple Green</span>}
          acciones={
            /* Las mismas que pasa la app, no unas mas simples: si el banco
               prueba un hueco mas facil que el real, no prueba nada. */
            <>
              <Estado forma="punto" tono="ok">
                Sincronizado
              </Estado>
              <Boton variante="fantasma" onClick={() => undefined}>
                Salir
              </Boton>
            </>
          }
        >
          <VistaEjemplo />
        </Shell>
      )}
    </>
  );
}
