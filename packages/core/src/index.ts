// Dominio puro: sin React, sin Electron, sin Supabase, sin red.
// Todo lo que vive aca se prueba con una funcion y un expect (README 4).
// Lo cuida la regla 'core-es-puro' de .dependency-cruiser.cjs.
//
// Este es el paquete que congela los contratos para que B y C avancen sin
// esperar a A (README 9). Lo que se exporta aca no se cambia sin avisar.

export {
  BILLETES,
  formatearColones,
  lineTotal,
  loQueSeAplica,
  maxDiscountFor,
  orderTotals,
  paymentsBalance,
  percentDiscountAmount,
  subtotalOf,
  sugerenciasDeEfectivo,
  sumOfAmounts,
  unitPriceWithVariants,
  vuelto
} from './money.js';
export type { Colones, LineaCobrable, TotalesDeOrden } from './money.js';

export {
  BUSINESS_DAY_CUTOFF_HOUR,
  BUSINESS_TZ,
  arranqueDelDia,
  businessDayOf,
  cierreDelDia,
  diaCalendarioDe,
  horaCalendarioDe,
  instanteLocal,
  relojDelNegocio
} from './time.js';
export type { RelojDelNegocio } from './time.js';

export { numeroVisible, uuidV7 } from './ids.js';
export type { FuenteDeAzar } from './ids.js';

export { AREAS, CAPABILITIES, ROLES, areasFor, can, canSee, isRole } from './roles.js';
export type { Area, Capability, Role } from './roles.js';

export { ORDER_STATUSES, canTransition, nextStatuses } from './transitions.js';
export type { OrderStatus } from './transitions.js';

// --- Contratos que se congelan en F1 aunque se usen despues ----------------
// El puerto de impresion (5.7) y el tipo de promocion (9): sin ellos, B y C
// esperan a que A termine para escribir sus pantallas.
export { PAPER_WIDTHS } from './printing/TicketDocument.js';
export { armarTicket } from './printing/armarTicket.js';
export {
  aDosColumnas,
  centrar,
  columnas,
  envolver,
  renglonesDelTicket,
  textoDelTicket
} from './printing/aTexto.js';
export type { DatosDelTicket } from './printing/armarTicket.js';
export type {
  PaperWidth,
  TicketDiscount,
  TicketDocument,
  TicketLine,
  TicketPayment
} from './printing/TicketDocument.js';
export type { PrintResult, PrinterPort } from './printing/PrinterPort.js';

export type {
  ApplyPromotions,
  Promotion,
  PromotionCartLine,
  PromotionRule,
  ResolvedDiscount,
  Scope
} from './promotions/types.js';

// El motor de F5. La firma vivia congelada desde F1 (README 9).
export {
  applyPromotions,
  enOrdenDeEvaluacion,
  estaVigente,
  loQueDescuenta,
  recortarHasta
} from './promotions/apply.js';

// --- Zod en toda frontera (README 11) --------------------------------------
export {
  CASH_MOVEMENT_KINDS,
  DISCOUNT_KINDS,
  DISCOUNT_REASONS,
  ORDER_SOURCES,
  ORDER_TYPES,
  PAYMENT_METHODS,
  businessDaySchema,
  cashMovementKindSchema,
  colonesPositivosSchema,
  colonesSchema,
  discountKindSchema,
  discountReasonSchema,
  idSchema,
  instanteSchema,
  orderSourceSchema,
  orderStatusSchema,
  orderTypeSchema,
  paymentMethodSchema,
  roleSchema
} from './schemas/vocabulary.js';
export type {
  CashMovementKind,
  DiscountKind,
  DiscountReason,
  OrderSource,
  OrderType,
  PaymentMethod
} from './schemas/vocabulary.js';

export {
  repartirElCobro,
  repartirEnPartesIguales,
  repartirEntreLasOrdenes
} from './caja/cobro.js';
export type {
  CobroDeUnaOrden,
  CobroRepartido,
  OrdenPorCobrar,
  PagoDelCobro,
  ParteDelCobro,
  PartePagada
} from './caja/cobro.js';

export {
  agruparLasCuentas,
  comoSeLlamaLaCuenta,
  filaDeRondaSchema,
  rondaDeLaCuentaSchema
} from './schemas/cuentas.js';
export type { CuentaAbierta, RondaDeLaCuenta } from './schemas/cuentas.js';

export {
  createOrderPayloadSchema,
  orderDiscountSchema,
  orderItemSchema,
  orderPaymentSchema,
  settleOrderPayloadSchema,
  variantSelectionSchema
} from './schemas/order.js';
export type {
  CreateOrderPayload,
  OrderDiscountPayload,
  OrderItemPayload,
  OrderPaymentPayload,
  SettleOrderPayload
} from './schemas/order.js';

