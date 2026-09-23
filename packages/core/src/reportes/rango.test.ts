import { describe, expect, it } from 'vitest';
import {
  COMO_SE_DICE_EL_RECORTE,
  DIAS_MAXIMOS,
  RECORTES,
  comoSeLeeElDia,
  comoSeLeeElRango,
  correr,
  cuantosDias,
  diasDelRango,
  esRangoValido,
  primeroDelMes,
  queDiaCayo,
  rangoAnterior,
  rangoDe,
  serieCompleta
} from './rango.js';
import { resumirElReporte } from '../schemas/reportes.js';
import type { DiaDelReporte } from '../schemas/reportes.js';

/**
 * EL RANGO DE UN REPORTE (TESTING capa 1).
 *
 * Todo se cuenta por dia de negocio y nunca por fecha de calendario. Un reporte
 * que corre un dia no se ve roto: se ve como un dia flojo seguido de uno bueno,
 * y no cuadra con el arqueo del turno que cobro esas ventas.
 */

const HOY = '2026-09-02';

describe('correr dias', () => {
  it('un dia para atras y uno para adelante', () => {
    expect(correr(HOY, -1)).toBe('2026-09-01');
    expect(correr(HOY, 1)).toBe('2026-09-03');
  });

  /* `Date.UTC` como calculadora de calendario: los meses y los bisiestos los
     hace ella, no una resta de 86 400 000 milisegundos. */
  it('cruza el fin de mes', () => {
    expect(correr('2026-09-01', -1)).toBe('2026-08-31');
    expect(correr('2026-08-31', 1)).toBe('2026-09-01');
  });

  it('cruza el fin de año', () => {
    expect(correr('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('sabe de bisiestos', () => {
    expect(correr('2028-03-01', -1)).toBe('2028-02-29');
    expect(correr('2026-03-01', -1)).toBe('2026-02-28');
  });

  /**
   * NO PASA POR NINGUNA ZONA HORARIA.
   *
   * Convertir el dia a un instante para restarle 24 horas es como se pierde un
   * dia dos veces al año en los paises que cambian la hora — y ademas mete la
   * zona de la maquina en un dato que ya no la tiene.
   */
  it('correr cero dias devuelve el mismo dia', () => {
    expect(correr(HOY, 0)).toBe(HOY);
    expect(correr('2026-01-01', 0)).toBe('2026-01-01');
    expect(correr('2026-12-31', 0)).toBe('2026-12-31');
  });
});

describe('los recortes', () => {
  it('hoy es un solo dia', () => {
    expect(rangoDe('hoy', HOY)).toEqual({ desde: HOY, hasta: HOY });
  });

  it('ayer es un solo dia, el anterior', () => {
    expect(rangoDe('ayer', HOY)).toEqual({ desde: '2026-09-01', hasta: '2026-09-01' });
  });

  /* SEIS hacia atras mas hoy son siete dias. Restar siete da ocho. */
  it('siete dias son siete, no ocho', () => {
    const r = rangoDe('sieteDias', HOY);
    expect(r).toEqual({ desde: '2026-08-27', hasta: HOY });
    expect(cuantosDias(r)).toBe(7);
  });

  it('el mes arranca el primero, no hace 30 dias', () => {
    expect(rangoDe('mes', HOY)).toEqual({ desde: '2026-09-01', hasta: HOY });
    expect(primeroDelMes('2026-02-17')).toBe('2026-02-01');
  });

  it('el primer dia del mes deja un rango de un dia, no vacio', () => {
    expect(cuantosDias(rangoDe('mes', '2026-09-01'))).toBe(1);
  });

  it('los cuatro recortes tienen como se dicen', () => {
    for (const r of RECORTES) expect(COMO_SE_DICE_EL_RECORTE[r]).toBeTruthy();
  });
});

describe('un rango valido', () => {
  it('los dos extremos entran', () => {
    expect(cuantosDias({ desde: HOY, hasta: HOY })).toBe(1);
    expect(cuantosDias({ desde: '2026-09-01', hasta: '2026-09-02' })).toBe(2);
  });

  it('al reves no vale', () => {
    expect(esRangoValido({ desde: '2026-09-02', hasta: '2026-09-01' })).toBe(false);
    expect(diasDelRango({ desde: '2026-09-02', hasta: '2026-09-01' })).toEqual([]);
  });

  it('lo que no tiene forma de dia no vale', () => {
    expect(esRangoValido({ desde: 'ayer', hasta: HOY })).toBe(false);
    expect(esRangoValido({ desde: '2026-9-2', hasta: HOY })).toBe(false);
  });

  /**
   * El tope no es una optimizacion: es lo que impide que un año mal tecleado
   * —'2926' en vez de '2026'— arme trescientos mil elementos y congele la
   * pantalla mientras alguien escribe.
   */
  it('un rango absurdo se corta en el tope', () => {
    const dias = diasDelRango({ desde: '2026-01-01', hasta: '2926-01-01' });
    expect(dias).toHaveLength(DIAS_MAXIMOS);
  });
});

describe('la serie completa', () => {
  const vacio = (dia: string): DiaDelReporte => ({
    dia,
    ordenes: 0,
    anuladas: 0,
    total: 0,
    descuentos: 0,
    cuentas: 0
  });

  /**
   * UN DIA SIN VENTAS TIENE QUE APARECER.
   *
   * Si falta, no se lee como "ese dia cerramos": se lee como que el reporte se
   * salto una fila, y la comparacion con el renglon de al lado queda contra un
   * dia que no es el anterior.
   */
  it('rellena con cero los dias que no vinieron', () => {
    const serie = serieCompleta(
      { desde: '2026-09-01', hasta: '2026-09-03' },
      [{ dia: '2026-09-02', ordenes: 3, anuladas: 0, total: 9000, descuentos: 0, cuentas: 0 }],
      vacio
    );

    expect(serie.map((d) => d.dia)).toEqual(['2026-09-01', '2026-09-02', '2026-09-03']);
    expect(serie.map((d) => d.total)).toEqual([0, 9000, 0]);
  });

  it('respeta el orden del rango aunque la base devuelva otro', () => {
    const serie = serieCompleta(
      { desde: '2026-09-01', hasta: '2026-09-02' },
      [
        { dia: '2026-09-02', ordenes: 1, anuladas: 0, total: 1, descuentos: 0, cuentas: 0 },
        { dia: '2026-09-01', ordenes: 2, anuladas: 0, total: 2, descuentos: 0, cuentas: 0 }
      ],
      vacio
    );
    expect(serie.map((d) => d.total)).toEqual([2, 1]);
  });
});

describe('como se lee', () => {
  /**
   * SE ARMA A MANO Y NO CON `toLocaleDateString`.
   *
   * Ese recibe un `Date` —un INSTANTE— y lo formatea en la zona de la maquina:
   * '2026-09-02' leido como medianoche UTC se muestra "1 de septiembre" en
   * Costa Rica. Un dia entero corrido, en el titulo del reporte.
   */
  it('un dia se lee sin pasar por ninguna zona horaria', () => {
    expect(comoSeLeeElDia('2026-09-02')).toBe('2 de septiembre');
    expect(comoSeLeeElDia('2026-01-01')).toBe('1 de enero');
    expect(comoSeLeeElDia('2026-12-31')).toBe('31 de diciembre');
  });

  it('un dia sin forma no rompe el titulo', () => {
    expect(comoSeLeeElDia('mañana')).toBe('—');
  });

  it('un rango de un dia no dice "del X al X"', () => {
    expect(comoSeLeeElRango({ desde: HOY, hasta: HOY })).toBe('2 de septiembre');
  });

  it('un rango de varios se lee de corrido', () => {
    expect(comoSeLeeElRango({ desde: '2026-08-27', hasta: '2026-09-02' })).toBe(
      'del 27 de agosto al 2 de septiembre'
    );
  });
});

describe('el resumen del rango', () => {
  const dia = (total: number, ordenes: number, anuladas = 0): DiaDelReporte => ({
    dia: HOY,
    ordenes,
    anuladas,
    total,
    descuentos: 0,
    cuentas: 0
  });

  /**
   * EL TOTAL SE SUMA DESDE LOS DIAS, no con otra consulta.
   *
   * Dos consultas que cuentan lo mismo con dos `where` distintos es como el
   * total de arriba deja de coincidir con la suma de la tabla de abajo, y eso
   * lo nota cualquiera.
   */
  it('suma los dias', () => {
    const r = resumirElReporte([dia(9000, 3), dia(6000, 2, 1)]);
    expect(r.total).toBe(15000);
    expect(r.ordenes).toBe(5);
    expect(r.anuladas).toBe(1);
  });

  it('el promedio se redondea al colon', () => {
    expect(resumirElReporte([dia(10000, 3)]).promedio).toBe(3333);
  });

  /* Cero ordenes es cero, no NaN: un dia sin ventas tiene que poder dibujarse. */
  it('sin ordenes el promedio es cero y no NaN', () => {
    expect(resumirElReporte([]).promedio).toBe(0);
    expect(resumirElReporte([dia(0, 0)]).promedio).toBe(0);
  });
});

/**
 * EL MISMO RANGO PERO EL ANTERIOR (TESTING capa 1).
 *
 * Es lo que convierte un total en una respuesta, asi que equivocarlo no se ve
 * como un error: se ve como un mes malo. Y la trampa esta en los bordes — un
 * dia de solapamiento y la comparacion cuenta dos veces la misma venta.
 */
describe('rangoAnterior', () => {
  it('son los mismos dias, pegados atras', () => {
    expect(rangoAnterior({ desde: '2026-08-27', hasta: '2026-09-02' })).toEqual({
      desde: '2026-08-20',
      hasta: '2026-08-26'
    });
  });

  it('de un solo dia es el dia de antes', () => {
    expect(rangoAnterior({ desde: '2026-09-02', hasta: '2026-09-02' })).toEqual({
      desde: '2026-09-01',
      hasta: '2026-09-01'
    });
  });

  /*
   * NI UN DIA DE SOLAPE NI UN DIA DE HUECO. El anterior termina justo el dia
   * antes del primero, y tiene exactamente la misma cantidad de dias: con un
   * dia compartido, esa venta se cuenta en los dos lados de la comparacion.
   */
  it('no se solapa ni deja hueco, y mide lo mismo', () => {
    const rango = { desde: '2026-09-01', hasta: '2026-09-23' };
    const antes = rangoAnterior(rango);
    expect(antes).not.toBeNull();
    if (antes === null) return;
    expect(correr(antes.hasta, 1)).toBe(rango.desde);
    expect(cuantosDias(antes)).toBe(cuantosDias(rango));
  });

  /* Un mes empezado se compara contra los MISMOS dias, no contra un mes. */
  it('un mes a medias se compara contra esa misma cantidad de dias', () => {
    const rango = rangoDe('mes', '2026-09-12'); // 12 dias
    const antes = rangoAnterior(rango);
    expect(cuantosDias(rango)).toBe(12);
    expect(antes).toEqual({ desde: '2026-08-20', hasta: '2026-08-31' });
  });

  it('un rango al reves no tiene anterior', () => {
    expect(rangoAnterior({ desde: '2026-09-10', hasta: '2026-09-01' })).toBeNull();
    expect(rangoAnterior({ desde: 'ayer', hasta: 'hoy' })).toBeNull();
  });
});

describe('queDiaCayo', () => {
  /* 2026-09-23 es miercoles. Se lee en el calendario, no en la zona local. */
  it('dice el dia de la semana', () => {
    expect(queDiaCayo('2026-09-23')).toBe('mié');
    expect(queDiaCayo('2026-09-20')).toBe('dom');
    expect(queDiaCayo('2026-09-26')).toBe('sáb');
  });

  it('lo que no es un dia no tiene semana', () => {
    expect(queDiaCayo('')).toBe('');
    expect(queDiaCayo('2026-9-3')).toBe('');
  });
});
