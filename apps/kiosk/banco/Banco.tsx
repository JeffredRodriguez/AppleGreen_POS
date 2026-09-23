import { useEffect, useState } from 'react';
import {
  Boton,
  PRESUPUESTO_BLUR,
  mensajeExceso,
  presupuestoBlur,
  reportarPresupuestoBlur
} from '@agk/ui-glass';
import { Conexion } from '../src/app/Conexion';
import { Fondo } from '../src/app/Fondo';
import { Identidad } from '../src/app/Identidad';
import { ITEMS_NAVEGACION } from '../src/app/itemsNavegacion';
import marca from '../src/app/marca.png';
import { ShellNotch, ShellSidebar } from '../src/app/shells';
import type { TipoShell } from '../src/app/shells';
import type { ViewId } from '../src/app/navigation';
import type { Sesion } from '../src/app/sesion';
import { Comparacion, Portada } from '../src/app/Ajustes';
import { seccionesQueVe } from '../src/app/puertas';
import type { LoQueSeSabe } from '../src/app/puertas';
import { PanelDelBuzon } from '../src/app/Buzon';
import { GestionDeEmpleados } from '../src/app/Empleados';
import {
  EditorDeCategoria,
  EditorDeProducto,
  EditorDePromocion,
  EditorDeVariantes,
  ListaDeCatalogo,
  ListaDePromociones,
  Papelera
} from '../src/features/products';
import { agruparLasCuentas } from '@agk/core';
import type { CuentaAbierta, Rango, Recorte } from '@agk/core';
import { Mostrador } from '../src/features/take-order';
import {
  EncabezadoDeOrdenes,
  LasCuentas,
  Recorrido,
  TableroDeOrdenes
} from '../src/features/orders';
import { Caja } from '../src/features/cash';
import { Recordatorios, laInsignia } from '../src/features/reminders';
import { AvisosDeRecordatorio } from '../src/app/AvisosDeRecordatorio';
import { Reportes } from '../src/features/reports';
import { Tablero } from '../src/features/dashboard';
import { Catalogo } from './Catalogo';
import { CortinaEjemplo } from './CortinaEjemplo';
import { LoginEjemplo } from './LoginEjemplo';
import { VistaEjemplo } from './VistaEjemplo';

// En ambito de modulo, no en un efecto: React corre los efectos de los HIJOS
// antes que los del padre, asi que un <Cristal> ya se conto y ya reporto a la
// consola antes de que el padre alcance a instalar nada. Aca se instala al
// importar, que es antes de que exista el primer componente.
reportarPresupuestoBlur(() => undefined);

type Eje = 'paleta' | 'cristal' | 'fondo' | 'densidad';

const EJES: { eje: Eje; titulo: string; valores: string[] }[] = [
  { eje: 'paleta', titulo: 'Paleta', valores: ['verde-noche', 'carbon'] },
  { eje: 'cristal', titulo: 'Cristal', valores: ['sutil', 'presente', 'solido'] },
  { eje: 'fondo', titulo: 'Fondo', valores: ['aurora', 'plano'] },
  { eje: 'densidad', titulo: 'Densidad', valores: ['mostrador', 'kiosko'] }
];

/* Largo a proposito: lo que revienta una barra no es 'Ana', es el nombre
   completo de alguien que se dio de alta escribiendolo entero. */
const SESION_DE_MUESTRA: Sesion = { nombre: 'María Fernanda Rojas', rol: 'owner', sinRed: false };

/**
 * Un informe que NO cuadra, que es el unico estado que vale la pena mirar: el
 * que cuadra son seis renglones iguales y no tiene nada que se pueda romper.
 * Con este se ve la fila marcada, las listas de ids y el aviso del cierre.
 */
/**
 * TRES RECHAZOS, Y LOS TRES SE ARREGLAN DISTINTO.
 *
 * El primero guardó su carga y se puede reenviar de un toque. El segundo es de
 * los viejos —anteriores a que el conector empezara a guardarla— y no se puede
 * reenviar de ninguna manera: o se rehace a mano o se descarta con el motivo
 * escrito. El tercero es de catálogo, que es el caso que se olvida cuando uno
 * piensa el buzón como «las ventas que no subieron».
 *
 * Los motivos son mensajes de Postgres de verdad, con su forma real: se dejan
 * enteros y sin traducir porque son lo único que le sirve a quien tenga que
 * arreglar la causa.
 */
const BUZON_DE_MUESTRA = [
  {
    id: 'aaaaaaaa-0000-7000-8000-000000000001',
    kind: 'rechazo:orders:PUT',
    targetId: '01a06ad5-c9b9-721c-8e33-c196e82430ae',
    motivo:
      'el servidor la rechazo con 400: {"code":"23514","message":"los pagos (5000) no suman el total (5950)"}',
    rpc: { funcion: 'create_order', payload: {} }
  },
  {
    id: 'aaaaaaaa-0000-7000-8000-000000000002',
    kind: 'rechazo:orders:PUT',
    targetId: '01a06ac0-efd3-73ff-9ffb-4a5c45b3c8d9',
    motivo:
      'el servidor la rechazo con 403: {"code":"42501","message":"la orden dice ser de otro empleado"}'
  },
  {
    id: 'aaaaaaaa-0000-7000-8000-000000000003',
    kind: 'rechazo:products:PATCH',
    targetId: '01a06aaa-90a7-758f-ba4b-f8acd98e0642',
    motivo: 'el servidor la rechazo con 409: duplicate key value violates unique constraint',
    rpc: { funcion: 'upsert_product', payload: {} }
  }
];

const INFORME_DE_MUESTRA = {
  dia: '2026-09-01',
  veredicto: 'no-cuadra' as const,
  ordenes: { local: 14, servidor: 13 },
  totales: { local: 187400, servidor: 177500 },
  pagos: { local: 16, servidor: 15 },
  faltanEnElServidor: ['4b66f215-6ad9-45a1-a39c-5537690c5e71'],
  faltanEnLocal: [],
  totalesDistintos: [
    { id: '26db6cdb-b231-4b3e-b517-2acc023c86d1', local: 9900, servidor: 9800 }
  ],
  enLaCola: 2,
  enElBuzon: 1,
  sinTurno: ['c4168ffa-fb58-4078-b930-ce44801ad87b'],
  cierreEsperando: {
    turnoId: 'df8070fc-b4ac-43ae-9c5d-2f9a45e650f3',
    faltan: ['4b66f215-6ad9-45a1-a39c-5537690c5e71'],
    desde: '2026-09-01T23:12:00.000Z'
  }
};

/**
 * UN CATALOGO CON TODOS LOS ESTADOS QUE VALEN LA PENA MIRAR.
 *
 * No es un menu bonito: es uno con un producto agotado, uno sin foto, una
 * categoria borrada y un producto huerfano. Un banco que muestra solo el caso
 * feliz no prueba nada — es la misma razon por la que el informe de arriba es
 * uno que NO cuadra.
 */
