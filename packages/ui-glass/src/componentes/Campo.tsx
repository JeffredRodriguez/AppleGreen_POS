import { useId } from 'react';
import type { InputHTMLAttributes } from 'react';

export interface CampoProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'id'> {
  etiqueta: string;
  /** Si viene, el campo se marca invalido y el texto se anuncia al lector. */
  error?: string;
}

export function Campo({ etiqueta, error, ...resto }: CampoProps) {
  const id = useId();
  const idError = `${id}-error`;
  const invalido = error !== undefined && error.length > 0;

  return (
    <div className="campo" data-invalido={invalido ? 'si' : 'no'}>
      <label htmlFor={id}>{etiqueta}</label>
      <input
        className="campo-caja"
        id={id}
        aria-invalid={invalido || undefined}
        aria-describedby={invalido ? idError : undefined}
        {...resto}
      />
      {invalido ? (
        <span className="campo-error" id={idError} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
