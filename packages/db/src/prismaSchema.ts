/**
 * LEER EL SCHEMA DE PRISMA COMO DATO.
 *
 * El chequeo de paridad necesita los dos lados en la misma forma. Un lado es
 * `COLUMNAS` de appSchema.ts, que ya es un objeto. El otro es un archivo .prisma,
 * y esto lo convierte.
 *
 * Se lee el ARCHIVO y no la base de datos a proposito: la paridad tiene que
 * poder comprobarse en CI, en una maquina sin Postgres y sin credenciales. Una
 * verificacion que necesita la nube se salta el dia que la nube esta lenta.
 */

export interface ColumnaPostgres {
  /** El nombre real de la columna, ya resuelto el @map. */
  nombre: string;
  /** El tipo de Prisma: String, Int, Boolean, DateTime, Json, o un enum. */
  tipo: string;
  /** El tipo nativo del @db.X, si lo lleva. */
  nativo?: string;
  opcional: boolean;
  esArreglo: boolean;
}

export interface TablaPostgres {
  /** El nombre del modelo. */
  modelo: string;
  /** El nombre real de la tabla, ya resuelto el @@map. */
  nombre: string;
  columnas: ColumnaPostgres[];
}

const BLOQUE_MODELO = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
const BLOQUE_ENUM = /^enum\s+(\w+)\s*\{/gm;

/** Los tipos escalares que trae Prisma. Todo lo demas es un enum o una relacion. */
const ESCALARES = new Set([
  'String',
  'Int',
  'BigInt',
  'Float',
  'Decimal',
  'Boolean',
  'DateTime',
  'Json',
  'Bytes'
]);

const sinComentarios = (t: string): string =>
  t
    .replace(/^\s*\/\/\/[^\n]*$/gm, '')
    .replace(/^\s*\/\/[^\n]*$/gm, '');

export function leerSchemaPrisma(texto: string): TablaPostgres[] {
  const enums = new Set([...texto.matchAll(BLOQUE_ENUM)].map((m) => m[1] as string));
  const limpio = sinComentarios(texto);
  const tablas: TablaPostgres[] = [];

  for (const bloque of limpio.matchAll(BLOQUE_MODELO)) {
    const modelo = bloque[1] as string;
    const cuerpo = bloque[2] as string;

    const mapaTabla = /@@map\("([^"]+)"\)/.exec(cuerpo);
    const columnas: ColumnaPostgres[] = [];

    for (const linea of cuerpo.split('\n')) {
      const l = linea.trim();
      // Los atributos de bloque (@@index, @@map, @@unique) no son columnas.
      if (l === '' || l.startsWith('@@')) continue;

      const campo = /^(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/.exec(l);
      if (campo === null) continue;

      const [, nombreCampo, tipo, arreglo, opcional, resto] = campo as unknown as [
        string,
        string,
        string,
        string | undefined,
        string | undefined,
        string
      ];

      // Una relacion no es una columna: la columna es su clave foranea, que se
      // declara aparte. Se reconocen porque su tipo no es escalar ni enum.
      if (!ESCALARES.has(tipo) && !enums.has(tipo)) continue;
      // Y un campo escalar con @relation tampoco existe como columna propia.
      if (resto.includes('@relation')) continue;

      const mapaColumna = /@map\("([^"]+)"\)/.exec(resto);
      const nativo = /@db\.(\w+)/.exec(resto);

      columnas.push({
        nombre: mapaColumna?.[1] ?? nombreCampo,
        tipo,
        ...(nativo === null ? {} : { nativo: nativo[1] as string }),
        opcional: opcional === '?',
        esArreglo: arreglo === '[]'
      });
    }

    tablas.push({ modelo, nombre: mapaTabla?.[1] ?? modelo, columnas });
  }

  return tablas;
}
