import { useState } from 'react';
import { Boton, Campo, Estado, Panel } from '@agk/ui-glass';
import {
  formatearColones,
  grupoDeVariantesSchema,
  uuidV7,
  varianteSchema,
  yaHayUnGrupoLlamado
} from '@agk/core';
import type { GrupoDeVariantes, Variante } from '@agk/core';
import { deltaDesdeTexto } from './catalogo.js';

/**
 * TAMAÑOS Y AGREGADOS DE UN PRODUCTO.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * DOS PLANTILLAS, NO UN FORMULARIO.
 *
 * Los grupos que carga un negocio de comida son dos: el tamaño —hay que elegir
 * uno— y los extras —opcionales, varios—. La primera versión de esta pantalla
 * pedía nombre, un interruptor y un número para cualquiera de los dos, y quien
 * carga el menú tenía que traducir "los extras son opcionales" a `min 0`.
 *
 * Ahora son dos botones que ya vienen contestados. El caso raro sigue estando
 * en "Otro grupo…", que es donde tiene que estar: al final y una sola vez.
 *
 * Y LAS OPCIONES SE ESCRIBEN EN FILA, sin abrir ni cerrar nada. Cargar
 * "Pequeño, Mediano, Grande" son tres nombres y tres precios: con un formulario
 * que se abre y se cierra por cada uno son nueve toques de más.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * SE BORRA SUAVE, como todo. No hay policy de DELETE en ninguna tabla del
 * proyecto: sacar una variante le pone `deleted_at` y deja de ofrecerse. Las
 * órdenes viejas siguen diciendo lo que se vendió, porque el nombre y el delta
 * viajan congelados en `variant_selection`.
 *
 * Solo dibuja: recibe las listas y devuelve operaciones. Es la misma costura
 * que `Mostrador` y `ListaDeCatalogo`, y sirve para lo mismo — mirarla en el
 * banco sin levantar Electron.
 */

/** Las dos preguntas que un negocio de comida hace de verdad. */
const PLANTILLAS = [
  { texto: 'Agregar tamaños', nombre: 'Tamaño', min: 1, max: 1, pista: 'Pequeño' },
  { texto: 'Agregar extras', nombre: 'Extras', min: 0, max: 5, pista: 'Queso' }
] as const;

export interface EditorDeVariantesProps {
  productoId: string;
  grupos: readonly GrupoDeVariantes[];
  variantes: readonly Variante[];
  aviso?: string;
  /** Una operación del catálogo, ya con nombre. Devuelve si se pudo escribir. */
  alHacer: (operacion: unknown) => Promise<boolean>;
}

