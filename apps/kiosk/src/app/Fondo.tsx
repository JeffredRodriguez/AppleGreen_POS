/**
 * El fondo de la aplicacion.
 *
 * Tres capas y una vineta, sin un solo hijo con contenido: existe para que el
 * cristal tenga algo debajo. Los detalles y el porque de cada decision estan
 * en fondo.css.
 */
export function Fondo() {
  return (
    <div className="fondo" aria-hidden="true">
      <div className="fondo-velo fondo-velo-1" />
      <div className="fondo-velo fondo-velo-2" />
      <div className="fondo-velo fondo-velo-3" />
    </div>
  );
}
