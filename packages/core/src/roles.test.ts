import { describe, expect, it } from 'vitest';
import { AREAS, CAPABILITIES, ROLES, areasFor, can, canSee } from './roles.js';

describe('la matriz es casi plana', () => {
  it('da el mismo resultado a los dos roles en todo salvo empleados', () => {
    const difieren = CAPABILITIES.filter((c) => can('owner', c) !== can('employee', c));

    // Si esta lista crece, alguien le apreto un permiso al empleado. Que sea a
    // proposito y con el porque escrito, no de arrastre (README 5.8).
    expect(difieren).toEqual(['manage-employees', 'change-any-pin']);
  });

  it('deja a los dos roles entrar a las siete areas', () => {
    for (const area of AREAS) {
      expect(canSee('owner', area)).toBe(true);
      expect(canSee('employee', area)).toBe(true);
    }
  });
});

describe('lo unico que es solo del dueño', () => {
  it('el empleado no gestiona empleados', () => {
    expect(can('employee', 'manage-employees')).toBe(false);
  });

  it('el empleado no cambia el PIN de nadie', () => {
    expect(can('employee', 'change-any-pin')).toBe(false);
  });

  it('el dueño si puede las dos', () => {
    expect(can('owner', 'manage-employees')).toBe(true);
    expect(can('owner', 'change-any-pin')).toBe(true);
  });
});

describe('lo que el empleado SI puede', () => {
  it('editar precios, anular, y abrir y cerrar turno', () => {
    expect(can('employee', 'edit-prices')).toBe(true);
    expect(can('employee', 'void-order')).toBe(true);
    expect(can('employee', 'open-shift')).toBe(true);
    expect(can('employee', 'close-shift')).toBe(true);
  });

  it('aplicar un descuento, que queda firmado con applied_by', () => {
    expect(can('employee', 'apply-discount')).toBe(true);
  });

  it('ver los reportes', () => {
    expect(canSee('employee', 'reports')).toBe(true);
  });
});

describe('falla cerrado', () => {
  it('un rol desconocido no obtiene ningun permiso', () => {
    for (const c of CAPABILITIES) {
      expect(can('supervisor', c)).toBe(false);
    }
    for (const a of AREAS) {
      expect(canSee('supervisor', a)).toBe(false);
    }
    expect(areasFor('supervisor')).toEqual([]);
  });

  it('una cadena vacia tampoco es un rol', () => {
    expect(can('', 'void-order')).toBe(false);
    expect(canSee('', 'orders')).toBe(false);
  });

  it('una capacidad que no existe se niega en vez de asumirse', () => {
    expect(can('owner', 'borrar-la-base')).toBe(false);
  });

  it('un area que no existe no se puede ver', () => {
    expect(canSee('owner', 'contabilidad')).toBe(false);
  });
});

describe('areasFor', () => {
  it('devuelve las siete areas en el orden de la matriz', () => {
    expect(areasFor('employee')).toEqual([...AREAS]);
  });

  it('cubre los dos roles declarados', () => {
    for (const role of ROLES) {
      expect(areasFor(role)).toHaveLength(AREAS.length);
    }
  });
});