const BEBIDAS = 'aaaaaaaa-0000-7000-8000-000000000001';
const FUERTES = 'aaaaaaaa-0000-7000-8000-000000000002';

/* Doce categorías porque tres no prueban nada: lo que revienta la fila de
   pestañas es un menú de verdad, no dos ejemplos. */
const MAS_CATEGORIAS = [
  'Desayunos',
  'Casados',
  'Ensaladas',
  'Batidos naturales',
  'Refrescos',
  'Café y té',
  'Postres',
  'Para llevar',
  'Combos del día'
].map((nombre, i) => ({
  id: `aaaaaaaa-0000-7000-8000-00000000001${String(i)}`,
  nombre,
  orden: 10 + i,
  activa: true,
  eliminada: false
}));

const CATEGORIAS_DE_MUESTRA = [
  { id: BEBIDAS, nombre: 'Bebidas', orden: 1, activa: true, eliminada: false },
  { id: FUERTES, nombre: 'Platos fuertes', orden: 2, activa: true, eliminada: false },
  { id: 'aaaaaaaa-0000-7000-8000-000000000003', nombre: 'Temporada', orden: 3, activa: false, eliminada: true },
  ...MAS_CATEGORIAS
];

const PRODUCTOS_DE_MUESTRA = [
  { id: 'bbbbbbbb-0000-7000-8000-000000000001', categoriaId: BEBIDAS, nombre: 'Café con leche', precio: 1500, foto: 'products/bbbbbbbb-0000-7000-8000-000000000001.webp', disponible: true, activo: true, eliminado: false },
  { id: 'bbbbbbbb-0000-7000-8000-000000000002', categoriaId: BEBIDAS, nombre: 'Jugo de piña natural', precio: 1200, foto: null, disponible: false, activo: true, eliminado: false },
  { id: 'bbbbbbbb-0000-7000-8000-000000000003', categoriaId: FUERTES, nombre: 'Casado con pollo', precio: 4500, foto: null, disponible: true, activo: true, eliminado: false },
  { id: 'bbbbbbbb-0000-7000-8000-000000000004', categoriaId: FUERTES, nombre: 'Chifrijo del que ya no se hace', precio: 3800, foto: null, disponible: true, activo: false, eliminado: true },
  /* El huerfano: su categoria no esta en la lista de arriba. */
  { id: 'bbbbbbbb-0000-7000-8000-000000000005', categoriaId: 'cccccccc-0000-7000-8000-000000000009', nombre: 'Producto sin categoría', precio: 900, foto: null, disponible: true, activo: true, eliminado: false },
  /* EL CASO QUE SOLO SE VE EN LA PAPELERA: eliminado, y adentro de una
     categoria que TAMBIEN esta eliminada. Restaurarlo solo no lo devuelve al
     menu, y esa es la unica fila que lo dice. */
  { id: 'bbbbbbbb-0000-7000-8000-000000000006', categoriaId: 'aaaaaaaa-0000-7000-8000-000000000003', nombre: 'Tamal de temporada', precio: 2500, foto: null, disponible: true, activo: false, eliminado: true }
];

/* El café lleva tamaño (obligatorio) y agregados (hasta dos): es el producto
   que abre la eleccion de variantes. El casado no tiene ninguno y entra al
   carrito de un toque — los dos caminos, visibles uno al lado del otro. */
const CAFE = 'bbbbbbbb-0000-7000-8000-000000000001';
const G_TAM = 'dddddddd-0000-7000-8000-000000000001';
const G_EXTRA = 'dddddddd-0000-7000-8000-000000000002';

const GRUPOS_DE_MUESTRA = [
  { id: G_TAM, productoId: CAFE, nombre: 'Tamaño', min: 1, max: 1, eliminado: false },
  { id: G_EXTRA, productoId: CAFE, nombre: 'Agregados', min: 0, max: 2, eliminado: false }
];

const VARIANTES_DE_MUESTRA = [
  { id: 'eeeeeeee-0000-7000-8000-000000000001', grupoId: G_TAM, nombre: 'Pequeño', delta: -300, eliminado: false },
  { id: 'eeeeeeee-0000-7000-8000-000000000002', grupoId: G_TAM, nombre: 'Mediano', delta: 0, eliminado: false },
  { id: 'eeeeeeee-0000-7000-8000-000000000003', grupoId: G_TAM, nombre: 'Grande', delta: 500, eliminado: false },
  { id: 'eeeeeeee-0000-7000-8000-000000000004', grupoId: G_EXTRA, nombre: 'Leche de almendra', delta: 400, eliminado: false },
  { id: 'eeeeeeee-0000-7000-8000-000000000005', grupoId: G_EXTRA, nombre: 'Sin azúcar', delta: 0, eliminado: false }
];

/* LA CAJA CON UN TURNO QUE NO CUADRA, que es el unico estado que vale la pena
   mirar: el que cuadra son cuatro renglones iguales. Lleva las tres clases de
   movimiento —entrada, salida y la devolucion de una anulacion, que se marca
   aparte— y un cierre viejo con diferencia para la lista de la derecha. */
const TURNO_DE_MUESTRA = {
  id: 'ffffffff-1111-7000-8000-000000000001',
  abiertoEn: '2026-09-02T12:10:00.000Z',
  abiertoPor: 'ffffffff-2222-7000-8000-000000000001',
  apertura: 50000,
  desgloseDeApertura: [
    { valor: 10000, cantidad: 4 },
    { valor: 5000, cantidad: 2 }
  ],
  cerradoEn: null,
  cerradoPor: null,
  contado: null,
  esperado: null,
  desgloseDeCierre: [],
  ventasEnEfectivo: null,
  movimientos: null,
  diferencia: null
};

const MOVIMIENTOS_DE_MUESTRA = [
  {
    id: 'ffffffff-3333-7000-8000-000000000001',
    turnoId: TURNO_DE_MUESTRA.id,
    tipo: 'drop' as const,
    monto: -100000,
    motivo: 'Retiro a la bóveda',
    ordenId: null,
    creadoEn: '2026-09-02T17:40:00.000Z'
  },
  {
    id: 'ffffffff-3333-7000-8000-000000000002',
    turnoId: TURNO_DE_MUESTRA.id,
    tipo: 'payout' as const,
    monto: -1500,
    motivo: 'Devolución por anular la orden: Se cayó o se dañó',
    ordenId: 'ffffffff-0000-7000-8000-000000000005',
    creadoEn: '2026-09-02T16:05:00.000Z'
  },
  {
    id: 'ffffffff-3333-7000-8000-000000000003',
    turnoId: TURNO_DE_MUESTRA.id,
    tipo: 'add' as const,
    monto: 20000,
    motivo: 'Cambio para vuelto',
    ordenId: null,
    creadoEn: '2026-09-02T14:20:00.000Z'
  }
];

