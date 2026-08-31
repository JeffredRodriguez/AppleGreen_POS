import { describe, expect, it } from 'vitest';
import { ORDER_STATUSES, canTransition, nextStatuses } from './transitions.js';
import type { OrderStatus } from './transitions.js';

const TODOS = [...ORDER_STATUSES];

describe('la tabla de transiciones', () => {
  it('deja avanzar una orden por el camino normal', () => {
    expect(canTransition('pending', 'preparing', 'employee')).toBe(true);
    expect(canTransition('preparing', 'ready', 'employee')).toBe(true);
  });

  it('deja anular desde cualquier estado vivo', () => {
    expect(canTransition('pending', 'cancelled', 'employee')).toBe(true);
    expect(canTransition('preparing', 'cancelled', 'employee')).toBe(true);
    expect(canTransition('ready', 'cancelled', 'employee')).toBe(true);
  });

  it('no deja saltarse un paso', () => {
    expect(canTransition('pending', 'ready', 'employee')).toBe(false);
  });

  it('no deja retroceder', () => {
    expect(canTransition('ready', 'preparing', 'employee')).toBe(false);
    expect(canTransition('preparing', 'pending', 'employee')).toBe(false);
  });

  it('no deja quedarse en el mismo estado', () => {
    for (const estado of TODOS) {
      expect(canTransition(estado, estado, 'employee')).toBe(false);
    }
  });
});

describe('una orden anulada no revive', () => {
  it('no sale de cancelled hacia ningun estado', () => {
    for (const destino of TODOS) {
      expect(canTransition('cancelled', destino, 'owner')).toBe(false);
    }
  });

  it('no tiene destinos', () => {
    expect(nextStatuses('cancelled')).toEqual([]);
  });

  it('es lo que impide que un evento de sync atrasado la traiga de vuelta', () => {
    // El caso real: se emitio 'preparing' antes de la anulacion y llega despues.
    expect(canTransition('cancelled', 'preparing', 'owner')).toBe(false);
  });
});

describe('los dos roles hacen lo mismo', () => {
  it('el empleado anula igual que el dueño', () => {
    for (const desde of ['pending', 'preparing', 'ready'] as OrderStatus[]) {
      expect(canTransition(desde, 'cancelled', 'employee')).toBe(
        canTransition(desde, 'cancelled', 'owner')
      );
    }
  });
});

describe('falla cerrado', () => {
  it('un rol desconocido no mueve nada', () => {
    expect(canTransition('pending', 'preparing', 'supervisor')).toBe(false);
    expect(canTransition('pending', 'cancelled', 'supervisor')).toBe(false);
  });

  it('un estado que no existe no es origen ni destino', () => {
    expect(canTransition('entregada', 'ready', 'owner')).toBe(false);
    expect(canTransition('ready', 'entregada', 'owner')).toBe(false);
    expect(nextStatuses('entregada')).toEqual([]);
  });
});

describe('nextStatuses', () => {
  it('coincide con lo que canTransition acepta, para los cuatro estados', () => {
    for (const desde of TODOS) {
      const aceptados = TODOS.filter((hasta) => canTransition(desde, hasta, 'owner'));

      expect([...nextStatuses(desde)].sort()).toEqual(aceptados.sort());
    }
  });
});
