import { describe, expect, it } from 'vitest';
import {
  cashMovementPayloadSchema,
  closeShiftPayloadSchema,
  openShiftPayloadSchema
} from './caja.js';

/**
 * LOS CONTRATOS DE LA CAJA, PROBADOS DEL LADO QUE FALLA BARATO.
 *
 * Todo lo que se rechaza aca se rechaza en el mostrador, con la persona
 * delante y la plata en la mano. Lo mismo rechazado por el servidor llega como
 * un elemento del buzon a las once de la noche, cuando ya nadie puede
 * recontar el cajon.
 */

const ID = {
  turno: '01930000-9999-7000-8000-000000000001',
  mov: '01930000-9999-7000-8000-000000000002',
  orden: '01930000-9999-7000-8000-000000000003'
};

const AHORA = '2026-09-01T17:00:00.000Z';

/** 50 000 contados de verdad: 4 de 10 000 y 2 de 5 000. */
const CINCUENTA_MIL = [
  { valor: 10000, cantidad: 4 },
  { valor: 5000, cantidad: 2 }
];

describe('abrir', () => {
  it('una apertura con su desglese cuadrado pasa', () => {
    const leido = openShiftPayloadSchema.safeParse({
      id: ID.turno,
      openedAt: AHORA,
      openingAmount: 50000,
      openingBreakdown: CINCUENTA_MIL
    });

    expect(leido.success).toBe(true);
  });

  it('un desglose que no suma el monto NO pasa', () => {
    // Es un error de tecleo de quien esta contando. Si se deja pasar, el turno
    // arranca con un numero que nadie va a poder auditar despues.
    const leido = openShiftPayloadSchema.safeParse({
      id: ID.turno,
      openedAt: AHORA,
      openingAmount: 50000,
      openingBreakdown: [{ valor: 10000, cantidad: 4 }] // 40 000
    });

    expect(leido.success).toBe(false);
    expect(leido.error?.issues[0]?.message).toMatch(/desglose de apertura/);
  });

  it('abrir con caja vacia es legitimo', () => {
    // Un negocio puede empezar el turno sin fondo. Cero no es un error.
    expect(
      openShiftPayloadSchema.safeParse({
        id: ID.turno,
        openedAt: AHORA,
        openingAmount: 0,
        openingBreakdown: []
      }).success
    ).toBe(true);
  });

  it('una apertura negativa no existe', () => {
    expect(
      openShiftPayloadSchema.safeParse({
        id: ID.turno,
        openedAt: AHORA,
        openingAmount: -1,
        openingBreakdown: []
      }).success
    ).toBe(false);
  });
});

describe('cerrar', () => {
  const cierre = {
    id: ID.turno,
    closedAt: AHORA,
    countedAmount: 50000,
    closingBreakdown: CINCUENTA_MIL
  };

  it('un cierre con su desglose cuadrado pasa', () => {
    expect(closeShiftPayloadSchema.safeParse(cierre).success).toBe(true);
  });

  it('un desglose de cierre que no suma NO pasa', () => {
    expect(
      closeShiftPayloadSchema.safeParse({
        ...cierre,
        closingBreakdown: [{ valor: 5000, cantidad: 2 }]
      }).success
    ).toBe(false);
  });

  it('lo ESPERADO no viaja: el cliente no puede decidirlo', () => {
    // Es la decision que sostiene el cierre diferido entero. Si el cliente
    // pudiera mandar su propio expected_amount, una venta que se quedo en el
    // buzon daria un arqueo que cuadra en la PC y no en los reportes.
    const leido = closeShiftPayloadSchema.parse({
      ...cierre,
      expectedAmount: 999999,
      cashSales: 999999,
      difference: 42
    });

    expect(leido).not.toHaveProperty('expectedAmount');
    expect(leido).not.toHaveProperty('cashSales');
    expect(leido).not.toHaveProperty('difference');
  });
});

describe('mover plata', () => {
  const base = {
    id: ID.mov,
    shiftId: ID.turno,
    reason: 'cambio para el turno',
    createdAt: AHORA
  };

  it("'add' entra positivo", () => {
    expect(
      cashMovementPayloadSchema.safeParse({ ...base, kind: 'add', amount: 20000 }).success
    ).toBe(true);
  });

  it("'drop' y 'payout' salen negativos", () => {
    expect(
      cashMovementPayloadSchema.safeParse({ ...base, kind: 'drop', amount: -20000 }).success
    ).toBe(true);
    expect(
      cashMovementPayloadSchema.safeParse({
        ...base,
        kind: 'payout',
        amount: -9900,
        orderId: ID.orden
      }).success
    ).toBe(true);
  });

  it('el signo al reves se rechaza aca y no en el servidor', () => {
    // El mismo CHECK que tiene la tabla (cash_movements_signo_segun_kind). Con
    // el signo garantizado, el total del turno es sum(amount) y no un `case`
    // por tipo repetido en cada consulta.
    expect(
      cashMovementPayloadSchema.safeParse({ ...base, kind: 'add', amount: -1 }).success
    ).toBe(false);
    expect(
      cashMovementPayloadSchema.safeParse({ ...base, kind: 'drop', amount: 1 }).success
    ).toBe(false);
  });

  it('un movimiento de cero no movio nada', () => {
    for (const kind of ['add', 'drop', 'payout']) {
      expect(cashMovementPayloadSchema.safeParse({ ...base, kind, amount: 0 }).success).toBe(
        false
      );
    }
  });

  it('sin motivo no hay auditoria', () => {
    expect(
      cashMovementPayloadSchema.safeParse({
        ...base,
        reason: '',
        kind: 'add',
        amount: 100
      }).success
    ).toBe(false);
  });
});