const CIERRES_DE_MUESTRA = [
  {
    ...TURNO_DE_MUESTRA,
    id: 'ffffffff-1111-7000-8000-000000000002',
    abiertoEn: '2026-09-01T12:00:00.000Z',
    cerradoEn: '2026-09-01T23:30:00.000Z',
    cerradoPor: 'ffffffff-2222-7000-8000-000000000001',
    contado: 186900,
    esperado: 187400,
    /* EL DESGLOSE SUMA EL MONTO, como lo exige el contrato. Un dato de muestra
       que se contradice hace dudar de la pantalla y no del dato. */
    desgloseDeCierre: [
      { valor: 10000, cantidad: 18 },
      { valor: 5000, cantidad: 1 },
      { valor: 1000, cantidad: 1 },
      { valor: 500, cantidad: 1 },
      { valor: 100, cantidad: 4 }
    ],
    ventasEnEfectivo: 137400,
    movimientos: 0,
    diferencia: -500
  },
  {
    /* EL QUE SE CERRO ESCRIBIENDO EL MONTO: sin desglose. Es la segunda
       pestaña, y el unico sitio donde se puede mirar lo que el detalle dice
       cuando no hay renglones que revisar. */
    ...TURNO_DE_MUESTRA,
    id: 'ffffffff-1111-7000-8000-000000000003',
    abiertoEn: '2026-08-31T12:00:00.000Z',
    cerradoEn: '2026-08-31T23:10:00.000Z',
    cerradoPor: 'ffffffff-2222-7000-8000-000000000002',
    contado: 142000,
    esperado: 142000,
    desgloseDeCierre: [],
    ventasEnEfectivo: 92000,
    movimientos: 0,
    diferencia: 0
  },
  {
    /* EL QUE TODAVIA NO SUBIO, y sin firma: es como se ven los turnos de antes
       de que la pantalla preguntara quien cerraba. El arqueo lo calcula el
       servidor, asi que hasta que suba no hay diferencia que mostrar — y un
       cero ahi se leeria como "cuadro". */
    ...TURNO_DE_MUESTRA,
    id: 'ffffffff-1111-7000-8000-000000000004',
    abiertoEn: '2026-08-30T12:00:00.000Z',
    cerradoEn: '2026-08-30T23:45:00.000Z',
    cerradoPor: null,
    contado: 98000,
    esperado: null,
    desgloseDeCierre: [{ valor: 10000, cantidad: 9 }, { valor: 2000, cantidad: 4 }],
    ventasEnEfectivo: null,
    movimientos: null,
    diferencia: null
  }
];

/** El banco no tiene replica: los nombres del rastro salen de acá. */
const QUIEN_DE_MUESTRA = (id: string): string =>
  id === 'ffffffff-2222-7000-8000-000000000002' ? 'Jafet Duarte' : 'María Fernanda Rojas';

/* LAS PROMOS, con los tres estados que la lista tiene que saber decir:
   apagada, encendida y corriendo, y encendida esperando su dia. */
const PROMOS_DE_MUESTRA = [
  {
    id: 'ffffffff-4444-7000-8000-000000000001',
    nombre: '2x1 en batidos',
    activa: true,
    dias: [] as number[],
    orden: 1,
    apilable: true,
    regla: {
      kind: 'buy_x_get_y' as const,
      productIds: [CAFE],
      buyQty: 2,
      freeQty: 1
    }
  },
  {
    id: 'ffffffff-4444-7000-8000-000000000002',
    nombre: 'Tardes de martes',
    activa: true,
    dias: [2],
    horaDesde: '14:00',
    horaHasta: '17:00',
    orden: 2,
    apilable: true,
    regla: {
      kind: 'percent_off' as const,
      scope: { on: 'order' as const },
      percent: 20
    }
  },
  {
    id: 'ffffffff-4444-7000-8000-000000000003',
    nombre: 'Combo del día',
    activa: false,
    dias: [] as number[],
    orden: 3,
    apilable: false,
    regla: {
      kind: 'combo_price' as const,
      productIds: [CAFE, 'bbbbbbbb-0000-7000-8000-000000000003'],
      price: 3500
    }
  },
  /*
   * LA PROMO ROTA: encendida, con fechas, y apuntando a un producto que se
   * elimino. No falla — no descuenta, callada— y es el unico caso donde la
   * lista tiene algo que avisar. Sin este dato de muestra el aviso no se puede
   * mirar en ninguna parte.
   */
  {
    id: 'ffffffff-4444-7000-8000-000000000004',
    nombre: 'Setiembre del chifrijo',
    activa: true,
    dias: [] as number[],
    desde: '2026-09-01T06:00:00.000Z',
    hasta: '2026-10-01T05:59:59.999Z',
    orden: 4,
    apilable: true,
    regla: {
      kind: 'percent_off' as const,
      scope: { on: 'products' as const, ids: ['bbbbbbbb-0000-7000-8000-000000000004'] },
      percent: 15
    }
  }
];

/* La misma promo, en la forma que come el evaluador: el 2x1 que el mostrador
   tiene que aplicar solo. Es lo unico que hace visible el renglon "auto" del
   carrito y el nombre de la promo en vez del motivo. */
const PROMOS_DEL_MOTOR = [
  {
    id: 'ffffffff-4444-7000-8000-000000000001',
    name: '2x1 en café',
    active: true,
    priority: 1,
    stackable: true,
    rule: {
      kind: 'buy_x_get_y' as const,
      productIds: [CAFE],
      buyQty: 2,
      freeQty: 1
    }
  }
];

/* UN REPORTE DE SIETE DIAS, con lo unico que vale la pena mirar: un dia sin
   ventas en el medio —el renglon que no puede faltar—, un efectivo que NO
   cuadra con el arqueo, y el ultimo dia con una cuenta todavia sin cobrar.

   Esa cuenta esta puesta a proposito: es el dia en que "lo vendido" y "lo
   cobrado" NO dan igual, y el unico en que se puede ver si la pantalla lo
   explica o si deja al dueño creyendo que le falta plata. */
const DIAS_DEL_REPORTE = [
  { dia: '2026-08-27', ordenes: 22, anuladas: 0, total: 148300, descuentos: 4500, cuentas: 0 },
  { dia: '2026-08-28', ordenes: 31, anuladas: 2, total: 201700, descuentos: 9800, cuentas: 0 },
  { dia: '2026-08-29', ordenes: 18, anuladas: 0, total: 96400, descuentos: 0, cuentas: 0 },
  /* El domingo cerrado: tiene que aparecer igual. */
  { dia: '2026-08-31', ordenes: 14, anuladas: 1, total: 88900, descuentos: 1500, cuentas: 0 },
  { dia: '2026-09-01', ordenes: 27, anuladas: 0, total: 176200, descuentos: 6200, cuentas: 0 },
  { dia: '2026-09-02', ordenes: 9, anuladas: 0, total: 51800, descuentos: 0, cuentas: 8400 }
];

