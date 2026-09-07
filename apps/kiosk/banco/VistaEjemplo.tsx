import { Boton, Cifra, Estado, Panel } from '@agk/ui-glass';

/**
 * Una vista de mentira, con un trabajo de verdad: probar que NO dibuja cromo.
 *
 * No sabe que existe una barra lateral, no sabe su ancho y no pone margenes
 * para esquivarla. Por eso se ve igual en los dos shells sin tocar una linea,
 * que es toda la razon de que el contrato exista.
 */
export function VistaEjemplo() {
  return (
    <div className="vista">
      <div className="vista-cabecera">
        <h1>Tomar orden</h1>
        <Estado forma="punto" tono="aviso">
          <b>3</b>&nbsp;sin subir
        </Estado>
      </div>

      <div className="vista-columnas">
        <div className="rejilla">
          {PRODUCTOS.map((p) => (
            <Panel key={p.nombre}>
              <div className="producto">
                <span className="producto-nombre">{p.nombre}</span>
                <Cifra>{p.precio}</Cifra>
              </div>
            </Panel>
          ))}
        </div>

        <Panel>
          <div className="orden">
            <header>
              <strong>Orden en curso</strong>
              <Cifra tamano="tenue">Orden 42</Cifra>
            </header>

            {LINEAS.map((l) => (
              <div className="linea" key={l.nombre}>
                <Cifra tamano="tenue">{l.cantidad}</Cifra>
                <span className="nombre">
                  {l.nombre}
                  <small>{l.detalle}</small>
                </span>
                <Cifra>{l.monto}</Cifra>
              </div>
            ))}

            <div className="totales">
              <div className="fila-total">
                <span>Subtotal</span>
                <Cifra>9 900</Cifra>
              </div>
              <div className="fila-total">
                <span>Descuento 2x1</span>
                <Cifra>−1 900</Cifra>
              </div>
              <div className="fila-total grande">
                <span>Total</span>
                <Cifra tamano="total">8 000</Cifra>
              </div>
            </div>

            <Boton variante="acento" peso="principal" ancho="completo">
              Cobrar
            </Boton>
          </div>
        </Panel>
      </div>
    </div>
  );
}

const PRODUCTOS = [
  { nombre: 'Colibrí Morado', precio: '2 500' },
  { nombre: 'Proteínico', precio: '1 600' },
  { nombre: 'Cono de Helado', precio: '500' },
  { nombre: 'Galleta', precio: '150' },
  { nombre: 'Café', precio: '350' },
  { nombre: 'Batido Verde', precio: '2 500' }
];

const LINEAS = [
  { cantidad: '2', nombre: 'Colibrí Morado', detalle: 'Extra grande · chantilly', monto: '7 300' },
  { cantidad: '1', nombre: 'Proteínico', detalle: 'Grande', monto: '1 600' },
  { cantidad: '1', nombre: 'Cono de Helado', detalle: '2 bolas · vainilla, chocolate', monto: '1 000' }
];
