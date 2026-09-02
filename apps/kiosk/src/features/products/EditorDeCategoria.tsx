import { useState } from 'react';
import { Boton, Campo, Estado, Panel } from '@agk/ui-glass';
import { categoriaSchema } from '@agk/core';
import type { Categoria } from '@agk/core';
import { escribir } from '../../shared/datos/index.js';

/**
 * EL FORMULARIO DE UNA CATEGORIA. Dos campos, y no hace falta mas.
 *
 * El orden se escribe a mano en vez de arrastrar filas: son cuatro o cinco
 * categorias en un negocio de comida, y un numero se entiende sin aprender un
 * gesto. Arrastrar quedaria para cuando sean veinte, que no va a pasar.
 */

export interface EditorDeCategoriaProps {
  categoria: Categoria;
  esNueva: boolean;
  alTerminar: () => void;
}

export function EditorDeCategoria({ categoria, esNueva, alTerminar }: EditorDeCategoriaProps) {
  const [nombre, setNombre] = useState(categoria.nombre);
  const [orden, setOrden] = useState(String(categoria.orden));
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

    const leida = categoriaSchema.safeParse({
      ...categoria,
      nombre,
      orden: Number(orden.replace(/\D/g, '') || '0')
    });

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
            onChange={(evento) => setNombre(evento.target.value)}
          />
          {/* No deja teclear una letra en un campo de números. */}
          <Campo
            etiqueta="Orden en el menú"
            value={orden}
            inputMode="numeric"
            onChange={(evento) => setOrden(evento.target.value.replace(/\D/g, ''))}
          />
          <p className="editor-eco">Las categorías se muestran de menor a mayor.</p>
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
