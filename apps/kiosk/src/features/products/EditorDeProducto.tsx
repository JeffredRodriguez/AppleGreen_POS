import { useRef, useState } from 'react';
import { Boton, Campo, Estado, Panel } from '@agk/ui-glass';
import { formatearColones, productoSchema } from '@agk/core';
import type { Categoria, Producto } from '@agk/core';
import { escribir, subirFoto, urlDeFoto } from '../../shared/datos/index.js';
import { RecorteDeFoto } from './RecorteDeFoto.js';
import { VariantesDelProducto } from './VariantesDelProducto.js';
import { precioDesdeTexto } from './catalogo.js';

/**
 * EL FORMULARIO DE UN PRODUCTO.
 *
 * Ocupa el area de contenido entera en vez de abrirse como modal, y es a
 * proposito: un modal necesita cristal para separarse del fondo, y el cristal
 * es del cromo (DESIGN_RULES). Ademas, en una pantalla de mostrador un
 * formulario de cinco campos no gana nada por flotar.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LA FOTO SE SUBE ANTES DE GUARDAR EL PRODUCTO, y no al reves.
 *
 * Al reves —guardar la fila y despues subir— una subida que falla deja un
 * producto apuntando a una foto que no existe, y eso se ve en la pantalla de
 * todas las PC. En este orden, lo peor que puede quedar es un objeto sin dueño
 * en el bucket, que no se ve en ninguna parte.
 *
 * Y por eso la foto NECESITA INTERNET mientras que el producto no. Se dice con
 * esas palabras cuando pasa, en vez de fallar sin explicacion: el producto se
 * crea igual y la foto se le pone despues.
 * ────────────────────────────────────────────────────────────────────────────
 */

export interface EditorDeProductoProps {
  producto: Producto;
  /** Si es uno recien creado: cambia el titulo y el texto del boton. */
  esNuevo: boolean;
  categorias: readonly Categoria[];
  alTerminar: () => void;
}

