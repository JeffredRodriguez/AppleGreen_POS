import { useEffect, useRef, useState } from 'react';
import { Boton, Estado } from '@agk/ui-glass';
import {
  CALIDAD_INICIAL,
  LADO,
  OBJETIVO_BYTES,
  areaDeOrigen,
  arrastreEnElOrigen,
  encuadreInicial,
  siguienteCalidad
} from './recorte.js';

/**
 * ELEGIR LA PARTE DE LA FOTO QUE SE VE.
 *
 * Lo que se sube es SIEMPRE un cuadrado de 512, en webp. Las dos decisiones
 * tienen la misma razon: las fotos de un menu llegan de un telefono, cada una
 * con su proporcion y sus tres megas, y una cuadricula donde cada tarjeta
 * recorta distinto se ve descuidada aunque las fotos sean buenas.
 *
 * La conversion pasa ACA, en el renderer, y no en el proceso principal: el
 * canvas del navegador ya sabe decodificar jpeg y heic y encodar webp, y
 * hacerlo en el main significaria meter una libreria de imagenes al
 * instalador. Lo que cruza el IPC son los ~30 KB del resultado.
 *
 * La cuenta del encuadre esta en `recorte.ts` y se prueba aparte: aca solo
 * queda el gesto.
 */

/** El original que se acepta. Una foto de telefono ronda los 3-8 MB. */
const MAXIMO_ORIGINAL = 20 * 1024 * 1024;

/** El lado del cuadro en pantalla. Suficiente para ver que se esta recortando. */
const VISTA = 320;

export interface RecorteDeFotoProps {
  archivo: File;
  alListo: (bytes: Uint8Array) => void;
  alCancelar: () => void;
}