export {
  RUTA_DE_FOTO,
  buscarProductos,
  categoriaSchema,
  columnasDeCategoria,
  columnasDeGrupo,
  columnasDeProducto,
  columnasDeVariante,
  estaEnElMenu,
  filaDeCategoriaSchema,
  filaDeGrupoSchema,
  filaDeProductoSchema,
  filaDeVarianteSchema,
  grupoDeVariantesSchema,
  gruposDelProducto,
  loQueFaltaElegir,
  normalizarReferenciaDeFoto,
  nombreSchema,
  productoSchema,
  rutaDeFotoSchema,
  seMuestraLaCategoria,
  varianteSchema,
  yaHayUnGrupoLlamado
} from './schemas/catalogo.js';
export type {
  Categoria,
  ColumnasDeCategoria,
  ColumnasDeGrupo,
  ColumnasDeProducto,
  ColumnasDeVariante,
  GrupoConVariantes,
  GrupoDeVariantes,
  Producto,
  Variante
} from './schemas/catalogo.js';

// --- Reportes: todo se cuenta por dia de negocio (5.5) ---------------------
export {
  COMO_SE_DICE_EL_RECORTE,
  DIAS_MAXIMOS,
  RECORTES,
  comoSeLeeElDia,
  comoSeLeeElRango,
  correr,
  cuantosDias,
  diasDelRango,
  esDia,
  esRangoValido,
  queDiaCayo,
  primeroDelMes,
  rangoAnterior,
  rangoDe,
  serieCompleta
} from './reportes/rango.js';
export type { Rango, Recorte } from './reportes/rango.js';

export {
  efectivoDeLosPagos,
  filaDeDescuentoSchema,
  filaDeDiaSchema,
  filaDeEmpleadoVendedorSchema,
  filaDePagoSchema,
  filaDeProductoVendidoSchema,
  resumirElReporte
} from './schemas/reportes.js';
export type {
  DescuentoDelReporte,
  DiaDelReporte,
  EmpleadoDelReporte,
  PagoDelReporte,
  ProductoDelReporte,
  ResumenDelReporte
} from './schemas/reportes.js';

// --- Promociones: la mitad que valida (5.16) -------------------------------
export {
  PESO_DE_UNA_PROMO,
  columnasDePromocion,
  comoLaComeElMotor,
  comoSeEdita,
  diasDeLaSemana,
  filaDePromocionSchema,
  horaDelDiaSchema,
  promocionDelMotorSchema,
  promocionSchema,
  promotionRuleSchema
} from './schemas/promociones.js';
export type {
  ColumnasDePromocion,
  Promocion,
  PromocionQueLlega
} from './schemas/promociones.js';

// --- Empleados: el rastro que las pantallas tienen que poder leer (5.8) ----
export {
  empleadoSchema,
  filaDeEmpleadoSchema,
  nombreDelEmpleado
} from './schemas/empleados.js';
export type { Empleado } from './schemas/empleados.js';

// --- Recordatorios: una nota con hora, y sus cuatro avisos -----------------
export {
  CUANTOS_AVISOS,
  filaDeRecordatorioSchema,
  recordatorioParaGuardarSchema,
  recordatorioSchema
} from './schemas/recordatorios.js';
export type { Recordatorio, RecordatorioParaGuardar } from './schemas/recordatorios.js';

export {
  cambioDeEstadoPayloadSchema,
  esperaEnElMostrador,
  filaDelHistorialSchema,
  filaDeOrdenSchema,
  filaDeTicketSchema,
  minutosDeEspera,
  ordenDelTableroSchema,
  pasoDelHistorialSchema,
  ticketGuardadoSchema,
  totalVendido
} from './schemas/tablero.js';
export type {
  CambioDeEstadoPayload,
  OrdenDelTablero,
  PasoDelHistorial,
  TicketGuardado
} from './schemas/tablero.js';

export {
  descuentoNuevoSchema,
  lineaNuevaSchema,
  nuevaOrdenSchema,
  pagoNuevoSchema
} from './schemas/nuevaOrden.js';
export type {
  DescuentoNuevo,
  LineaNueva,
  NuevaOrden,
  PagoNuevo
} from './schemas/nuevaOrden.js';

// --- La caja (README 5.6) --------------------------------------------------
export {
  DENOMINACIONES,
  comoCierra,
  desgloseDelConteo,
  diferenciaDelArqueo,
  loQueDeberiaHaber,
  sumaDelDesglose,
  totalDelConteo
} from './caja/arqueo.js';
export type { ComoCierra, Conteo } from './caja/arqueo.js';

export {
  cashMovementPayloadSchema,
  closeShiftPayloadSchema,
  denominacionSchema,
  filaDeCuentaSchema,
  filaDeMovimientoSchema,
  filaDeSumaSchema,
  filaDeTurnoSchema,
  movimientoDeCajaSchema,
  openShiftPayloadSchema,
  turnoDeCajaSchema
} from './schemas/caja.js';
export type {
  CashMovementPayload,
  CloseShiftPayload,
  Denominacion,
  MovimientoDeCaja,
  OpenShiftPayload,
  TurnoDeCaja
} from './schemas/caja.js';

// --- Auth por PIN (README 5.8) ---------------------------------------------
export { LARGO_PIN, esPinCompleto, revisarPin } from './auth/pin.js';
export type { MotivoPinInvalido } from './auth/pin.js';

export {
  ITERACIONES_PBKDF2,
  hashDePin,
  pinCoincide,
  pinYaEstaEnUso,
  quienTienePin
} from './auth/hash.js';