export function EditorDeVariantes({
  productoId,
  grupos,
  variantes,
  aviso = '',
  alHacer
}: EditorDeVariantesProps) {
  const [editandoGrupo, setEditandoGrupo] = useState<GrupoDeVariantes | null>(null);
  const [editandoVariante, setEditandoVariante] = useState<Variante | null>(null);
  /** Lo que esta pantalla rechaza por su cuenta, sin llegar a escribir. */
  const [problema, setProblema] = useState('');
  /**
   * MIENTRAS SE ESTA ESCRIBIENDO, NADA MAS SE PUEDE TOCAR.
   *
   * Entre el clic y la fila en la replica pasan unos milisegundos, y en ese
   * hueco el boton todavia no sabe que el grupo ya existe. Dos toques seguidos
   * creaban dos grupos "Tamaño" — que al tomar orden son dos preguntas
   * identicas y las dos obligatorias.
   */
  const [ocupado, setOcupado] = useState(false);

  const hacer = async (operacion: unknown): Promise<boolean> => {
    if (ocupado) return false;
    setOcupado(true);
    try {
      return await alHacer(operacion);
    } finally {
      setOcupado(false);
    }
  };

  const mios = grupos.filter((g) => g.productoId === productoId && !g.eliminado);

  /**
   * DOS GRUPOS "TAMAÑO" EN EL MISMO PRODUCTO NO SON UNA CONFIGURACIÓN RARA:
   * SON UN ERROR.
   *
   * Al tomar orden aparecen como dos preguntas idénticas, las dos obligatorias,
   * y el producto no se puede agregar sin contestar el mismo tamaño dos veces.
   * Pasó de verdad tocando dos veces "Agregar tamaños": la primera creó el
   * grupo, la segunda creó otro igual.
   */
  const crearGrupo = (nombre: string, min: number, max: number): void => {
    if (yaHayUnGrupoLlamado(grupos, productoId, nombre)) {
      setProblema(`Este producto ya tiene un grupo "${nombre}".`);
      return;
    }
    setProblema('');
    void hacer({
      nombre: 'guardarGrupo',
      grupo: { id: uuidV7(), productoId, nombre, min, max, eliminado: false }
    });
  };

  return (
    <section className="variantes">
      <h2>Tamaños y agregados</h2>

      {problema === '' && aviso === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{problema === '' ? aviso : problema}</span>
        </Estado>
      )}

      {mios.length === 0 ? (
        <p className="variantes-vacio">
          Este producto se vende tal cual. Si tiene tamaños o extras, agregalos acá.
        </p>
      ) : null}

      {mios.map((grupo) => (
        <Panel key={grupo.id}>
          <div className="variantes-grupo">
            {editandoGrupo?.id === grupo.id ? (
              <FormularioDeGrupo
                grupo={editandoGrupo}
                otros={mios}
                alGuardar={(g) => {
                  void hacer({ nombre: 'guardarGrupo', grupo: g }).then((ok) => {
                    if (ok) setEditandoGrupo(null);
                  });
                }}
                alCancelar={() => setEditandoGrupo(null)}
              />
            ) : (
              <header className="variantes-grupo-titulo">
                <div>
                  <strong>{grupo.nombre}</strong>
                  <span className="variantes-regla">
                    {grupo.min > 0 ? 'hay que elegir' : 'opcional'}
                    {grupo.max > 1 ? ` · hasta ${String(grupo.max)}` : ''}
                  </span>
                </div>
                <div className="variantes-grupo-acciones">
                  <Boton variante="fantasma" onClick={() => setEditandoGrupo(grupo)}>
                    Cambiar
                  </Boton>
                  <Boton
                    variante="peligro"
                    onClick={() => void hacer({ nombre: 'eliminarGrupo', id: grupo.id })}
                  >
                    Borrar
                  </Boton>
                </div>
              </header>
            )}

            <ul className="variantes-lista">
              {variantes
                .filter((v) => v.grupoId === grupo.id && !v.eliminado)
                .map((v) =>
                  editandoVariante?.id === v.id ? (
                    <li key={v.id}>
                      <FilaDeOpcion
                        variante={editandoVariante}
                        textoDelBoton="Guardar"
                        alGuardar={(nueva) => {
                          void hacer({ nombre: 'guardarVariante', variante: nueva }).then(
                            (ok) => {
                              if (ok) setEditandoVariante(null);
                            }
                          );
                        }}
                        alCancelar={() => setEditandoVariante(null)}
                      />
                    </li>
                  ) : (
                    <li className="variantes-fila" key={v.id}>
                      <span>{v.nombre}</span>
                      <span className="variantes-delta">
                        {v.delta === 0
                          ? 'sin cambio'
                          : `${v.delta > 0 ? '+' : '−'}${formatearColones(Math.abs(v.delta))}`}
                      </span>
                      <Boton variante="fantasma" onClick={() => setEditandoVariante(v)}>
                        Cambiar
                      </Boton>
                      <Boton
                        variante="fantasma"
                        aria-label={`Sacar ${v.nombre}`}
                        onClick={() => void hacer({ nombre: 'eliminarVariante', id: v.id })}
                      >
                        ×
                      </Boton>
                    </li>
                  )
                )}
            </ul>

            {/* LA FILA QUE SIEMPRE ESTÁ LISTA. Cargar tres tamaños son tres
                nombres y tres precios, no tres formularios. */}
            <FilaDeOpcion
              variante={{
                id: uuidV7(),
                grupoId: grupo.id,
                nombre: '',
                delta: 0,
                eliminado: false
              }}
              textoDelBoton="Agregar"
              pista={PLANTILLAS.find((p) => p.nombre === grupo.nombre)?.pista ?? 'Opción'}
              alGuardar={(nueva) => {
                void hacer({ nombre: 'guardarVariante', variante: nueva });
              }}
            />
          </div>
        </Panel>
      ))}

      <div className="variantes-plantillas">
        {PLANTILLAS.map((p) => {
          // Se apaga en vez de dejar crear el duplicado, y DICE por qué: un
          // botón apagado sin explicación se toca igual, tres veces.
          const yaLoTiene = yaHayUnGrupoLlamado(grupos, productoId, p.nombre);
          return (
            <Boton
              key={p.nombre}
              variante="normal"
              disabled={yaLoTiene || ocupado}
              onClick={() => crearGrupo(p.nombre, p.min, p.max)}
            >
              {p.texto}
              <span className="variantes-plantilla-pista">
                {yaLoTiene
                  ? 'ya lo tiene'
                  : p.min > 0
                    ? 'hay que elegir uno'
                    : `opcionales, hasta ${String(p.max)}`}
              </span>
            </Boton>
          );
        })}
        <Boton
          variante="fantasma"
          disabled={ocupado}
          onClick={() =>
            setEditandoGrupo({
              id: uuidV7(),
              productoId,
              nombre: '',
              min: 1,
              max: 1,
              eliminado: false
            })
          }
        >
          Otro grupo…
        </Boton>
      </div>

      {editandoGrupo !== null && !mios.some((g) => g.id === editandoGrupo.id) ? (
        <Panel>
          <FormularioDeGrupo
            grupo={editandoGrupo}
            otros={mios}
            alGuardar={(g) => {
              void hacer({ nombre: 'guardarGrupo', grupo: g }).then((ok) => {
                if (ok) setEditandoGrupo(null);
              });
            }}
            alCancelar={() => setEditandoGrupo(null)}
          />
        </Panel>
      ) : null}
    </section>
  );
}