const PAGOS_DEL_REPORTE = [
  { metodo: 'cash' as const, total: 402600, anulado: 3800, cuantos: 84 },
  { metodo: 'sinpe' as const, total: 231400, anulado: 0, cuantos: 29 },
  { metodo: 'card' as const, total: 129300, anulado: 0, cuantos: 17 }
];

const PRODUCTOS_DEL_REPORTE = [
  { id: CAFE, nombre: 'Café con leche', cantidad: 143, total: 214500 },
  { id: 'bbbbbbbb-0000-7000-8000-000000000003', nombre: 'Casado con pollo', cantidad: 38, total: 171000 },
  { id: 'bbbbbbbb-0000-7000-8000-000000000002', nombre: 'Jugo de piña natural', cantidad: 52, total: 62400 },
  { id: 'bbbbbbbb-0000-7000-8000-000000000009', nombre: 'Un producto que ya no está', cantidad: 7, total: 8400 }
];

const VENDEDORES_DEL_REPORTE = [
  { id: 'ffffffff-2222-7000-8000-000000000001', ordenes: 84, total: 512300 },
  { id: 'ffffffff-2222-7000-8000-000000000002', ordenes: 37, total: 251000 }
];

const DESCUENTOS_DEL_REPORTE = [
  { motivo: '2x1' as const, total: 14800, cuantos: 12 },
  { motivo: 'cortesia' as const, total: 5200, cuantos: 3 },
  { motivo: 'promo' as const, total: 2000, cuantos: 2 }
];

const EMPLEADOS_DE_MUESTRA = [
  {
    id: 'ffffffff-2222-7000-8000-000000000001',
    nombre: 'María Fernanda Rojas',
    rol: 'owner' as const,
    activo: true,
    eliminado: false
  },
  {
    id: 'ffffffff-2222-7000-8000-000000000002',
    nombre: 'Jafet Duarte',
    rol: 'employee' as const,
    activo: true,
    eliminado: false
  }
];

/* LA PORTADA DE AJUSTES, con un tono de cada clase: algo rechazado en aviso,
   el updater al dia en ok, y las dos que solo cuentan lo que hay. */
const AJUSTES_DE_MUESTRA: LoQueSeSabe = {
  empleados: 3,
  rechazadas: 2,
  impresora: 'Vista previa PDF',
  enLaCola: 0,
  actualizacion: 'up-to-date'
};

/* El tablero con los tres estados y una anulada: es lo que hay que poder mirar
   en las dos paletas, porque los tonos de la espera son casi todo el diseño. */
const AHORA_DEL_BANCO = Date.parse('2026-09-02T18:00:00.000Z');

/**
 * LOS RECORDATORIOS DE MUESTRA: los cinco estados que valen la pena mirar.
 *
 * Uno lejos, uno a tres dias, uno hoy, uno vencido y uno hecho. Con el reloj
 * del banco clavado el 2 de setiembre la insignia da 6 —dos del de tres dias y
 * cuatro del de hoy— y el latido de la barra se enciende.
 *
 * Y a los dos que estan corriendo les falta un aviso por mostrar (`avisado` uno
 * por debajo de lo que toca): es lo que hace que al entrar a la seccion salten
 * las tarjetas, que si no habria que esperar a que una fecha se acerque de
 * verdad para poder mirarlas.
 */
const RECORDATORIOS_DE_MUESTRA = [
  {
    id: 'dddddddd-0000-7000-8000-000000000001',
    texto: 'Pagar el alquiler del local',
    cuando: '2026-09-22T18:00:00.000Z',
    avisado: 0,
    hechoEn: null,
    creadoPor: 'ffffffff-2222-7000-8000-000000000001',
    eliminado: false
  },
  {
    id: 'dddddddd-0000-7000-8000-000000000002',
    texto: 'Patente municipal',
    cuando: '2026-09-05T16:00:00.000Z',
    avisado: 1,
    hechoEn: null,
    creadoPor: 'ffffffff-2222-7000-8000-000000000001',
    eliminado: false
  },
  {
    id: 'dddddddd-0000-7000-8000-000000000003',
    texto: 'Pasar el pago del proveedor de verduras',
    cuando: '2026-09-02T20:00:00.000Z',
    avisado: 3,
    hechoEn: null,
    creadoPor: 'ffffffff-2222-7000-8000-000000000002',
    eliminado: false
  },
  {
    /* Vencido: paso su hora y nadie lo marco. La insignia ya no lo cuenta —la
       cuenta atras termino— y la lista si, en rojo. Son dos cosas distintas. */
    id: 'dddddddd-0000-7000-8000-000000000004',
    texto: 'Recibo del agua',
    cuando: '2026-08-30T15:00:00.000Z',
    avisado: 4,
    hechoEn: null,
    creadoPor: 'ffffffff-2222-7000-8000-000000000001',
    eliminado: false
  },
  {
    id: 'dddddddd-0000-7000-8000-000000000005',
    texto: 'Salario de la quincena',
    cuando: '2026-08-31T16:00:00.000Z',
    avisado: 4,
    hechoEn: '2026-08-31T16:40:00.000Z',
    creadoPor: 'ffffffff-2222-7000-8000-000000000001',
    eliminado: false
  }
];
const haceMinutos = (m: number): string =>
  new Date(AHORA_DEL_BANCO - m * 60_000).toISOString();

/* DOS CUENTAS ABIERTAS, Y LA PRIMERA CON DOS RONDAS.

   Las filas son RONDAS —una por orden, que es lo que sale de la replica— y se
   juntan con `agruparLasCuentas`, la misma funcion que usa la pantalla de
   verdad. Dibujarlas ya agrupadas a mano seria mirar un caso que el codigo no
   produce.

   La de Don Beto tiene dos: pidio, y despues pidio otra vez. Es el caso que la
   lista tiene que saber mostrar —un total y su detalle— y donde se ve que
   anular una ronda no se lleva la cuenta entera.

   La segunda existe para mirar el caso feo — una cuenta que nadie sabe de
   quién es —, que es el que el mostrador impide al abrirla pero que puede
   bajar de otra PC o de una version vieja. */
