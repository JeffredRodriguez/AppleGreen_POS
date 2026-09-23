import { useState } from 'react';
import { Boton, Campo, Estado, Panel } from '@agk/ui-glass';
import { LARGO_PIN, ROLES, esPinCompleto, uuidV7 } from '@agk/core';
import type { Empleado, Role } from '@agk/core';
import { escribir } from '../shared/datos/index.js';
import type { Consulta } from '../shared/datos/index.js';

/**
 * LOS EMPLEADOS: la única sección que el empleado no ve (README 5.8).
 *
 * Es la única celda de la matriz de permisos que separa a los dos roles. Del
 * lado del servidor lo garantizan dos policies con `es_dueno()`; acá se repite
 * para que el empleado no llene un formulario que va a terminar en el buzón.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL PIN NO SE MUESTRA NUNCA, NI SIQUIERA EL PROPIO.
 *
 * No hay "ver PIN" ni forma de recuperarlo: lo que se guarda es un hash con sal
 * (§5.8), y de un hash no se vuelve. Si alguien lo olvidó, el dueño le pone uno
 * nuevo — que además es lo correcto, porque un PIN que alguien más pudo leer
 * dejó de ser de esa persona.
 *
 * Y el hash lo calcula el PROCESO PRINCIPAL, no esta pantalla: comprobar que el
 * PIN no lo use nadie más necesita leer todos los `pin_hash`, y esos no cruzan
 * al renderer nunca.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * NADIE SE BORRA, SE DESACTIVA. Borrar un empleado deja meses de historial sin
 * autor, y `applied_by` es todo el control que tiene el negocio (§5.8).
 */

type Editando =
  | { que: 'nada' }
  | { que: 'nuevo' }
  | { que: 'datos'; empleado: Empleado }
  | { que: 'pin'; empleado: Empleado };

export interface EmpleadosProps {
  /**
   * LA CONSULTA LLEGA DE AFUERA y no se abre acá.
   *
   * La portada de Ajustes ya está mirando la lista para poder decir cuántas
   * personas pueden entrar sin que nadie abra esta puerta. Abrir otra
   * suscripción acá serían dos por lo mismo, emitiendo en momentos distintos.
   * Es la misma costura que `LosRecordatorios`.
   */
  empleados: Consulta<Empleado>;
}

/**
 * La mitad que habla con la réplica. El dibujo entero está en
 * `GestionDeEmpleados`, que no sabe de IPC — la misma costura que el resto de
 * las pantallas, por la misma razón: poder mirarla en el banco.
 */
export function Empleados({ empleados }: EmpleadosProps) {
  const [aviso, setAviso] = useState('');

  const hacer = (operacion: unknown, alSalir: () => void): void => {
    setAviso('');
    void escribir(operacion).then((r) => {
      if (r.ok) alSalir();
      else setAviso(r.motivo);
    });
  };

  if (empleados.estado !== 'listo') {
    return (
      <section className="empleados">
        <h2>Empleados</h2>
        <Panel>
          <p>
            {empleados.estado === 'cargando' ? 'Abriendo…' : 'No se pudo leer la lista.'}
          </p>
        </Panel>
      </section>
    );
  }

  return (
    <GestionDeEmpleados
      empleados={empleados.filas}
      aviso={aviso}
      alCrear={(comoSeLlama, rol, pin, listo) =>
        hacer({ nombre: 'crearEmpleado', id: uuidV7(), comoSeLlama, rol, pin }, listo)
      }
      alGuardar={(id, comoSeLlama, rol, listo) =>
        hacer({ nombre: 'guardarEmpleado', id, comoSeLlama, rol }, listo)
      }
      alCambiarPin={(id, pin, listo) => hacer({ nombre: 'cambiarPin', id, pin }, listo)}
      alPrender={(id, activo) => hacer({ nombre: 'empleadoActivo', id, activo }, () => undefined)}
    />
  );
}

export interface GestionDeEmpleadosProps {
  empleados: readonly Empleado[];
  aviso?: string;
  /** `listo` se llama solo si la escritura salió bien: cierra el formulario. */
  alCrear: (comoSeLlama: string, rol: Role, pin: string, listo: () => void) => void;
  alGuardar: (id: string, comoSeLlama: string, rol: Role, listo: () => void) => void;
  alCambiarPin: (id: string, pin: string, listo: () => void) => void;
  alPrender: (id: string, activo: boolean) => void;
}