/**
 * UNA OPCIÓN, EN UNA FILA: cómo se llama y cuánto le suma.
 *
 * Se usa para las dos cosas —agregar y cambiar— porque son los mismos dos
 * campos. Después de agregar se limpia sola y queda lista para la siguiente.
 */
function FilaDeOpcion({
  variante,
  textoDelBoton,
  pista = 'Opción',
  alGuardar,
  alCancelar
}: {
  variante: Variante;
  textoDelBoton: string;
  pista?: string;
  alGuardar: (v: Variante) => void;
  alCancelar?: () => void;
}) {
  const [nombre, setNombre] = useState(variante.nombre);
  const [delta, setDelta] = useState(variante.delta === 0 ? '' : String(variante.delta));
  const [error, setError] = useState('');
  const [intentado, setIntentado] = useState(false);

  const enColones = delta.trim() === '' ? 0 : deltaDesdeTexto(delta);
  const problemaNombre = nombre.trim() === '' ? 'Escribí cómo se llama la opción.' : '';
  const problemaDelta = enColones === null ? 'Va en números, con − adelante si resta.' : '';

  const guardar = (): void => {
    setIntentado(true);
    if (problemaNombre !== '' || problemaDelta !== '') {
      setError('');
      return;
    }

    const leida = varianteSchema.safeParse({ ...variante, nombre, delta: enColones ?? 0 });
    if (!leida.success) {
      setError(leida.error.issues[0]?.message ?? 'Falta el nombre de la opción.');
      return;
    }
    setError('');
    setIntentado(false);
    alGuardar(leida.data);
    // Queda lista para la siguiente: cargar tamaños es escribir tres veces
    // seguidas, no abrir tres formularios. Al EDITAR una que ya existe no se
    // limpia, porque ahí el formulario se cierra.
    if (alCancelar === undefined) {
      setNombre('');
      setDelta('');
    }
  };

  return (
    <div className="variantes-opcion">
      <Campo
        etiqueta="Opción"
        value={nombre}
        maxLength={80}
        placeholder={pista}
        {...(intentado && problemaNombre !== '' ? { error: problemaNombre } : {})}
        onChange={(evento) => setNombre(evento.target.value)}
        onKeyDown={(evento) => {
          if (evento.key === 'Enter') guardar();
        }}
      />
      {/* No deja teclear una letra: el menos —los dos, el del teclado y el que
          imprime la lista— y los dígitos, nada más. */}
      <Campo
        etiqueta="Le suma"
        value={delta}
        inputMode="numeric"
        placeholder="0"
        {...(intentado && problemaDelta !== '' ? { error: problemaDelta } : {})}
        onChange={(evento) => setDelta(evento.target.value.replace(/[^\d.−-]/g, ''))}
        onKeyDown={(evento) => {
          if (evento.key === 'Enter') guardar();
        }}
      />
      <div className="variantes-opcion-acciones">
        {alCancelar === undefined ? null : (
          <Boton variante="fantasma" onClick={alCancelar}>
            Cancelar
          </Boton>
        )}
        <Boton variante="normal" disabled={nombre.trim() === ''} onClick={guardar}>
          {textoDelBoton}
        </Boton>
      </div>
      {/* Lo que se va a guardar, en palabras. En un campo que acepta un menos
          adelante, ver el resultado evita cargar "sin queso" sumando ₡200.
          Con la fila vacía no dice nada: una línea de ayuda por grupo, repetida
          en una pantalla que ya es larga, es ruido. */}
      {error === '' && nombre === '' && delta === '' ? null : (
        <p className="variantes-eco">
          {error !== ''
            ? error
            : enColones === null
              ? 'Escribí un número, con − adelante si resta'
              : enColones === 0
                ? 'No le cambia el precio'
                : `${enColones > 0 ? 'Le suma' : 'Le resta'} ${formatearColones(
                    Math.abs(enColones)
                  )}`}
        </p>
      )}
    </div>
  );
}

