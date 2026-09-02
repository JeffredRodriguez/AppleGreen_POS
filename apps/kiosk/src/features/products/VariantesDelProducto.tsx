import { useState } from 'react';
import { Boton, Campo, Estado, Panel } from '@agk/ui-glass';
import {
  formatearColones,
  grupoDeVariantesSchema,
  gruposDelProducto,
  uuidV7,
  varianteSchema
} from '@agk/core';
import type { GrupoDeVariantes, Variante } from '@agk/core';
import { escribir, useConsulta } from '../../shared/datos/index.js';
import { deltaDesdeTexto } from './catalogo.js';

/**
 * TAMAÑOS Y AGREGADOS DE UN PRODUCTO.
 *
 * Las tablas `variant_groups` y `variants` existen desde F1, bajan a la
 * replica y tienen sus policies — lo que faltaba era la pantalla. Un producto
 * podia tener variantes en la base y no habia forma de crearlas ni de sacarlas
 * desde la app.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * UN GRUPO ES UNA PREGUNTA. UNA VARIANTE ES UNA RESPUESTA.
 *
 * "¿De qué tamaño?" con Pequeño, Mediano y Grande. "¿Qué le agrego?" con
 * queso y aguacate. Lo unico que hay que decidir por grupo son dos cosas: si
 * hay que contestarlo (`min`) y cuantas respuestas admite (`max`).
 *
 * El formulario las pregunta asi —"hay que elegir" y "cuántas se pueden"— y no
 * como dos numeros: `min` y `max` son el modelo, no el vocabulario de quien
 * carga el menu.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * SE BORRA SUAVE, como todo. No hay policy de DELETE en ninguna tabla del
 * proyecto: sacar una variante le pone `deleted_at` y deja de ofrecerse. Las
 * ordenes viejas siguen diciendo lo que se vendio, porque el nombre y el delta
 * viajan congelados en `variant_selection`.
 */

type Editando =
  | { que: 'nada' }
  | { que: 'grupo'; grupo: GrupoDeVariantes; esNuevo: boolean }
  | { que: 'variante'; variante: Variante; esNueva: boolean };

export interface VariantesDelProductoProps {
  productoId: string;
  /** Un producto que todavia no se guardo no puede tener variantes: la clave
   *  foranea del servidor las rechazaria y terminarian en el buzon. */
  guardado: boolean;
}

export function VariantesDelProducto({ productoId, guardado }: VariantesDelProductoProps) {
  const grupos = useConsulta('gruposDeVariantes', grupoDeVariantesSchema);
  const variantes = useConsulta('variantes', varianteSchema);

  const [editando, setEditando] = useState<Editando>({ que: 'nada' });
  const [aviso, setAviso] = useState('');

  if (!guardado) {
    return (
      <section className="variantes">
        <h2>Tamaños y agregados</h2>
        <p className="variantes-vacio">
          Guardá el producto primero. Después se le pueden agregar tamaños y extras.
        </p>
      </section>
    );
  }

  if (grupos.estado !== 'listo' || variantes.estado !== 'listo') {
    return (
      <section className="variantes">
        <h2>Tamaños y agregados</h2>
        <p className="variantes-vacio">
          {grupos.estado === 'cargando' || variantes.estado === 'cargando'
            ? 'Abriendo…'
            : 'No se pudieron leer los tamaños.'}
        </p>
      </section>
    );
  }

  const armados = gruposDelProducto(grupos.filas, variantes.filas, productoId);
  /* `gruposDelProducto` esconde los grupos SIN variantes vivas, porque al
     tomar orden una pregunta sin respuestas no se puede contestar. Aca hay que
     verlos igual: un grupo recien creado todavia no tiene ninguna, y si no
     apareciera no habria donde agregarselas. */
  const vacios = grupos.filas.filter(
    (g) =>
      g.productoId === productoId &&
      !g.eliminado &&
      !armados.some((a) => a.grupo.id === g.id)
  );

  const hacer = (operacion: unknown): void => {
    setAviso('');
    void escribir(operacion).then((r) => {
      if (r.ok) setEditando({ que: 'nada' });
      else setAviso(r.motivo);
    });
  };

  return (
    <section className="variantes">
      <h2>Tamaños y agregados</h2>

      {aviso === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{aviso}</span>
        </Estado>
      )}

      {armados.length === 0 && vacios.length === 0 ? (
        <p className="variantes-vacio">
          Este producto se vende tal cual. Agregale un grupo si tiene tamaños o extras.
        </p>
      ) : null}

      {[...armados.map((a) => a.grupo), ...vacios].map((grupo) => {
        const suyas = variantes.filas.filter((v) => v.grupoId === grupo.id && !v.eliminado);
        return (
          <Panel key={grupo.id}>
            <div className="variantes-grupo">
              <header className="variantes-grupo-titulo">
                <div>
                  <strong>{grupo.nombre}</strong>
                  <span className="variantes-regla">
                    {grupo.min > 0 ? 'hay que elegir' : 'opcional'}
                    {grupo.max > 1 ? ` · hasta ${String(grupo.max)}` : ''}
                  </span>
                </div>
                <div className="variantes-grupo-acciones">
                  <Boton
                    variante="fantasma"
                    onClick={() => setEditando({ que: 'grupo', grupo, esNuevo: false })}
                  >
                    Cambiar
                  </Boton>
                  <Boton
                    variante="peligro"
                    onClick={() => hacer({ nombre: 'eliminarGrupo', id: grupo.id })}
                  >
                    Borrar el grupo
                  </Boton>
                </div>
              </header>

              {editando.que === 'grupo' && editando.grupo.id === grupo.id ? (
                <FormularioDeGrupo
                  grupo={editando.grupo}
                  alGuardar={(g) => hacer({ nombre: 'guardarGrupo', grupo: g })}
                  alCancelar={() => setEditando({ que: 'nada' })}
                />
              ) : null}

              <ul className="variantes-lista">
                {suyas.map((v) =>
                  editando.que === 'variante' && editando.variante.id === v.id ? (
                    <li key={v.id}>
                      <FormularioDeVariante
                        variante={editando.variante}
                        alGuardar={(nueva) =>
                          hacer({ nombre: 'guardarVariante', variante: nueva })
                        }
                        alCancelar={() => setEditando({ que: 'nada' })}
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
                      <Boton
                        variante="fantasma"
                        onClick={() =>
                          setEditando({ que: 'variante', variante: v, esNueva: false })
                        }
                      >
                        Cambiar
                      </Boton>
                      <Boton
                        variante="fantasma"
                        onClick={() => hacer({ nombre: 'eliminarVariante', id: v.id })}
                        aria-label={`Sacar ${v.nombre}`}
                      >
                        ×
                      </Boton>
                    </li>
                  )
                )}
              </ul>

              {editando.que === 'variante' && editando.esNueva && editando.variante.grupoId === grupo.id ? (
                <FormularioDeVariante
                  variante={editando.variante}
                  alGuardar={(nueva) => hacer({ nombre: 'guardarVariante', variante: nueva })}
                  alCancelar={() => setEditando({ que: 'nada' })}
                />
              ) : (
                <Boton
                  variante="normal"
                  onClick={() =>
                    setEditando({
                      que: 'variante',
                      esNueva: true,
                      variante: {
                        id: uuidV7(),
                        grupoId: grupo.id,
                        nombre: '',
                        delta: 0,
                        eliminado: false
                      }
                    })
                  }
                >
                  Agregar una opción
                </Boton>
              )}
            </div>
          </Panel>
        );
      })}

      {editando.que === 'grupo' && editando.esNuevo ? (
        <Panel>
          <FormularioDeGrupo
            grupo={editando.grupo}
            alGuardar={(g) => hacer({ nombre: 'guardarGrupo', grupo: g })}
            alCancelar={() => setEditando({ que: 'nada' })}
          />
        </Panel>
      ) : (
        <Boton
          variante="normal"
          onClick={() =>
            setEditando({
              que: 'grupo',
              esNuevo: true,
              grupo: {
                id: uuidV7(),
                productoId,
                nombre: '',
                min: 1,
                max: 1,
                eliminado: false
              }
            })
          }
        >
          Agregar un grupo
        </Boton>
      )}
    </section>
  );
}

