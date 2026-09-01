/**
 * EL RECORTE, sin canvas y sin React.
 *
 * README 8 (F3) pide "subida y RECORTE de imagenes". Lo que se recorta es
 * siempre un cuadrado: las tarjetas del catalogo son cuadradas, y dejar que
 * cada foto traiga su propia proporcion es lo que produce una cuadricula
 * desalineada con una foto panoramica en el medio.
 *
 * La cuenta vive aparte del componente porque es donde estan los errores de
 * verdad —una foto corrida, una franja vacia en el borde— y porque asi se
 * prueba con un `expect` en vez de mirando la pantalla (TESTING capa 4).
 */

/**
 * El lado del cuadrado que se sube, en pixeles.
 *
 * 512 alcanza para una tarjeta de catalogo en una pantalla de mostrador y para
 * la misma tarjeta al doble de densidad. Mas grande solo engorda la descarga
 * de cada PC: son ~30 KB en webp contra los ~120 KB de 1024.
 */
export const LADO = 512;

/** Calidad del webp. 0.82 es donde el archivo deja de bajar y se empieza a ver. */
export const CALIDAD = 0.82;

const acotar = (valor: number, minimo: number, maximo: number): number =>
  Math.min(Math.max(valor, minimo), Math.max(minimo, maximo));

/**
 * El zoom mas chico que todavia LLENA el cuadrado.
 *
 * Se calcula con el lado corto: si se usara el largo, una foto apaisada
 * entraria entera y dejaria dos franjas vacias arriba y abajo. Nadie quiere
 * elegir eso, asi que no se ofrece.
 */
export function escalaMinima(ancho: number, alto: number, lado: number = LADO): number {
  if (ancho <= 0 || alto <= 0) return 1;
  return lado / Math.min(ancho, alto);
}

export interface AreaDeOrigen {
  x: number;
  y: number;
  lado: number;
}

/**
 * Que pedazo del original entra en el cuadrado.
 *
 * `zoom` es un multiplicador sobre la escala minima: 1 es "la foto llena el
 * cuadro justo", 2 es "se ve la mitad de cerca". Nunca menos de 1, y por eso
 * el resultado NUNCA tiene un borde vacio — que es el bug que hace que una
 * tarjeta muestre una franja del fondo.
 *
 * `x` e `y` son el desplazamiento en pixeles DEL ORIGINAL, y se acotan aca. Un
 * componente que los acote por su cuenta los acota distinto en cada gesto.
 */
export function areaDeOrigen(
  ancho: number,
  alto: number,
  zoom: number,
  x: number,
  y: number,
  lado: number = LADO
): AreaDeOrigen {
  const escala = escalaMinima(ancho, alto, lado) * Math.max(1, zoom);
  const visible = Math.min(lado / escala, Math.min(ancho, alto));

  return {
    x: acotar(x, 0, ancho - visible),
    y: acotar(y, 0, alto - visible),
    lado: visible
  };
}

/**
 * Donde arranca el encuadre: el centro de la foto.
 *
 * Es lo que alguien espera al elegir un archivo, y ademas es lo que hace que
 * la mayoria de las fotos no necesiten ningun ajuste — el plato suele estar en
 * el medio.
 *
 * No recibe `lado`: el encuadre inicial se mide en pixeles DEL ORIGINAL, y
 * cuantos pixeles tenga el cuadrado de salida no cambia donde empieza.
 */
export function encuadreInicial(ancho: number, alto: number): AreaDeOrigen {
  const visible = Math.min(ancho, alto);
  return {
    x: (ancho - visible) / 2,
    y: (alto - visible) / 2,
    lado: visible
  };
}

/**
 * Cuanto hay que mover el origen para que el gesto se sienta 1:1.
 *
 * Al arrastrar, el dedo recorre pixeles DE PANTALLA y la foto se mueve en
 * pixeles DEL ORIGINAL. Sin esta conversion, arrastrar una foto grande se
 * siente pegajoso y una chica se dispara.
 */
export function arrastreEnElOrigen(
  pixelesDePantalla: number,
  ladoVisible: number,
  ladoEnPantalla: number
): number {
  if (ladoEnPantalla <= 0) return 0;
  return (-pixelesDePantalla * ladoVisible) / ladoEnPantalla;
}
