/**
 * EL HASH DEL PIN.
 *
 * PBKDF2-HMAC-SHA256 sobre Web Crypto, y la razon es de empaquetado, no de
 * gusto: EL MISMO HASH TIENE QUE CALCULARSE EN TRES LADOS.
 *
 *   - Deno, en la edge function `auth-pin`.
 *   - Node, en el proceso principal de Electron, para el login SIN RED (5.8).
 *   - Y en cualquier prueba, sin montar nada.
 *
 * bcrypt y argon2 son mejores algoritmos para esto, pero los dos llegan como
 * binario nativo, y §5.4 ya decidio que no se empaquetan binarios nativos en
 * Electron si se puede evitar. `crypto.subtle` viene en los tres entornos, sin
 * instalar nada y sin un .node que firmar en el instalador.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LO QUE ESTE HASH NO PROTEGE, dicho claro para que nadie se confie:
 *
 * Los hashes BAJAN A LA PC del negocio — sin ellos no hay login sin red, y un
 * POS que no deja entrar durante un corte no sirve. Un PIN son 10^6
 * combinaciones. Quien se lleve la PC y saque el archivo SQLite puede probarlas
 * todas offline; las iteraciones encarecen eso, no lo impiden.
 *
 * Entonces el PIN protege contra el companero de turno que mira de reojo, no
 * contra alguien que se roba la maquina. Para ese caso lo que hay es el rastro
 * —quien hizo cada cosa, y cuando— y el respaldo nocturno (5.18).
 * ────────────────────────────────────────────────────────────────────────────
 */

/**
 * 600.000, que es lo que recomienda OWASP para PBKDF2-SHA256. Se guarda DENTRO
 * del hash, no aca: subir el numero mañana no puede invalidar los PIN de ayer,
 * porque cada hash dice con cuantas iteraciones se hizo.
 */
export const ITERACIONES_PBKDF2 = 600_000;

/**
 * `Uint8Array<ArrayBuffer>` y no `Uint8Array` a secas: desde TS 5.7 el tipo
 * lleva parametro, y un `Uint8Array<ArrayBufferLike>` no entra donde WebCrypto
 * pide un BufferSource. Nombrarlo una vez evita repetir el detalle en cada firma.
 */
type Bytes = Uint8Array<ArrayBuffer>;

const LARGO_SAL = 16;
const LARGO_CLAVE = 32;
const ALGORITMO = 'pbkdf2-sha256';

const aBase64 = (bytes: Bytes): string =>
  btoa(String.fromCharCode(...bytes));

const desdeBase64 = (texto: string): Bytes =>
  Uint8Array.from(atob(texto), (c) => c.charCodeAt(0));

async function derivar(pin: string, sal: Bytes, iteraciones: number): Promise<Bytes> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: sal, iterations: iteraciones, hash: 'SHA-256' },
    material,
    LARGO_CLAVE * 8
  );
  return new Uint8Array(bits);
}

/**
 * El formato es `pbkdf2-sha256$<iteraciones>$<sal>$<clave>`, con sal y clave en
 * base64. Autodescriptivo a proposito: el dia que se cambie de algoritmo o se
 * suban las iteraciones, los hashes viejos siguen verificandose porque cada uno
 * lleva sus propios parametros.
 */
export async function hashDePin(
  pin: string,
  sal?: Bytes,
  iteraciones: number = ITERACIONES_PBKDF2
): Promise<string> {
  const salReal = sal ?? crypto.getRandomValues(new Uint8Array(LARGO_SAL));
  const clave = await derivar(pin, salReal, iteraciones);
  return `${ALGORITMO}$${iteraciones}$${aBase64(salReal)}$${aBase64(clave)}`;
}

/**
 * Comparacion en tiempo constante.
 *
 * No es paranoia de manual: `===` sobre cadenas corta en el primer byte
 * distinto, y ese tiempo distinto es medible. Aca se recorre siempre entero.
 */
function igualesEnTiempoConstante(a: Bytes, b: Bytes): boolean {
  if (a.length !== b.length) return false;
  let diferencia = 0;
  for (let i = 0; i < a.length; i++) diferencia |= (a[i] as number) ^ (b[i] as number);
  return diferencia === 0;
}

/** Si el PIN corresponde a ese hash almacenado. */
export async function pinCoincide(pin: string, almacenado: string): Promise<boolean> {
  const partes = almacenado.split('$');
  if (partes.length !== 4) return false;

  const [algoritmo, iteraciones, sal, clave] = partes as [string, string, string, string];
  if (algoritmo !== ALGORITMO) return false;

  const vueltas = Number(iteraciones);
  if (!Number.isInteger(vueltas) || vueltas < 1) return false;

  try {
    const calculada = await derivar(pin, desdeBase64(sal), vueltas);
    return igualesEnTiempoConstante(calculada, desdeBase64(clave));
  } catch {
    // Un hash corrupto no deja entrar, y tampoco tumba el login.
    return false;
  }
}

/**
 * QUIEN de estos empleados tiene ese PIN, o null.
 *
 * Es la operacion central del login: la pantalla manda seis digitos y sin
 * nombre, asi que hay que probar contra cada empleado. Con dos o tres personas
 * eso es trivial; si el negocio creciera a cientos, esta es la funcion que
 * habria que repensar — y estaria escrito aca, no descubierto en produccion.
 *
 * NO CORTA AL PRIMER ACIERTO. Recorre siempre la lista entera para no filtrar
 * por tiempo en que posicion estaba la persona.
 */
export async function quienTienePin<T extends { pinHash: string }>(
  pin: string,
  empleados: readonly T[]
): Promise<T | null> {
  let encontrado: T | null = null;
  for (const empleado of empleados) {
    if (await pinCoincide(pin, empleado.pinHash)) {
      encontrado ??= empleado;
    }
  }
  return encontrado;
}

/**
 * Si el PIN ya lo usa alguien. Lo llama Ajustes ANTES de dar de alta.
 *
 * Existe porque la base NO PUEDE imponerlo: con sal por empleado, el mismo PIN
 * produce hashes distintos, asi que un indice unico sobre pin_hash no detecta
 * nada. Por eso el README 5.8 se lo encarga a Ajustes — y esto es Ajustes
 * cumpliendo, no una comodidad.
 */
export async function pinYaEstaEnUso(
  pin: string,
  hashesExistentes: readonly string[]
): Promise<boolean> {
  const empleados = hashesExistentes.map((pinHash) => ({ pinHash }));
  return (await quienTienePin(pin, empleados)) !== null;
}
