import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Boton, Campo, Estado, Panel } from '@agk/ui-glass';
import { formatearColones, productoSchema } from '@agk/core';
import type { Categoria, Producto } from '@agk/core';
import { escribir, subirFoto, urlDeFoto } from '../../shared/datos/index.js';
import { RecorteDeFoto } from './RecorteDeFoto.js';
import { Selector } from './Selector.js';
import { VariantesDelProducto } from './VariantesDelProducto.js';
import { IconoFoto } from './iconos.js';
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
  /**
   * QUIEN DIBUJA LOS TAMAÑOS. Por defecto los pide a la replica; el banco pasa
   * el editor puro con datos de muestra, que es la unica forma de mirar esta
   * parte de la pantalla sin levantar Electron.
   */
  variantes?: ReactNode;
}

export function EditorDeProducto({
  producto,
  esNuevo,
  categorias,
  alTerminar,
  variantes
}: EditorDeProductoProps) {
  const [nombre, setNombre] = useState(producto.nombre);
  const [precio, setPrecio] = useState(producto.precio === 0 ? '' : String(producto.precio));
  const [categoriaId, setCategoriaId] = useState(producto.categoriaId);
  const [foto, setFoto] = useState(producto.foto);
  const [disponible, setDisponible] = useState(producto.disponible);

  /**
   * SI LA FILA DEL PRODUCTO YA EXISTE.
   *
   * Empieza en `!esNuevo` y se prende en cuanto se guarda. Lo necesitan los
   * tamaños: un grupo apunta al producto por clave foránea, así que antes de
   * escribir uno hay que asegurarse de que el producto esté. Ver
   * `asegurarGuardado`.
   */
  const [yaExiste, setYaExiste] = useState(!esNuevo);
  /**
   * SI YA SE INTENTO GUARDAR.
   *
   * Los errores por campo no se muestran antes: un formulario que abre en rojo
   * regaña a alguien que todavia no hizo nada. Aparecen al primer intento y
   * desde ahi se corrigen en vivo.
   */
  const [intentado, setIntentado] = useState(false);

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

  /*
   * LO QUE FALTA, POR CAMPO Y EN ESPAÑOL.
   *
   * Antes esto salia del schema de Zod y llegaba a la pantalla como "Too
   * small: expected number to be >=0" — arriba del formulario, sin decir cual
   * campo. El schema sigue siendo el cinturon; el mensaje que lee una persona
   * se escribe aca, al lado del campo que hay que arreglar.
   */
  const problemaNombre = nombre.trim() === '' ? 'Escribí el nombre del producto.' : '';
  const problemaPrecio =
    precio.trim() === ''
      ? 'Escribí el precio.'
      : colones === null
        ? 'El precio va en números.'
        : '';
  const incompleto = problemaNombre !== '' || problemaPrecio !== '';

  /**
   * Escribe el producto y devuelve si se pudo. NO cierra el formulario: hay dos
   * motivos para guardar —el botón de abajo, y necesitar la fila para colgarle
   * un tamaño— y solo el primero termina la edición.
   */
  const guardarAhora = async (): Promise<{ ok: boolean; motivo?: string }> => {
    setIntentado(true);
    if (incompleto) {
      // Los campos ya dicen QUE falta; acá solo hace falta la frase corta que
      // ve quien está mirando la parte de abajo de la pantalla.
      return { ok: false, motivo: 'Completá el nombre y el precio del producto.' };
    }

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
      const motivo = leido.error.issues[0]?.message ?? 'Falta algo en el formulario.';
      setError(motivo);
      return { ok: false, motivo };
    }

    setGuardando(true);
    setError('');
    const r = await escribir({ nombre: 'guardarProducto', producto: leido.data });
    setGuardando(false);
    if (r.ok) {
      setYaExiste(true);
      return { ok: true };
    }
    setError(r.motivo);
    return { ok: false, motivo: r.motivo };
  };

  const guardar = (): void => {
    void guardarAhora().then((r) => {
      if (r.ok) alTerminar();
    });
  };

  /**
   * LO QUE LOS TAMAÑOS NECESITAN ANTES DE ESCRIBIR.
   *
   * Un grupo apunta al producto por clave foránea: sin la fila, el servidor lo
   * rechaza y termina en el buzón. Antes la pantalla pedía "guardá el producto
   * primero", que es hacerle resolver a la persona una restricción de base de
   * datos. Ahora se guarda solo, y lo único que puede faltar —el nombre, el
   * precio— se dice con esas palabras.
   */
  const asegurarGuardado = async (): Promise<{ ok: boolean; motivo?: string }> => {
    if (yaExiste) return { ok: true };
    return guardarAhora();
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
              /* El cuadro punteado solo decía "Sin foto" y se leía como una
                 imagen que no cargó. Con el dibujo adentro se lee como lo que
                 es: el sitio de una foto, todavía vacío. */
              <div className="editor-foto-hueca">
                <span className="editor-foto-dibujo">
                  <IconoFoto />
                </span>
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
              {...(intentado && problemaNombre !== '' ? { error: problemaNombre } : {})}
              onChange={(evento) => setNombre(evento.target.value)}
            />

            {/* EL CAMPO NO DEJA ESCRIBIR UNA LETRA. Validar despues y regañar
                es peor que no dejar teclearla: el punto se acepta porque en
                Costa Rica "1.500" son mil quinientos colones. */}
            <Campo
              etiqueta="Precio en colones"
              value={precio}
              inputMode="numeric"
              {...(intentado && problemaPrecio !== '' ? { error: problemaPrecio } : {})}
              onChange={(evento) => setPrecio(evento.target.value.replace(/[^\d.]/g, ''))}
            />
            {/* Lo que se va a guardar, formateado. En un campo de dinero, ver
                el numero final evita el error de un cero de mas. */}
            <p className="editor-eco" data-listo={colones === null ? 'no' : 'si'}>
              {colones === null ? 'Escribí el precio' : `Se guarda ${formatearColones(colones)}`}
            </p>

            <Selector
              etiqueta="Categoría"
              value={categoriaId}
              opciones={categorias.map((c) => ({ valor: c.id, texto: c.nombre }))}
              onChange={setCategoriaId}
            />

            {/* "Hay para vender hoy" es una decisión, no un renglón de texto
                con una casilla al lado: va en su propia caja, y la caja cambia
                de estado con ella. */}
            <label className="editor-interruptor" data-puesto={disponible ? 'si' : 'no'}>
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
      {variantes ?? (
        <VariantesDelProducto productoId={producto.id} asegurarGuardado={asegurarGuardado} />
      )}

      <div className="editor-acciones">
        <Boton variante="fantasma" onClick={alTerminar}>
          Cancelar
        </Boton>
        <Boton variante="acento" onClick={guardar} disabled={guardando || subiendo}>
          {guardando ? 'Guardando…' : yaExiste ? 'Guardar los cambios' : 'Crear el producto'}
        </Boton>
      </div>
    </div>
  );
}