export function GestionDeEmpleados({
  empleados,
  aviso = '',
  alCrear,
  alGuardar,
  alCambiarPin,
  alPrender
}: GestionDeEmpleadosProps) {
  const [editando, setEditando] = useState<Editando>({ que: 'nada' });
  const cerrar = (): void => setEditando({ que: 'nada' });

  const vivos = empleados.filter((e) => !e.eliminado);

  return (
    <section className="empleados">
      <div className="empleados-titulo">
        <h2>Empleados</h2>
        {editando.que === 'nada' ? (
          <Boton variante="normal" onClick={() => setEditando({ que: 'nuevo' })}>
            Dar de alta
          </Boton>
        ) : null}
      </div>

      {aviso === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{aviso}</span>
        </Estado>
      )}

      {editando.que === 'nuevo' ? (
        <FormaDeAlta
          alCancelar={cerrar}
          alGuardar={(comoSeLlama, rol, pin) => alCrear(comoSeLlama, rol, pin, cerrar)}
        />
      ) : editando.que === 'datos' ? (
        <FormaDeDatos
          empleado={editando.empleado}
          alCancelar={cerrar}
          alGuardar={(comoSeLlama, rol) =>
            alGuardar(editando.empleado.id, comoSeLlama, rol, cerrar)
          }
        />
      ) : editando.que === 'pin' ? (
        <FormaDePin
          empleado={editando.empleado}
          alCancelar={cerrar}
          alGuardar={(pin) => alCambiarPin(editando.empleado.id, pin, cerrar)}
        />
      ) : (
        <Panel>
          {vivos.length === 0 ? (
            <p className="empleados-vacio">No hay nadie dado de alta.</p>
          ) : (
            <ul className="empleados-lista">
              {vivos.map((e) => (
                <li key={e.id} data-inactivo={e.activo ? 'no' : 'si'}>
                  <span className="empleados-nombre">{e.nombre}</span>
                  <Estado forma="punto" tono={e.rol === 'owner' ? 'ok' : 'neutro'} hueco>
                    {COMO_SE_DICE_EL_ROL[e.rol]}
                  </Estado>
                  {e.activo ? null : (
                    <Estado forma="punto" tono="neutro" hueco>
                      inactivo
                    </Estado>
                  )}
                  <Boton
                    variante="fantasma"
                    onClick={() => setEditando({ que: 'datos', empleado: e })}
                  >
                    Editar
                  </Boton>
                  <Boton
                    variante="fantasma"
                    onClick={() => setEditando({ que: 'pin', empleado: e })}
                  >
                    Cambiar PIN
                  </Boton>
                  <Boton
                    variante={e.activo ? 'normal' : 'fantasma'}
                    onClick={() => alPrender(e.id, !e.activo)}
                  >
                    {e.activo ? 'Desactivar' : 'Reactivar'}
                  </Boton>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </section>
  );
}

const COMO_SE_DICE_EL_ROL: Readonly<Record<Role, string>> = {
  owner: 'dueño',
  employee: 'empleado'
};

/* ==========================================================================
   LOS TRES FORMULARIOS.
   ========================================================================== */

function ElegirRol({ rol, alCambiar }: { rol: Role; alCambiar: (rol: Role) => void }) {
  return (
    <div className="empleados-roles">
      {ROLES.map((r) => (
        <Boton
          key={r}
          variante={rol === r ? 'normal' : 'fantasma'}
          aria-pressed={rol === r}
          onClick={() => alCambiar(r)}
        >
          {COMO_SE_DICE_EL_ROL[r]}
        </Boton>
      ))}
    </div>
  );
}

/**
 * EL CAMPO DEL PIN ES `password` AUNQUE SOLO SEAN NUMEROS.
 *
 * Se escribe con alguien al lado —es un mostrador— y el PIN que se está
 * poniendo es el que esa persona va a usar todos los días. Es el mismo criterio
 * que la pantalla de login.
 */
function CampoDePin({
  etiqueta,
  pin,
  alCambiar
}: {
  etiqueta: string;
  pin: string;
  alCambiar: (pin: string) => void;
}) {
  return (
    <Campo
      etiqueta={etiqueta}
      type="password"
      inputMode="numeric"
      autoComplete="off"
      maxLength={LARGO_PIN}
      placeholder={'•'.repeat(LARGO_PIN)}
      value={pin}
      onChange={(e) => alCambiar(e.target.value.replace(/[^\d]/g, '').slice(0, LARGO_PIN))}
    />
  );
}

function FormaDeAlta({
  alGuardar,
  alCancelar
}: {
  alGuardar: (comoSeLlama: string, rol: Role, pin: string) => void;
  alCancelar: () => void;
}) {
  const [comoSeLlama, setComoSeLlama] = useState('');
  const [rol, setRol] = useState<Role>('employee');
  const [pin, setPin] = useState('');

  const falta =
    comoSeLlama.trim() === ''
      ? 'Escribí el nombre'
      : !esPinCompleto(pin)
        ? `El PIN son ${String(LARGO_PIN)} dígitos`
        : null;

  return (
    <Panel>
      <div className="empleados-forma">
        <h3>Dar de alta</h3>
        <Campo
          etiqueta="¿Cómo se llama?"
          value={comoSeLlama}
          maxLength={60}
          autoFocus
          placeholder="Nombre y apellido"
          onChange={(e) => setComoSeLlama(e.target.value)}
        />
        <ElegirRol rol={rol} alCambiar={setRol} />
        <CampoDePin etiqueta="PIN" pin={pin} alCambiar={setPin} />
        {/* El PIN tiene que ser único entre empleados, y eso no lo puede
            imponer la base: con sal por empleado el mismo PIN da hashes
            distintos. Lo comprueba el proceso principal al guardar (§5.8). */}
        <p className="empleados-ayuda">
          Con el PIN entra a la app. Nadie más puede tener el mismo.
        </p>
        <div className="empleados-acciones">
          <Boton variante="fantasma" onClick={alCancelar}>
            Cancelar
          </Boton>
          <Boton
            variante="acento"
            disabled={falta !== null}
            onClick={() => alGuardar(comoSeLlama.trim(), rol, pin)}
          >
            {falta ?? 'Dar de alta'}
          </Boton>
        </div>
      </div>
    </Panel>
  );
}

function FormaDeDatos({
  empleado,
  alGuardar,
  alCancelar
}: {
  empleado: Empleado;
  alGuardar: (comoSeLlama: string, rol: Role) => void;
  alCancelar: () => void;
}) {
  const [comoSeLlama, setComoSeLlama] = useState(empleado.nombre);
  const [rol, setRol] = useState<Role>(empleado.rol);

  return (
    <Panel>
      <div className="empleados-forma">
        <h3>Editar a {empleado.nombre}</h3>
        <Campo
          etiqueta="¿Cómo se llama?"
          value={comoSeLlama}
          maxLength={60}
          autoFocus
          onChange={(e) => setComoSeLlama(e.target.value)}
        />
        <ElegirRol rol={rol} alCambiar={setRol} />
        {/* Editar no toca el PIN: es otra operación, con su propio botón. */}
        <div className="empleados-acciones">
          <Boton variante="fantasma" onClick={alCancelar}>
            Cancelar
          </Boton>
          <Boton
            variante="acento"
            disabled={comoSeLlama.trim() === ''}
            onClick={() => alGuardar(comoSeLlama.trim(), rol)}
          >
            {comoSeLlama.trim() === '' ? 'Escribí el nombre' : 'Guardar'}
          </Boton>
        </div>
      </div>
    </Panel>
  );
}

function FormaDePin({
  empleado,
  alGuardar,
  alCancelar
}: {
  empleado: Empleado;
  alGuardar: (pin: string) => void;
  alCancelar: () => void;
}) {
  const [pin, setPin] = useState('');
  const [otraVez, setOtraVez] = useState('');

  /*
   * SE ESCRIBE DOS VECES, y no es burocracia: el campo va tapado, el PIN no se
   * puede recuperar y quien lo escribe no es quien lo va a usar. Un dedo
   * corrido deja a alguien afuera de la app sin que nadie sepa por qué.
   */
  const falta = !esPinCompleto(pin)
    ? `El PIN son ${String(LARGO_PIN)} dígitos`
    : pin !== otraVez
      ? 'Los dos no coinciden'
      : null;

  return (
    <Panel>
      <div className="empleados-forma">
        <h3>Cambiar el PIN de {empleado.nombre}</h3>
        <CampoDePin etiqueta="PIN nuevo" pin={pin} alCambiar={setPin} />
        <CampoDePin etiqueta="Otra vez" pin={otraVez} alCambiar={setOtraVez} />
        <p className="empleados-ayuda">
          El anterior deja de servir apenas se guarde. No se puede ver: si se olvida, se pone
          uno nuevo.
        </p>
        <div className="empleados-acciones">
          <Boton variante="fantasma" onClick={alCancelar}>
            Cancelar
          </Boton>
          <Boton variante="acento" disabled={falta !== null} onClick={() => alGuardar(pin)}>
            {falta ?? 'Cambiar el PIN'}
          </Boton>
        </div>
      </div>
    </Panel>
  );
}
