import { useState } from 'react';
import { grupoDeVariantesSchema, varianteSchema } from '@agk/core';
import { escribir, useConsulta } from '../../shared/datos/index.js';
import { EditorDeVariantes } from './EditorDeVariantes.js';

/**
 * LOS TAMAÑOS DE UN PRODUCTO, ENCHUFADOS.
 *
 * La mitad que habla con la réplica. El dibujo entero está en
 * `EditorDeVariantes`, que no sabe de IPC — la misma costura que `Mostrador` y
 * `ListaDeCatalogo`, por la misma razón: poder mirarlo en el banco.
 */

/** Lo que el editor del producto tiene que poder hacer antes de que se escriba. */
export type Asegurar = () => Promise<{ ok: boolean; motivo?: string }>;

export interface VariantesDelProductoProps {
  productoId: string;
  /**
   * GUARDA EL PRODUCTO SI TODAVÍA NO EXISTE.
   *
   * Un grupo apunta al producto por clave foránea: sin la fila del producto, el
   * servidor lo rechaza y termina en el buzón. Antes la pantalla decía "guardá
   * el producto primero" y dejaba a la persona resolviendo una restricción de
   * base de datos. Ahora se guarda solo, y lo único que puede faltar —el
   * nombre, el precio— se dice con esas palabras.
   */
  asegurarGuardado: Asegurar;
}

export function VariantesDelProducto({
  productoId,
  asegurarGuardado
}: VariantesDelProductoProps) {
  const grupos = useConsulta('gruposDeVariantes', grupoDeVariantesSchema);
  const variantes = useConsulta('variantes', varianteSchema);
  const [aviso, setAviso] = useState('');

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

  return (
    <EditorDeVariantes
      productoId={productoId}
      grupos={grupos.filas}
      variantes={variantes.filas}
      aviso={aviso}
      /*
       * TODA ESCRITURA PASA POR ACÁ: primero se asegura que el producto exista,
       * y recién después se escribe. Es el único lugar donde vive esa regla.
       */
      alHacer={async (operacion) => {
        setAviso('');
        const listo = await asegurarGuardado();
        if (!listo.ok) {
          setAviso(listo.motivo ?? 'Falta algo en el producto.');
          return false;
        }
        const r = await escribir(operacion);
        if (!r.ok) setAviso(r.motivo);
        return r.ok;
      }}
    />
  );
}
