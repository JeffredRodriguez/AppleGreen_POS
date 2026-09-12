import { useState } from 'react';
import { Panel } from '@agk/ui-glass';
import type { Recordatorio, RecordatorioParaGuardar } from '@agk/core';
import { escribir } from '../../shared/datos/index.js';
import type { Consulta } from '../../shared/datos/index.js';
import { Recordatorios } from './Recordatorios.js';

/**
 * LOS RECORDATORIOS, ENCHUFADOS.
 *
 * La mitad que escribe en la réplica. El dibujo entero está en
 * `Recordatorios`, que no sabe de IPC — la misma costura que `LaCaja` y
 * `Productos`, por la misma razón: poder mirarla en el banco.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LA CONSULTA NO SE ABRE ACÁ: LLEGA DE ARRIBA.
 *
 * Los recordatorios los necesita el cromo aunque esta vista no esté montada
 * —los avisos que flotan, la insignia de la barra—, así que `App` ya los está
 * mirando. Abrir otra suscripción acá serían dos por lo mismo, y peor: dos
 * copias de la misma lista que emiten en momentos distintos, con la insignia
 * diciendo una cosa y la lista otra durante un parpadeo.
 * ────────────────────────────────────────────────────────────────────────────
 */

export interface LosRecordatoriosProps {
  /** La consulta que ya tiene abierta `App`, con sus tres estados. */
  recordatorios: Consulta<Recordatorio>;
  /** El reloj CORREGIDO. Lo tiene el shell, que es quien conoce el desfase. */
  ahora: () => Date;
}

export function LosRecordatorios({ recordatorios, ahora }: LosRecordatoriosProps) {
  const [aviso, setAviso] = useState('');

  if (recordatorios.estado === 'cargando') {
    return (
      <div className="recordatorios">
        <h1>Recordatorios</h1>
        <Panel>
          <p>Abriendo los recordatorios…</p>
        </Panel>
      </div>
    );
  }

  if (recordatorios.estado === 'sin-datos') {
    return (
      <div className="recordatorios">
        <h1>Recordatorios</h1>
        <Panel>
          {/* El motivo ya viene escrito como una frase entera desde el puente.
              Y se dice en vez de dibujar una lista vacía: "no hay nada anotado"
              es una frase que AFIRMA algo, y puede ser falsa. */}
          <p>{recordatorios.motivo}</p>
        </Panel>
      </div>
    );
  }

  const hacer = (operacion: unknown): void => {
    setAviso('');
    void escribir(operacion).then((r) => {
      if (!r.ok) setAviso(r.motivo);
    });
  };

  return (
    <Recordatorios
      recordatorios={recordatorios.filas}
      ahora={ahora}
      aviso={aviso}
      alGuardar={(recordatorio: RecordatorioParaGuardar) =>
        hacer({ nombre: 'guardarRecordatorio', recordatorio })
      }
      alMarcar={(id, hecho) => hacer({ nombre: 'recordatorioHecho', id, hecho })}
      alEliminar={(id) => hacer({ nombre: 'eliminarRecordatorio', id })}
    />
  );
}