const RONDAS_DE_MUESTRA = [
  {
    id: '01930000-cccc-7000-8000-000000000001',
    cuentaId: '01930000-cccc-7000-8000-000000000001',
    numero: '38',
    tipo: 'dine_in' as const,
    cliente: 'Don Beto',
    total: 8400,
    pagado: 0,
    falta: 8400,
    creadaEn: '2026-09-02T18:05:00.000Z'
  },
  {
    id: '01930000-cccc-7000-8000-000000000003',
    cuentaId: '01930000-cccc-7000-8000-000000000001',
    numero: '44',
    tipo: 'dine_in' as const,
    cliente: 'Don Beto',
    total: 2600,
    pagado: 0,
    falta: 2600,
    creadaEn: '2026-09-02T18:52:00.000Z'
  },
  {
    id: '01930000-cccc-7000-8000-000000000002',
    cuentaId: '01930000-cccc-7000-8000-000000000002',
    numero: '41',
    tipo: 'pickup' as const,
    cliente: null,
    total: 3200,
    pagado: 0,
    falta: 3200,
    creadaEn: '2026-09-02T18:40:00.000Z'
  },
  /* LA TERCERA EXISTE PARA QUE LA LISTA TENGA QUE RECORTARSE. Se ven dos
     cuentas y el resto se desplaza adentro del panel; con dos de muestra el
     tope nunca se activa y no habria nada que mirar. */
  {
    id: '01930000-cccc-7000-8000-000000000004',
    cuentaId: '01930000-cccc-7000-8000-000000000004',
    numero: '46',
    tipo: 'dine_in' as const,
    cliente: 'La mesa de afuera',
    total: 5100,
    pagado: 0,
    falta: 5100,
    creadaEn: '2026-09-02T19:05:00.000Z'
  }
];

const CUENTAS_DE_MUESTRA = agruparLasCuentas(RONDAS_DE_MUESTRA);

const ORDENES_DE_MUESTRA = [
  {
    id: 'ffffffff-0000-7000-8000-000000000001',
    numero: '4',
    tipo: 'dine_in' as const,
    estado: 'pending' as const,
    cliente: null,
    total: 4950,
    creadaEn: haceMinutos(2),
    motivoDeAnulacion: null,
    cuenta: 'ffffffff-0000-7000-8000-000000000001',
    pagado: 4950
  },
    /* DOS RONDAS DE LA MISMA CUENTA, ya cobrada y todavia sin entregar: es
       el estado que hay que poder mirar, porque es el que se olvida. La
       cuenta es el id de ESTA, que fue la primera ronda. */
  {
    id: 'ffffffff-0000-7000-8000-000000000002',
    numero: '3',
    tipo: 'pickup' as const,
    estado: 'pending' as const,
    cliente: 'Doña Marta, la del abarrote de la esquina',
    total: 12300,
    creadaEn: haceMinutos(23),
    motivoDeAnulacion: null,
    cuenta: 'ffffffff-0000-7000-8000-000000000002',
    pagado: 12300
  },
  {
    id: 'ffffffff-0000-7000-8000-000000000003',
    numero: '2',
    tipo: 'dine_in' as const,
    estado: 'preparing' as const,
    cliente: null,
    total: 3800,
    creadaEn: haceMinutos(12),
    motivoDeAnulacion: null,
    cuenta: 'ffffffff-0000-7000-8000-000000000002',
    pagado: 3800
  },
  {
    id: 'ffffffff-0000-7000-8000-000000000004',
    numero: '1',
    tipo: 'delivery' as const,
    estado: 'ready' as const,
    cliente: 'Jafet',
    total: 2400,
    creadaEn: haceMinutos(75),
    motivoDeAnulacion: null,
    cuenta: 'ffffffff-0000-7000-8000-000000000004',
    pagado: 2400
  },
  /* LAS DOS RONDAS DE LA CUENTA DE DON BETO, las mismas que estan arriba en
     "Cuentas abiertas": mismos ids, mismos totales, y sin pagar.

     Son las unicas del tablero que deben plata, y tienen que estar. Una orden
     normal NACE PAGADA —se cobra en el mostrador y recien ahi se escribe—, asi
     que sin una cuenta abierta la etiqueta de "Sin pagar" no aparece nunca y no
     hay como mirarla. */
  {
    id: '01930000-cccc-7000-8000-000000000001',
    numero: '38',
    tipo: 'dine_in' as const,
    estado: 'preparing' as const,
    cliente: 'Don Beto',
    total: 8400,
    creadaEn: haceMinutos(6),
    motivoDeAnulacion: null,
    cuenta: '01930000-cccc-7000-8000-000000000001',
    pagado: 0
  },
  {
    id: '01930000-cccc-7000-8000-000000000003',
    numero: '44',
    tipo: 'dine_in' as const,
    estado: 'pending' as const,
    cliente: 'Don Beto',
    total: 2600,
    creadaEn: haceMinutos(3),
    motivoDeAnulacion: null,
    cuenta: '01930000-cccc-7000-8000-000000000001',
    pagado: 0
  },
  {
    id: 'ffffffff-0000-7000-8000-000000000005',
    numero: '5',
    tipo: 'dine_in' as const,
    estado: 'cancelled' as const,
    cliente: null,
    total: 1500,
    creadaEn: haceMinutos(120),
    motivoDeAnulacion: 'Se cayó o se dañó',
    cuenta: 'ffffffff-0000-7000-8000-000000000005',
    pagado: 0
  },
  /* Dos entregadas, para que la columna guardada tenga un número que mirar y
     no diga "ninguna todavía" — que es el único estado en el que esa columna
     no prueba nada. */
  {
    id: 'ffffffff-0000-7000-8000-000000000006',
    numero: '6',
    tipo: 'pickup' as const,
    estado: 'delivered' as const,
    cliente: 'Don Beto',
    total: 5600,
    creadaEn: haceMinutos(95),
    motivoDeAnulacion: null,
    cuenta: 'ffffffff-0000-7000-8000-000000000006',
    pagado: 5600
  },
  {
    id: 'ffffffff-0000-7000-8000-000000000007',
    numero: '7',
    tipo: 'dine_in' as const,
    estado: 'delivered' as const,
    cliente: null,
    total: 2100,
    creadaEn: haceMinutos(40),
    motivoDeAnulacion: null,
    cuenta: 'ffffffff-0000-7000-8000-000000000007',
    pagado: 2100
  }
];

/* EL RECORRIDO DE UNA ORDEN, con dos nombres distintos: es lo que este
   historial existe para poder mostrar. Con un solo nombre repetido en los tres
   pasos se ve igual de lindo y no prueba nada — que era exactamente el problema
   de sacar el autor de la sesión. */
const RECORRIDO_DE_MUESTRA = [
  {
    id: 'ffffffff-3333-7000-8000-000000000001',
    estado: 'pending' as const,
    cuando: haceMinutos(40),
    porQuien: EMPLEADOS_DE_MUESTRA[0]?.id ?? null
  },
  {
    id: 'ffffffff-3333-7000-8000-000000000002',
    estado: 'preparing' as const,
    cuando: haceMinutos(34),
    porQuien: EMPLEADOS_DE_MUESTRA[1]?.id ?? null
  },
  {
    id: 'ffffffff-3333-7000-8000-000000000003',
    estado: 'ready' as const,
    cuando: haceMinutos(28),
    porQuien: EMPLEADOS_DE_MUESTRA[1]?.id ?? null
  },
  /* Sin nombre: el empleado se dio de baja. El paso ocurrió igual. */
  {
    id: 'ffffffff-3333-7000-8000-000000000004',
    estado: 'delivered' as const,
    cuando: haceMinutos(26),
    porQuien: null
  }
];