/**
 * EL FORMULARIO DE UN GRUPO.
 *
 * `min` y `max` no se piden como numeros: se piden como las dos preguntas que
 * de verdad hay que contestar. "Hay que elegir" es `min` 1 o 0, y "cuántas se
 * pueden" es `max`. Nadie que carga un menu piensa en un minimo y un maximo.
 */
function FormularioDeGrupo({
  grupo,
  alGuardar,
  alCancelar
}: {
  grupo: GrupoDeVariantes;
  alGuardar: (g: GrupoDeVariantes) => void;
  alCancelar: () => void;
}) {
  const [nombre, setNombre] = useState(grupo.nombre);
  const [obligatorio, setObligatorio] = useState(grupo.min > 0);
  const [cuantas, setCuantas] = useState(String(grupo.max));
  const [error, setError] = useState('');

  const max = Math.max(1, Number(cuantas.replace(/\D/g, '')) || 1);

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
        onChange={(evento) => setNombre(evento.target.value)}
      />

      <label className="editor-interruptor">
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
        onChange={(evento) => setCuantas(evento.target.value)}
      />

      <div className="variantes-formulario-acciones">
        <Boton variante="fantasma" onClick={alCancelar}>
          Cancelar
        </Boton>
        <Boton
          variante="normal"
          onClick={() => {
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

function FormularioDeVariante({
  variante,
  alGuardar,
  alCancelar
}: {
  variante: Variante;
  alGuardar: (v: Variante) => void;
  alCancelar: () => void;
}) {
  const [nombre, setNombre] = useState(variante.nombre);
  const [delta, setDelta] = useState(variante.delta === 0 ? '' : String(variante.delta));
  const [error, setError] = useState('');

  const enColones = delta.trim() === '' ? 0 : deltaDesdeTexto(delta);

  return (
    <div className="variantes-formulario">
      {error === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{error}</span>
        </Estado>
      )}

      <Campo
        etiqueta="Opción"
        value={nombre}
        autoFocus
        maxLength={80}
        placeholder="Grande"
        onChange={(evento) => setNombre(evento.target.value)}
      />

      <Campo
        etiqueta="Cuánto le suma o le resta"
        value={delta}
        inputMode="numeric"
        placeholder="0"
        onChange={(evento) => setDelta(evento.target.value)}
      />
      <p className="editor-eco">
        {enColones === null
          ? 'Escribí un número, con − adelante si resta'
          : enColones === 0
            ? 'No le cambia el precio'
            : `${enColones > 0 ? 'Le suma' : 'Le resta'} ${formatearColones(Math.abs(enColones))}`}
      </p>

      <div className="variantes-formulario-acciones">
        <Boton variante="fantasma" onClick={alCancelar}>
          Cancelar
        </Boton>
        <Boton
          variante="normal"
          onClick={() => {
            const leida = varianteSchema.safeParse({ ...variante, nombre, delta: enColones ?? 0 });
            if (!leida.success) {
              setError(leida.error.issues[0]?.message ?? 'Falta algo en la opción.');
              return;
            }
            alGuardar(leida.data);
          }}
        >
          Guardar la opción
        </Boton>
      </div>
    </div>
  );
}
