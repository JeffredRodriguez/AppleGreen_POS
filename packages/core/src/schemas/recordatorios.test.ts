import { describe, expect, it } from 'vitest';
import { filaDeRecordatorioSchema, recordatorioParaGuardarSchema } from './recordatorios.js';

/**
 * LOS RECORDATORIOS, EN LA FRONTERA.
 *
 * Lo que se rechaza acá se rechaza en la pantalla, con la persona delante. Lo
 * mismo rechazado por el CHECK de la migración llega como un elemento del buzón
 * horas después — y un recordatorio que no subió es uno que la otra PC no
 * avisa.
 */

const ID = '01930000-aaaa-7000-8000-000000000001';
const MEDIODIA = '2026-09-22T18:00:00.000Z';

describe('lo que se puede guardar', () => {
  it('un recordatorio con texto, fecha y sin avisos pasa', () => {
    const leido = recordatorioParaGuardarSchema.safeParse({
      id: ID,
      texto: 'Pagar el alquiler',
      cuando: MEDIODIA,
      avisado: 0
    });
    expect(leido.success).toBe(true);
  });

  it('el texto se recorta: los espacios de más no viajan', () => {
    const leido = recordatorioParaGuardarSchema.safeParse({
      id: ID,
      texto: '   Pagar el agua  ',
      cuando: MEDIODIA,
      avisado: 0
    });
    expect(leido.data?.texto).toBe('Pagar el agua');
  });

  /** Un recordatorio sin texto no recuerda nada, y el CHECK dice lo mismo. */
  it('sin texto no se guarda, tampoco con solo espacios', () => {
    for (const texto of ['', '    ']) {
      expect(
        recordatorioParaGuardarSchema.safeParse({ id: ID, texto, cuando: MEDIODIA, avisado: 0 })
          .success
      ).toBe(false);
    }
  });

  /**
   * CUATRO AVISOS, NI UNO MÁS. Un contador fuera de rango no es un aviso de
   * más: es un contador roto que dejaría de frenar los repetidos, o los
   * frenaría todos.
   */
  it('el contador de avisos va de 0 a 4', () => {
    for (const avisado of [-1, 5]) {
      expect(
        recordatorioParaGuardarSchema.safeParse({
          id: ID,
          texto: 'Patente',
          cuando: MEDIODIA,
          avisado
        }).success
      ).toBe(false);
    }
  });

  it('una fecha que no es un instante no se guarda', () => {
    expect(
      recordatorioParaGuardarSchema.safeParse({
        id: ID,
        texto: 'Patente',
        cuando: 'el 22',
        avisado: 0
      }).success
    ).toBe(false);
  });
});

describe('la fila de la réplica', () => {
  const fila = {
    id: ID,
    title: 'Pagar el alquiler',
    due_at: MEDIODIA,
    notified: 2,
    done_at: null,
    created_by: '01930000-bbbb-7000-8000-000000000001',
    deleted_at: null
  };

  it('se lee en el idioma de la pantalla', () => {
    expect(filaDeRecordatorioSchema.parse(fila)).toEqual({
      id: ID,
      texto: 'Pagar el alquiler',
      cuando: MEDIODIA,
      avisado: 2,
      hechoEn: null,
      creadoPor: fila.created_by,
      eliminado: false
    });
  });

  /**
   * UN CONTADOR NULO SE LEE COMO CERO, y es la única lectura que no pierde un
   * aviso. Leerlo como cuatro los perdería todos, en silencio.
   */
  it('un contador nulo es "no se avisó nada todavía"', () => {
    expect(filaDeRecordatorioSchema.parse({ ...fila, notified: null }).avisado).toBe(0);
  });

  /** Lo eliminado baja —el filtro vive en el dominio— y llega marcado. */
  it('una fila eliminada llega marcada, no escondida', () => {
    expect(
      filaDeRecordatorioSchema.parse({ ...fila, deleted_at: '2026-09-12T15:00:00.000Z' }).eliminado
    ).toBe(true);
  });

  /** Nombra sus columnas: una de más es una consulta que se aflojó sin querer. */
  it('una columna de más no pasa', () => {
    expect(filaDeRecordatorioSchema.safeParse({ ...fila, pin_hash: 'x' }).success).toBe(false);
  });
});
