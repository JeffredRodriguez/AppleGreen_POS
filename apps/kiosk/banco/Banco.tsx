import { useEffect, useState } from 'react';
import {
  Boton,
  PRESUPUESTO_BLUR,
  mensajeExceso,
  presupuestoBlur,
  reportarPresupuestoBlur
} from '@agk/ui-glass';
import { Conexion } from '../src/app/Conexion';
import { Fondo } from '../src/app/Fondo';
import { Identidad } from '../src/app/Identidad';
import { ITEMS_NAVEGACION } from '../src/app/itemsNavegacion';
import { ShellNotch, ShellSidebar } from '../src/app/shells';
import type { TipoShell } from '../src/app/shells';
import type { ViewId } from '../src/app/navigation';
import type { Sesion } from '../src/app/sesion';
import { Comparacion } from '../src/app/Ajustes';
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

/* Largo a proposito: lo que revienta una barra no es 'Ana', es el nombre
   completo de alguien que se dio de alta escribiendolo entero. */
const SESION_DE_MUESTRA: Sesion = { nombre: 'María Fernanda Rojas', rol: 'owner', sinRed: false };

/**
 * Un informe que NO cuadra, que es el unico estado que vale la pena mirar: el
 * que cuadra son seis renglones iguales y no tiene nada que se pueda romper.
 * Con este se ve la fila marcada, las listas de ids y el aviso del cierre.
 */
const INFORME_DE_MUESTRA = {
  dia: '2026-09-01',
  veredicto: 'no-cuadra' as const,
  ordenes: { local: 14, servidor: 13 },
  totales: { local: 187400, servidor: 177500 },
  pagos: { local: 16, servidor: 15 },
  faltanEnElServidor: ['4b66f215-6ad9-45a1-a39c-5537690c5e71'],
  faltanEnLocal: [],
  totalesDistintos: [
    { id: '26db6cdb-b231-4b3e-b517-2acc023c86d1', local: 9900, servidor: 9800 }
  ],
  enLaCola: 2,
  enElBuzon: 1,
  sinTurno: ['c4168ffa-fb58-4078-b930-ce44801ad87b'],
  cierreEsperando: {
    turnoId: 'df8070fc-b4ac-43ae-9c5d-2f9a45e650f3',
    faltan: ['4b66f215-6ad9-45a1-a39c-5537690c5e71'],
    desde: '2026-09-01T23:12:00.000Z'
  }
};

export function Banco() {
  const [modo, setModo] = useState<'catalogo' | 'shell' | 'login'>('catalogo');
  const [shell, setShell] = useState<TipoShell>('sidebar');
  const [vista, setVista] = useState<ViewId>('take-order');
  const [exceso, setExceso] = useState<string | null>(null);
  const [hayRed, setHayRed] = useState(true);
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
          <span>Red</span>
          <div className="mando-opciones">
            <Boton variante={hayRed ? 'acento' : 'normal'} onClick={() => setHayRed(true)}>
              en línea
            </Boton>
            <Boton variante={hayRed ? 'normal' : 'acento'} onClick={() => setHayRed(false)}>
              caída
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
              <Conexion hay={hayRed} />
              <Identidad sesion={SESION_DE_MUESTRA} />
              <Boton variante="fantasma" onClick={() => undefined}>
                Salir
              </Boton>
            </>
          }
        >
          {/* En Ajustes se mira la reconciliacion de verdad; en las demas, la
              vista de relleno que prueba que no se dibuja cromo. */}
          {vista === 'settings' ? (
            <div className="ajustes">
              <h1>Ajustes</h1>
              <section className="reconciliacion">
                <div className="reconciliacion-titulo">
                  <h2>Reconciliación — {INFORME_DE_MUESTRA.dia}</h2>
                  <Boton variante="fantasma" onClick={() => undefined}>
                    Comparar de nuevo
                  </Boton>
                </div>
                <Comparacion informe={INFORME_DE_MUESTRA} />
              </section>
            </div>
          ) : (
            <VistaEjemplo />
          )}
        </Shell>
      )}
    </>
  );
}
