import { useState } from 'react';
import { Boton, Campo, Estado, Panel } from '@agk/ui-glass';
import { categoriaSchema } from '@agk/core';
import type { Categoria } from '@agk/core';
import { escribir } from '../../shared/datos/index.js';

/**
 * EL FORMULARIO DE UNA CATEGORIA. Un campo, y no hace falta mas.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL "ORDEN EN EL MENU" SE FUE, y era el segundo campo.
 *
 * Pedia un numero para contestar una pregunta que nadie se estaba haciendo:
 * quien crea "Postres" quiere crear Postres, no decidir si va cuarta o quinta.
 * Se llena solo —una categoria nueva va al final, `siguienteOrden`— y el orden
 * en que se MIRA el catalogo pasó a ser un filtro de la lista, donde se cambia
 * en un toque y sin guardar nada.
 *
 * LO QUE CUESTA, dicho: `categories.sort_order` sigue mandando en las pestañas
 * del mostrador, y ahora es el orden de creacion. Mover una categoria dentro
 * del menu ya no se puede desde ninguna pantalla. Es la decision que se tomó a
 * cambio del paso que se ahorra cada vez (README 5.21).
 * ────────────────────────────────────────────────────────────────────────────
 */

export interface EditorDeCategoriaProps {
  categoria: Categoria;
  esNueva: boolean;
  alTerminar: () => void;
}

export function EditorDeCategoria({ categoria, esNueva, alTerminar }: EditorDeCategoriaProps) {
  const [nombre, setNombre] = useState(categoria.nombre);
  const [error, setError] = useState('');
  /** Los errores por campo aparecen al primer intento, no al abrir. */
  const [intentado, setIntentado] = useState(false);

  // El mensaje que lee una persona se escribe acá, al lado del campo que hay
  // que arreglar — no sale del schema, que habla en el idioma de Zod.
  const problemaNombre = nombre.trim() === '' ? 'Escribí el nombre de la categoría.' : '';
  const [guardando, setGuardando] = useState(false);

  const guardar = (): void => {
    setIntentado(true);
    if (problemaNombre !== '') return;

    // `orden` viaja tal cual: el que traía la categoría si ya existe, y el que
    // le puso `siguienteOrden` si es nueva. La pantalla no lo toca.
    const leida = categoriaSchema.safeParse({ ...categoria, nombre });

    if (!leida.success) {
      setError(leida.error.issues[0]?.message ?? 'Falta algo en el formulario.');
      return;
    }

    setGuardando(true);
    setError('');
    void escribir({ nombre: 'guardarCategoria', categoria: leida.data }).then((r) => {
      setGuardando(false);
      if (r.ok) alTerminar();
      else setError(r.motivo);
    });
  };

  return (
    <div className="editor">
      <h1>{esNueva ? 'Categoría nueva' : categoria.nombre}</h1>

      {error === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{error}</span>
        </Estado>
      )}

      <Panel>
        <div className="editor-campos editor-campos-solo">
          <Campo
            etiqueta="Nombre"
            value={nombre}
            autoFocus
            maxLength={80}
            {...(intentado && problemaNombre !== '' ? { error: problemaNombre } : {})}
            onKeyDown={(evento) => {
              if (evento.key === 'Enter') guardar();
            }}
            onChange={(evento) => setNombre(evento.target.value)}
          />
          {/* Dónde va a quedar, dicho antes de guardar: con un solo campo, es
              la única pregunta que queda sin contestar en la pantalla. */}
          {esNueva ? <p className="editor-eco">Se agrega al final del menú.</p> : null}
        </div>
      </Panel>

      <div className="editor-acciones">
        <Boton variante="fantasma" onClick={alTerminar}>
          Cancelar
        </Boton>
        <Boton variante="acento" onClick={guardar} disabled={guardando}>
          {guardando ? 'Guardando…' : esNueva ? 'Crear la categoría' : 'Guardar los cambios'}
        </Boton>
      </div>
    </div>
  );
}