export function RecorteDeFoto({ archivo, alListo, alCancelar }: RecorteDeFotoProps) {
  const lienzo = useRef<HTMLCanvasElement | null>(null);
  const imagen = useRef<HTMLImageElement | null>(null);
  const arrastrando = useRef<{ x: number; y: number } | null>(null);

  const [zoom, setZoom] = useState(1);
  const [origen, setOrigen] = useState({ x: 0, y: 0 });
  const [tamano, setTamano] = useState<{ ancho: number; alto: number } | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  // --- Cargar el archivo ---------------------------------------------------
  useEffect(() => {
    if (archivo.size > MAXIMO_ORIGINAL) {
      setError('Esa foto pesa demasiado. Sacale una más liviana o reducila antes.');
      return undefined;
    }

    const direccion = URL.createObjectURL(archivo);
    const img = new Image();
    let vivo = true;

    img.onload = () => {
      if (!vivo) return;
      imagen.current = img;
      setTamano({ ancho: img.naturalWidth, alto: img.naturalHeight });
      const inicial = encuadreInicial(img.naturalWidth, img.naturalHeight);
      setOrigen({ x: inicial.x, y: inicial.y });
      setZoom(1);
      setError('');
    };
    img.onerror = () => {
      if (vivo) setError('No se pudo abrir ese archivo como imagen.');
    };
    img.src = direccion;

    return () => {
      vivo = false;
      // Sin esto, cargar diez fotos seguidas deja diez blobs vivos hasta que
      // se recargue la ventana.
      URL.revokeObjectURL(direccion);
    };
  }, [archivo]);

  // --- Pintar la vista previa ---------------------------------------------
  useEffect(() => {
    const canvas = lienzo.current;
    const img = imagen.current;
    if (canvas === null || img === null || tamano === null) return;

    const pincel = canvas.getContext('2d');
    if (pincel === null) return;

    const area = areaDeOrigen(tamano.ancho, tamano.alto, zoom, origen.x, origen.y);
    pincel.clearRect(0, 0, VISTA, VISTA);
    pincel.drawImage(img, area.x, area.y, area.lado, area.lado, 0, 0, VISTA, VISTA);
  }, [zoom, origen, tamano]);

  const area =
    tamano === null ? null : areaDeOrigen(tamano.ancho, tamano.alto, zoom, origen.x, origen.y);

  const mover = (dx: number, dy: number): void => {
    if (area === null) return;
    setOrigen((antes) => ({
      x: antes.x + arrastreEnElOrigen(dx, area.lado, VISTA),
      y: antes.y + arrastreEnElOrigen(dy, area.lado, VISTA)
    }));
  };

  const encodar = (lienzo: HTMLCanvasElement, calidad: number): Promise<Blob | null> =>
    new Promise((listo) => lienzo.toBlob(listo, 'image/webp', calidad));

  const confirmar = (): void => {
    const img = imagen.current;
    if (img === null || tamano === null) return;

    setOcupado(true);
    const salida = document.createElement('canvas');
    salida.width = LADO;
    salida.height = LADO;
    const pincel = salida.getContext('2d');
    if (pincel === null) {
      setError('Esta computadora no pudo preparar la imagen.');
      setOcupado(false);
      return;
    }

    const recorte = areaDeOrigen(tamano.ancho, tamano.alto, zoom, origen.x, origen.y);
    pincel.drawImage(img, recorte.x, recorte.y, recorte.lado, recorte.lado, 0, 0, LADO, LADO);

    // SE BAJA LA CALIDAD HASTA QUE ENTRE EN EL OBJETIVO. Una sola pasada a
    // calidad fija no dice nada sobre el peso: una foto con mucho detalle sale
    // tres veces mas pesada que una con fondo liso, con el mismo tamaño. Y el
    // peso es lo que ocupa en el bucket y lo que cada PC baja.
    void (async () => {
      let calidad = CALIDAD_INICIAL;
      let blob = await encodar(salida, calidad);

      while (blob !== null) {
        const proxima = siguienteCalidad(calidad, blob.size);
        if (proxima === null) break;
        calidad = proxima;
        blob = await encodar(salida, calidad);
      }

      if (blob === null) {
        setError('No se pudo convertir la foto.');
        setOcupado(false);
        return;
      }

      if (blob.size > OBJETIVO_BYTES) {
        // Se sube igual: una foto pesada es mejor que ninguna, y el limite del
        // bucket son 2 MB. Queda en el log para saber si el objetivo esta mal
        // elegido.
        console.warn('[fotos] no bajo del objetivo:', blob.size, 'bytes con calidad', calidad);
      }

      const bytes = new Uint8Array(await blob.arrayBuffer());
      setOcupado(false);
      alListo(bytes);
    })();
  };

  return (
    <div className="recorte">
      {error === '' ? null : (
        <Estado forma="barra" tono="error">
          <span>{error}</span>
        </Estado>
      )}

      <div className="recorte-cuadro">
        <canvas
          ref={lienzo}
          width={VISTA}
          height={VISTA}
          className="recorte-lienzo"
          aria-label="Vista previa del recorte"
          onPointerDown={(evento) => {
            arrastrando.current = { x: evento.clientX, y: evento.clientY };
            evento.currentTarget.setPointerCapture(evento.pointerId);
          }}
          onPointerMove={(evento) => {
            const desde = arrastrando.current;
            if (desde === null) return;
            mover(evento.clientX - desde.x, evento.clientY - desde.y);
            arrastrando.current = { x: evento.clientX, y: evento.clientY };
          }}
          onPointerUp={() => {
            arrastrando.current = null;
          }}
        />
      </div>

      <label className="recorte-zoom">
        <span>Acercar</span>
        <input
          type="range"
          min={1}
          max={4}
          step={0.05}
          value={zoom}
          onChange={(evento) => setZoom(Number(evento.target.value))}
        />
      </label>

      <p className="recorte-ayuda">
        Arrastrá la foto para elegir qué parte se ve. Se guarda cuadrada, de {LADO} píxeles y
        comprimida para que ocupe poco.
      </p>

      <div className="recorte-acciones">
        <Boton variante="fantasma" onClick={alCancelar}>
          Cancelar
        </Boton>
        <Boton variante="acento" onClick={confirmar} disabled={tamano === null || ocupado}>
          {ocupado ? 'Preparando…' : 'Usar esta foto'}
        </Boton>
      </div>
    </div>
  );
}