export function Banco() {
  /* En el banco los formularios SI se abren: es la unica forma de mirarlos en
     los dos shells y las dos paletas sin levantar Electron. Guardar falla con
     "no hay proceso principal detras", que tambien vale la pena ver. */
  const [editando, setEditando] = useState<
    'nada' | 'producto' | 'categoria' | 'promociones' | 'promocion' | 'papelera'
  >('nada');
  const [modo, setModo] = useState<'catalogo' | 'shell' | 'login' | 'arranque'>('catalogo');
  const [shell, setShell] = useState<TipoShell>('sidebar');
  /* Los dos estados de Caja. Abrir y cerrar los alternan; ver mas abajo. */
  const [cajaAbierta, setCajaAbierta] = useState(true);
  /* El rango de Reportes, para poder mover los botones y ver los dos estados:
     un solo dia —con la comparacion contra el arqueo— y una serie de varios. */
  const [rangoDelBanco, setRangoDelBanco] = useState<{
    rango: Rango;
    recorte: Recorte | null;
  }>({
    rango: { desde: '2026-08-27', hasta: '2026-09-02' },
    recorte: 'sieteDias'
  });
  const [vista, setVista] = useState<ViewId>('take-order');
  /* La cuenta a la que se le esta sumando una ronda, igual que en el shell de
     la app: se elige en Ordenes y se arma en el mostrador. Sin esto el modo no
     se podria mirar nunca, porque no hay forma de prenderlo desde una sola
     pantalla. */
  const [cuentaDelBanco, setCuentaDelBanco] = useState<CuentaAbierta | null>(null);
  const [exceso, setExceso] = useState<string | null>(null);
  const [hayRed, setHayRed] = useState(true);
  const [ejes, setEjes] = useState<Record<Eje, string>>({
    paleta: 'verde-noche',
    cristal: 'sutil',
    fondo: 'aurora',
    densidad: 'mostrador'
  });

  // Sin lista de dependencias a proposito: se lee el contador DESPUES de cada
  // render, que es la unica forma de que el numero sea el de la pantalla que
  // se esta viendo. setExceso con el mismo string no re-renderiza, asi que no
  // hay bucle.
  useEffect(() => {
    const vivos = presupuestoBlur.vivos;
    setExceso(vivos > PRESUPUESTO_BLUR ? mensajeExceso(vivos) : null);
  });

  const moverEje = (eje: Eje, valor: string) => {
    // El eje se aplica en la raiz y lo resuelve la cascada: sin recompilar y
    // sin re-renderizar el arbol (DESIGN_RULES -> Multitemas).
    document.documentElement.dataset[eje] = valor;
    setEjes((previo) => ({ ...previo, [eje]: valor }));
  };

  const Shell = shell === 'sidebar' ? ShellSidebar : ShellNotch;

  return (
    <>
      <Fondo />

      <div className="mando">
        {EJES.map(({ eje, titulo, valores }) => (
          <div className="mando-grupo" key={eje}>
            <span>{titulo}</span>
            <div className="mando-opciones">
              {valores.map((v) => (
                <Boton
                  key={v}
                  variante={ejes[eje] === v ? 'acento' : 'normal'}
                  aria-pressed={ejes[eje] === v}
                  onClick={() => moverEje(eje, v)}
                >
                  {v}
                </Boton>
              ))}
            </div>
          </div>
        ))}

        <div className="mando-grupo">
          <span>Shell</span>
          <div className="mando-opciones">
            <Boton variante={shell === 'sidebar' ? 'acento' : 'normal'} onClick={() => setShell('sidebar')}>
              sidebar
            </Boton>
            <Boton variante={shell === 'notch' ? 'acento' : 'normal'} onClick={() => setShell('notch')}>
              notch
            </Boton>
          </div>
        </div>

        <div className="mando-grupo">
          <span>Red</span>
          <div className="mando-opciones">
            <Boton variante={hayRed ? 'acento' : 'normal'} onClick={() => setHayRed(true)}>
              en línea
            </Boton>
            <Boton variante={hayRed ? 'normal' : 'acento'} onClick={() => setHayRed(false)}>
              caída
            </Boton>
          </div>
        </div>

        <div className="mando-grupo">
          <span>Qué mirar</span>
          <div className="mando-opciones">
            <Boton variante={modo === 'catalogo' ? 'acento' : 'normal'} onClick={() => setModo('catalogo')}>
              componentes
            </Boton>
            <Boton variante={modo === 'shell' ? 'acento' : 'normal'} onClick={() => setModo('shell')}>
              shell
            </Boton>
            <Boton variante={modo === 'login' ? 'acento' : 'normal'} onClick={() => setModo('login')}>
              login
            </Boton>
            <Boton
              variante={modo === 'arranque' ? 'acento' : 'normal'}
              onClick={() => setModo('arranque')}
            >
              arranque
            </Boton>
          </div>
        </div>
      </div>

      {exceso === null ? null : (
        <p className="aviso" role="status">
          {exceso}
        </p>
      )}

      {modo === 'catalogo' ? (
        <Catalogo />
      ) : modo === 'login' ? (
        <LoginEjemplo />
      ) : modo === 'arranque' ? (
        <CortinaEjemplo />
      ) : (
        <Shell
          /* CON LA INSIGNIA PUESTA, que es la unica forma de mirar el latido y
             el numero sin esperar a que una fecha se acerque de verdad. */
          items={ITEMS_NAVEGACION.map((item) =>
            item.id === 'reminders'
              ? { ...item, insignia: laInsignia(RECORDATORIOS_DE_MUESTRA, new Date(AHORA_DEL_BANCO)) }
              : item
          )}
          activo={vista}
          alNavegar={setVista}
          marca={
            /* La MISMA marca que arma App. El banco existe para que lo que se
               ve aca sea lo que hay en el archivo; con un `<span>` suelto
               mostraria un cromo que la app ya no tiene. */
            <>
              <img className="marca-logo" src={marca} alt="" draggable={false} />
              <span>Apple Green</span>
            </>
          }
          acciones={
            /* Las mismas que pasa la app, no unas mas simples: si el banco
               prueba un hueco mas facil que el real, no prueba nada. */
            <>
              <Conexion hay={hayRed} />
              <Identidad sesion={SESION_DE_MUESTRA} />
              <Boton variante="fantasma" onClick={() => undefined}>
                Salir
              </Boton>
            </>
          }
        >
          {/* En Ajustes se mira la reconciliacion de verdad; en las demas, la
              vista de relleno que prueba que no se dibuja cromo. */}
          {vista === 'settings' ? (
            /* AJUSTES ENTERO, con datos de mentira.

               Lo de verdad necesita el proceso principal —la reconciliación
               compara contra el servidor y el buzón habla con él— así que acá
               van los tres paneles con muestras: es la única forma de mirarlos
               en los dos shells y en las cuatro variantes de tema, que es lo
               que `check-diseno` deja explícitamente "a ojo".

               ESTO ESTABA MAS ABAJO Y NUNCA SE DIBUJO. Había un segundo
               `vista === 'settings'` en la misma cadena de ternarios, después
               de éste, con la reconciliación adentro: inalcanzable, porque el
               primero siempre gana. O sea que el panel que existe para poder
               mirarlo acá llevaba desde F2 sin poder mirarse. Ahora hay uno
               solo. */
            <div className="ajustes">
              <h1>Ajustes</h1>

              {/* LA PORTADA, con los tres tonos puestos a la vez: algo
                  rechazado (aviso), el updater al dia (ok) y las dos que solo
                  cuentan lo que hay. En la app de verdad los tres a la vez hay
                  que provocarlos rompiendo algo. */}
              <Portada
                puertas={seccionesQueVe('owner')}
                datos={AJUSTES_DE_MUESTRA}
                alAbrir={() => undefined}
              />

              <section className="reconciliacion">
                <div className="reconciliacion-titulo">
                  <h2>Reconciliación — {INFORME_DE_MUESTRA.dia}</h2>
                  <Boton variante="fantasma" onClick={() => undefined}>
                    Comparar de nuevo
                  </Boton>
                </div>
                <Comparacion informe={INFORME_DE_MUESTRA} />
              </section>

              {/* EL BUZON, CON SUS TRES CASOS A LA VEZ.

                  Uno con carga —se puede reenviar—, uno sin ella —hay que
                  rehacerlo a mano— y uno de catálogo, que es el caso que se
                  olvida al pensar sólo en ventas. En la app de verdad estos
                  tres estados hay que provocarlos rompiendo algo a propósito. */}
              <PanelDelBuzon
                elementos={BUZON_DE_MUESTRA}
                alReintentar={() => undefined}
                alDescartar={() => undefined}
              />

              {/* Y VACIO, que es como tiene que verse casi siempre y por eso
                  es el estado que nadie prueba. */}
              <PanelDelBuzon
                elementos={[]}
                alReintentar={() => undefined}
                alDescartar={() => undefined}
              />

              <GestionDeEmpleados
                empleados={EMPLEADOS_DE_MUESTRA}
                alCrear={(_n, _r, _p, listo) => listo()}
                alGuardar={(_i, _n, _r, listo) => listo()}
                alCambiarPin={(_i, _p, listo) => listo()}
                alPrender={() => undefined}
              />
            </div>
          ) : vista === 'take-order' ? (
            <Mostrador
              categorias={CATEGORIAS_DE_MUESTRA}
              productos={PRODUCTOS_DE_MUESTRA}
              grupos={GRUPOS_DE_MUESTRA}
              variantes={VARIANTES_DE_MUESTRA}
              promociones={PROMOS_DEL_MOTOR}
              /* EL BANCO SI COBRA. No escribe nada —no hay replica— pero
                 contesta que si, y eso es lo unico que hace falta para poder
                 mirar la pantalla de despues de cobrar por su camino real, en
                 vez de dibujarla suelta con datos inventados. */
              alCobrar={() => Promise.resolve({ ok: true, numero: '42' })}
              /* Y TAMBIEN ABRE CUENTAS. Sin esto el boton no se dibuja —es
                 opcional a proposito— y el banco no mostraria la mitad de las
                 salidas que tiene una orden. */
              alAbrirCuenta={() => Promise.resolve({ ok: true, numero: '43' })}
              /* Y SUMA RONDAS A UNA CUENTA. El modo entero —la barra de
                 arriba, el pie sin metodos de pago— solo existe con esto
                 puesto, asi que sin cablearlo el banco no lo mostraria nunca.
                 Se prende desde Ordenes, igual que en la app. */
              {...(cuentaDelBanco === null
                ? {}
                : {
                    cuentaDestino: cuentaDelBanco,
                    alSumarALaCuenta: () => {
                      setCuentaDelBanco(null);
                      return Promise.resolve({ ok: true, numero: '45' });
                    }
                  })}
              alSoltarLaCuenta={() => setCuentaDelBanco(null)}
            />
          ) : vista === 'dashboard' ? (
            <Tablero
              dia="2026-09-02"
              hoy={DIAS_DEL_REPORTE.slice(-1)}
              pagos={PAGOS_DEL_REPORTE}
              productos={PRODUCTOS_DEL_REPORTE}
              /* Las mismas del tablero de órdenes: dos esperando, una de ellas
                 con 75 minutos, que es el estado que hay que poder mirar. */
              ordenes={ORDENES_DE_MUESTRA}
              turno={TURNO_DE_MUESTRA}
              enElCajon={105900}
              huerfanas={2}
              ahora={AHORA_DEL_BANCO}
              alIrA={(donde) => setVista(donde)}
            />
          ) : vista === 'reports' ? (
            <Reportes
              hoy="2026-09-02"
              rango={rangoDelBanco.rango}
              recorte={rangoDelBanco.recorte}
              dias={DIAS_DEL_REPORTE}
              /* Los siete dias de antes vendieron menos: asi se ve la
                 comparacion en verde. Poniendolo en 0 se ve el otro caso, el
                 de "no hubo ventas los 7 dias anteriores". */
              totalAnterior={681_200}
              pagos={PAGOS_DEL_REPORTE}
              productos={PRODUCTOS_DEL_REPORTE}
              vendedores={VENDEDORES_DEL_REPORTE}
              descuentos={DESCUENTOS_DEL_REPORTE}
              empleados={EMPLEADOS_DE_MUESTRA}
              /* El cierre de ese día contó ¢1 500 menos que el reporte: es la
                 diferencia que la pantalla existe para hacer visible. */
              turnos={CIERRES_DE_MUESTRA.slice(0, 1)}
              cargando={false}
              alCambiarRango={(rango, recorte) => setRangoDelBanco({ rango, recorte })}
            />
          ) : vista === 'reminders' ? (
            <>
              <Recordatorios
                recordatorios={RECORDATORIOS_DE_MUESTRA}
                ahora={() => new Date(AHORA_DEL_BANCO)}
                alGuardar={() => undefined}
                alMarcar={() => undefined}
                alEliminar={() => undefined}
              />
              {/* LOS AVISOS, que en la app viven en el cromo y salen sobre las
                  siete pantallas. Acá salen al entrar a esta sección porque es
                  la única forma de mirarlos sin esperar a que una fecha se
                  acerque. Sin sonido: el banco se recarga con cada guardado y
                  un pitido por cada tecla no se aguanta. */}
              <AvisosDeRecordatorio
                recordatorios={RECORDATORIOS_DE_MUESTRA}
                ahora={() => new Date(AHORA_DEL_BANCO)}
                alAvisar={() => undefined}
                sonar={() => undefined}
              />
            </>
          ) : vista === 'cash' ? (
            /*
             * ABRIR Y CERRAR SI HACEN ALGO ACA, y es la unica forma de mirar
             * los dos estados de esta pantalla: la caja cerrada es lo que
             * alguien ve todas las mañanas, y sin esto solo se podria mirar la
             * abierta. No escribe nada — cambia cual de los dos se dibuja.
             */
            <Caja
              turno={cajaAbierta ? TURNO_DE_MUESTRA : null}
              ventasEnEfectivo={137400}
              movimientos={cajaAbierta ? MOVIMIENTOS_DE_MUESTRA : []}
              cerrados={CIERRES_DE_MUESTRA}
              /* Los mismos dos del diálogo de "¿quién la movió?": abrir y
                 cerrar preguntan lo mismo, con la misma lista. */
              empleados={EMPLEADOS_DE_MUESTRA}
              huerfanas={2}
              /* Las mismas dos cuentas del tablero de órdenes: el aviso de
                 antes de cerrar es el estado que hay que poder mirar. */
              deudaSinCobrar={CUENTAS_DE_MUESTRA.reduce((s, c) => s + c.falta, 0)}
              quien={QUIEN_DE_MUESTRA}
              alAbrir={() => {
                setCajaAbierta(true);
                return Promise.resolve({ ok: true as const });
              }}
              alMover={() => Promise.resolve({ ok: false, motivo: 'El banco no mueve plata.' })}
              alCerrar={() => {
                setCajaAbierta(false);
                return Promise.resolve({ ok: true as const });
              }}
            />
          ) : vista === 'orders' ? (
            /* LA VISTA ENTERA, EN SU ORDEN: encabezado, cuentas, tablero. El
               encabezado dejó de estar adentro del tablero justamente para
               poder ir arriba de las cuentas, así que mirarlo suelto acá no
               probaría el cambio. */
            <div className="ordenes">
              <EncabezadoDeOrdenes ordenes={ORDENES_DE_MUESTRA} />

              {/* LAS CUENTAS ABIERTAS, arriba del tablero y solo cuando hay.
                  Es el estado que hay que poder mirar: plata que anda afuera,
                  una con dos rondas, otra sin nombre y una tercera que es la
                  que hace aparecer el recorte de la lista. */}
              <LasCuentas
                cuentas={CUENTAS_DE_MUESTRA}
                alCobrar={() => Promise.resolve({ ok: true })}
                alAnular={() => undefined}
                /* El banco no navega: agregar una ronda lleva al mostrador, y
                   eso lo decide el shell de la app. Acá el botón se ve y no
                   hace nada, que es lo que se puede mirar sin la app entera. */
                /* Lo mismo que hace el shell de la app: guarda la cuenta y
                   se va al mostrador. Es la unica forma de mirar el modo. */
                alAgregar={(cuenta) => {
                  setCuentaDelBanco(cuenta);
                  setVista('take-order');
                }}
              />
              <TableroDeOrdenes
                ordenes={ORDENES_DE_MUESTRA}
                /* La lista real del diálogo de "¿quién la movió?": son los
                   mismos dos empleados que se editan en Ajustes. */
                empleados={EMPLEADOS_DE_MUESTRA}
                ahora={AHORA_DEL_BANCO}
                alCambiar={() => undefined}
                alReimprimir={() => undefined}
                /* El ticket es una consulta por orden y acá no hay réplica; el
                   recorrido sí se puede dibujar con datos de muestra, y es la
                   mitad de la tarjeta abierta que hay que poder mirar. */
                historial={() => <Recorrido pasos={RECORRIDO_DE_MUESTRA} empleados={EMPLEADOS_DE_MUESTRA} />}
              />
            </div>
          ) : vista === 'products' && editando === 'producto' ? (
            <EditorDeProducto
              producto={PRODUCTOS_DE_MUESTRA[0] as never}
              esNuevo={false}
              categorias={CATEGORIAS_DE_MUESTRA}
              alTerminar={() => setEditando('nada')}
              /* Los tamaños con datos de muestra: en el banco no hay réplica,
                 y esta es la única forma de mirar la mitad de la pantalla que
                 los dibuja. */
              variantes={
                <EditorDeVariantes
                  productoId={CAFE}
                  grupos={GRUPOS_DE_MUESTRA}
                  variantes={VARIANTES_DE_MUESTRA}
                  alHacer={() => Promise.resolve(false)}
                  aviso="El banco no guarda de verdad."
                />
              }
            />
          ) : vista === 'products' && editando === 'promocion' ? (
            <EditorDePromocion
              promocion={PROMOS_DE_MUESTRA[1] as never}
              esNueva={false}
              productos={PRODUCTOS_DE_MUESTRA}
              categorias={CATEGORIAS_DE_MUESTRA}
              alGuardar={() => setEditando('promociones')}
              alCancelar={() => setEditando('promociones')}
            />
          ) : vista === 'products' && editando === 'promociones' ? (
            <ListaDePromociones
              promociones={PROMOS_DE_MUESTRA}
              productos={PRODUCTOS_DE_MUESTRA}
              categorias={CATEGORIAS_DE_MUESTRA}
              /* Un martes a las 3 de la tarde: es el único instante donde los
                 tres estados de la lista se ven a la vez. */
              ahora={new Date('2026-09-01T21:00:00.000Z')}
              alEditar={() => setEditando('promocion')}
              alPrender={() => undefined}
              alCrear={() => setEditando('promocion')}
              alVolver={() => setEditando('nada')}
            />
          ) : vista === 'products' && editando === 'categoria' ? (
            <EditorDeCategoria
              categoria={CATEGORIAS_DE_MUESTRA[0] as never}
              esNueva={false}
              alTerminar={() => setEditando('nada')}
            />
          ) : vista === 'products' && editando === 'papelera' ? (
            /* LA PAPELERA con las dos cosas que hay que poder mirar: una
               categoría eliminada con productos adentro, y un producto
               eliminado cuya categoría también lo está —el huérfano, que es el
               único caso donde restaurar no alcanza—. Las dos están en los
               datos de muestra desde antes. */
            <Papelera
              categorias={CATEGORIAS_DE_MUESTRA}
              productos={PRODUCTOS_DE_MUESTRA}
              alHacer={() => undefined}
              alVolver={() => setEditando('nada')}
            />
          ) : vista === 'products' ? (
            <ListaDeCatalogo
              categorias={CATEGORIAS_DE_MUESTRA}
              productos={PRODUCTOS_DE_MUESTRA}
              alHacer={() => undefined}
              alEditarProducto={() => setEditando('producto')}
              alEditarCategoria={() => setEditando('categoria')}
              alCrearProducto={() => setEditando('producto')}
              alCrearCategoria={() => setEditando('categoria')}
              alVerPromociones={() => setEditando('promociones')}
              alVerPapelera={() => setEditando('papelera')}
            />
          ) : (
            <VistaEjemplo />
          )}
        </Shell>
      )}
    </>
  );
}
