import { describe, expect, it } from 'vitest';
import { ORDER_STATUSES, canTransition, nextStatuses } from './transitions.js';
import type { OrderStatus } from './transitions.js';

const TODOS = [...ORDER_STATUSES];

describe('la tabla de transiciones', () => {
  it('deja avanzar una orden por el camino normal', () => {
    expect(canTransition('pending', 'preparing', 'employee')).toBe(true);
    expect(canTransition('preparing', 'ready', 'employee')).toBe(true);
    expect(canTransition('ready', 'delivered', 'employee')).toBe(true);
  });

  /**
   * `delivered` ES EL FINAL DEL CAMINO BUENO.
   *
   * Sin el, la unica forma de sacar del tablero una orden que el cliente ya se
   * llevo era ANULARLA — o sea, contarla como una perdida y devolver la plata.
   * Es el error que el README 5.12 existe para evitar, y el tablero lo estaba
   * empujando.
   */
  it('deja anular desde cualquier estado, incluida una entregada', () => {
    expect(canTransition('pending', 'cancelled', 'employee')).toBe(true);
    expect(canTransition('preparing', 'cancelled', 'employee')).toBe(true);
    expect(canTransition('ready', 'cancelled', 'employee')).toBe(true);
    // La comida salio mal y el cliente vuelve: prohibirlo dejaria ese error
    // sin ninguna salida contable.
    expect(canTransition('delivered', 'cancelled', 'employee')).toBe(true);
  });

  /**
   * SALTARSE UN PASO ES LEGAL, y tiene un caso concreto: la cuenta que se cobra
   * con tres rondas todavia en `pending`. Se entregaron las tres juntas cuando
   * el cliente se levanto; obligarlas a pasar por `preparing` y `ready` serian
   * seis toques para escribir un rastro que no ocurrio asi.
   */
  it('deja saltarse un paso', () => {
    expect(canTransition('pending', 'ready', 'employee')).toBe(true);
    expect(canTransition('pending', 'delivered', 'employee')).toBe(true);
    expect(canTransition('preparing', 'delivered', 'employee')).toBe(true);
  });

  /**
   * Y RETROCEDER TAMBIEN, que es la razon por la que esto cambio.
   *
   * Quien toca "Empezar" en la orden equivocada —dos tarjetas seguidas, un
   * mostrador lleno— no tenia NINGUNA forma de arreglarlo: la orden quedaba en
   * preparacion para siempre, o habia que anularla y devolver la plata por un
   * toque de mas. Son estados de COCINA, no de dinero.
   */
  it('deja volver atras, que es como se corrige un toque de mas', () => {
    expect(canTransition('ready', 'preparing', 'employee')).toBe(true);
    expect(canTransition('preparing', 'pending', 'employee')).toBe(true);
    expect(canTransition('delivered', 'pending', 'employee')).toBe(true);
  });

  /** Los cuatro vivos van a los otros tres, y a anular. Ni uno menos. */
  it('desde un estado vivo se llega a todos los demas', () => {
    const VIVOS: OrderStatus[] = ['pending', 'preparing', 'ready', 'delivered'];
    for (const desde of VIVOS) {
      for (const hasta of [...VIVOS, 'cancelled' as OrderStatus]) {
        expect(canTransition(desde, hasta, 'employee')).toBe(desde !== hasta);
      }
    }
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
    for (const desde of ['pending', 'preparing', 'ready', 'delivered'] as OrderStatus[]) {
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