/**
 * EL FORMULARIO LARGO, para el grupo que no es ninguna de las dos plantillas.
 *
 * `min` y `max` no se piden como números: se piden como las dos preguntas que
 * de verdad hay que contestar. Nadie que carga un menú piensa en un mínimo.
 */
function FormularioDeGrupo({
  grupo,
  otros,
  alGuardar,
  alCancelar
}: {
  grupo: GrupoDeVariantes;
  /** Los demás grupos del producto, para no dejar dos con el mismo nombre. */
  otros: readonly GrupoDeVariantes[];
  alGuardar: (g: GrupoDeVariantes) => void;
  alCancelar: () => void;
}) {
  const [nombre, setNombre] = useState(grupo.nombre);
  const [obligatorio, setObligatorio] = useState(grupo.min > 0);
  const [cuantas, setCuantas] = useState(String(grupo.max));
  const [error, setError] = useState('');
  const [intentado, setIntentado] = useState(false);

  const max = Math.max(1, Number(cuantas.replace(/\D/g, '')) || 1);
  const repetido = otros.some(
    (o) =>
      o.id !== grupo.id &&
      o.nombre.trim().toLocaleLowerCase('es') === nombre.trim().toLocaleLowerCase('es')
  );
  const problemaNombre =
    nombre.trim() === ''
      ? 'Escribí cómo se llama el grupo.'
      : repetido
        ? 'Este producto ya tiene un grupo con ese nombre.'
        : '';

  return (
    <div className="variantes-formulario">
      {error === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{error}</span>
        </Estado>
      )}

      <Campo
        etiqueta="Nombre del grupo"
        value={nombre}
        autoFocus
        maxLength={80}
        placeholder="Tamaño"
        {...(intentado && problemaNombre !== '' ? { error: problemaNombre } : {})}
        onChange={(evento) => setNombre(evento.target.value)}
      />

      <label className="editor-interruptor" data-puesto={obligatorio ? 'si' : 'no'}>
        <input
          type="checkbox"
          checked={obligatorio}
          onChange={(evento) => setObligatorio(evento.target.checked)}
        />
        <span>Hay que elegir para poder agregar el producto</span>
      </label>

      <Campo
        etiqueta="Cuántas se pueden elegir"
        value={cuantas}
        inputMode="numeric"
        onChange={(evento) => setCuantas(evento.target.value.replace(/\D/g, ''))}
      />

      <div className="variantes-formulario-acciones">
        <Boton variante="fantasma" onClick={alCancelar}>
          Cancelar
        </Boton>
        <Boton
          variante="normal"
          onClick={() => {
            setIntentado(true);
            if (problemaNombre !== '') {
              setError('');
              return;
            }
            const leido = grupoDeVariantesSchema.safeParse({
              ...grupo,
              nombre,
              min: obligatorio ? 1 : 0,
              max
            });
            if (!leido.success) {
              setError(leido.error.issues[0]?.message ?? 'Falta algo en el grupo.');
              return;
            }
            alGuardar(leido.data);
          }}
        >
          Guardar el grupo
        </Boton>
      </div>
    </div>
  );
}
