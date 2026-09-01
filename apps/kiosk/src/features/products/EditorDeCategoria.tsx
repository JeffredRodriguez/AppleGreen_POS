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
  const [guardando, setGuardando] = useState(false);

  const guardar = (): void => {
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
            onChange={(evento) => setNombre(evento.target.value)}
          />
          <Campo
            etiqueta="Orden en el menú"
            value={orden}
            inputMode="numeric"
            onChange={(evento) => setOrden(evento.target.value)}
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