export function EditorDeProducto({
  producto,
  esNuevo,
  categorias,
  alTerminar
}: EditorDeProductoProps) {
  const [nombre, setNombre] = useState(producto.nombre);
  const [precio, setPrecio] = useState(producto.precio === 0 ? '' : String(producto.precio));
  const [categoriaId, setCategoriaId] = useState(producto.categoriaId);
  const [foto, setFoto] = useState(producto.foto);
  const [disponible, setDisponible] = useState(producto.disponible);

  const [porRecortar, setPorRecortar] = useState<File | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const selector = useRef<HTMLInputElement | null>(null);

  // Una foto que esta en la columna pero todavia no bajo a esta PC se dibuja
  // como el hueco de "sin foto", no como el icono de imagen rota: lo cierto es
  // "todavia no llego", no "algo se rompio".
  const [sinBajar, setSinBajar] = useState(false);

  const colones = precioDesdeTexto(precio);
  const direccion = sinBajar ? null : urlDeFoto(foto);

  const guardar = (): void => {
    const leido = productoSchema.safeParse({
      ...producto,
      nombre,
      precio: colones ?? -1,
      categoriaId,
      foto,
      disponible
    });

    if (!leido.success) {
      // El primer problema y no los cinco: la persona arregla uno por vez, y
      // una lista de errores arriba del formulario no dice cual campo es.
      setError(leido.error.issues[0]?.message ?? 'Falta algo en el formulario.');
      return;
    }

    setGuardando(true);
    setError('');
    void escribir({ nombre: 'guardarProducto', producto: leido.data }).then((r) => {
      setGuardando(false);
      if (r.ok) alTerminar();
      else setError(r.motivo);
    });
  };

  const recibirRecorte = (bytes: Uint8Array): void => {
    setPorRecortar(null);
    setSubiendo(true);
    setError('');
    void subirFoto(bytes).then((r) => {
      setSubiendo(false);
      if (r.ok) {
        setFoto(r.llave);
        // La foto nueva SI esta en el disco —el main la deja bajada al
        // subirla—, asi que se vuelve a intentar dibujarla.
        setSinBajar(false);
      } else setError(r.motivo);
    });
  };

  if (porRecortar !== null) {
    return (
      <div className="editor">
        <h1>Recortar la foto</h1>
        <Panel>
          <RecorteDeFoto
            archivo={porRecortar}
            alListo={recibirRecorte}
            alCancelar={() => setPorRecortar(null)}
          />
        </Panel>
      </div>
    );
  }

  return (
    <div className="editor">
      <h1>{esNuevo ? 'Producto nuevo' : producto.nombre}</h1>

      {error === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{error}</span>
        </Estado>
      )}

      <Panel>
        <div className="editor-cuerpo">
          {/* --- La foto ------------------------------------------------- */}
          <div className="editor-foto">
            {direccion === null ? (
              <div className="editor-foto-hueca">
                <span>Sin foto</span>
              </div>
            ) : (
              <img
                src={direccion}
                alt=""
                className="editor-foto-imagen"
                onError={() => setSinBajar(true)}
              />
            )}

            <input
              ref={selector}
              type="file"
              accept="image/*"
              className="editor-archivo"
              onChange={(evento) => {
                const elegido = evento.target.files?.[0];
                if (elegido !== undefined) setPorRecortar(elegido);
                // Se limpia para que elegir DOS VECES el mismo archivo vuelva
                // a disparar el evento: sin esto, cancelar y reintentar con la
                // misma foto no hace nada.
                evento.target.value = '';
              }}
            />
            <Boton
              variante="normal"
              ancho="completo"
              disabled={subiendo}
              onClick={() => selector.current?.click()}
            >
              {subiendo ? 'Subiendo…' : direccion === null ? 'Poner una foto' : 'Cambiar la foto'}
            </Boton>
            {foto === null ? null : (
              <Boton variante="fantasma" ancho="completo" onClick={() => setFoto(null)}>
                Quitar la foto
              </Boton>
            )}
          </div>

          {/* --- Los datos ------------------------------------------------ */}
          <div className="editor-campos">
            <Campo
              etiqueta="Nombre"
              value={nombre}
              autoFocus
              maxLength={80}
              onChange={(evento) => setNombre(evento.target.value)}
            />

            <Campo
              etiqueta="Precio en colones"
              value={precio}
              inputMode="numeric"
              onChange={(evento) => setPrecio(evento.target.value)}
            />
            {/* Lo que se va a guardar, formateado. En un campo de dinero, ver
                el numero final evita el error de un cero de mas. */}
            <p className="editor-eco">
              {colones === null ? 'Escribí el precio' : `Se guarda ${formatearColones(colones)}`}
            </p>

            <label className="editor-select">
              <span>Categoría</span>
              <select
                value={categoriaId}
                onChange={(evento) => setCategoriaId(evento.target.value)}
              >
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </label>

            <label className="editor-interruptor">
              <input
                type="checkbox"
                checked={disponible}
                onChange={(evento) => setDisponible(evento.target.checked)}
              />
              <span>Hay para vender hoy</span>
            </label>
          </div>
        </div>
      </Panel>

      {/* Las variantes se guardan SOLAS, con su propio boton, y no con el
          formulario de arriba: son filas de otras dos tablas, y meterlas en el
          mismo "Guardar los cambios" haria que cancelar el producto tuviera
          que deshacer escrituras que ya se encolaron. */}
      <VariantesDelProducto productoId={producto.id} guardado={!esNuevo} />

      <div className="editor-acciones">
        <Boton variante="fantasma" onClick={alTerminar}>
          Cancelar
        </Boton>
        <Boton variante="acento" onClick={guardar} disabled={guardando || subiendo}>
          {guardando ? 'Guardando…' : esNuevo ? 'Crear el producto' : 'Guardar los cambios'}
        </Boton>
      </div>
    </div>
  );
}
