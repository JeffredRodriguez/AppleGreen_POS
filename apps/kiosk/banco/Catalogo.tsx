import { Boton, Campo, Cifra, Cristal, Estado, Panel } from '@agk/ui-glass';

const NEUTROS = ['00', '05', '10', '20', '30', '40', '50', '70', '90'];
const ACENTOS = ['30', '50', '60', '70', '85'];
const RADIOS = ['ajustado', 'control', 'panel', 'flotante'];

const CRISTALES = [
  { v: 'sutil', titulo: 'Sutil — el elegido', texto: 'El degradado del fondo se lee a través y conserva su dirección: se ve de dónde viene la luz.', medida: 'blur 12 · tinte 7% · brillo 28%' },
  { v: 'presente', titulo: 'Presente', texto: 'El fondo se aplana en una sola masa de luz. Es vidrio grueso, y el borde superior se ve como un canto iluminado.', medida: 'blur 30 · tinte 20% · brillo 66%' },
  { v: 'solido', titulo: 'Sólido', texto: 'Sin blur, sin brillo, sin sombra. La salida de emergencia si la PC del negocio no aguanta (README 5.10).', medida: 'blur 0 · sin sombra' }
];

/**
 * El catalogo del kit. Son los componentes DE VERDAD, importados de
 * @agk/ui-glass — no una copia de sus estilos. Un banco que copia muestra algo
 * que la app no renderiza, que es la unica forma en que hace dano.
 */
export function Catalogo() {
  return (
    <div className="hoja">
      <header>
        <h1>Banco de pruebas</h1>
        <p className="dato">
          Todo lo de abajo son los componentes reales del kit. Mové los ejes de arriba y fijate
          qué cambia y qué no.
        </p>
      </header>

      <section>
        <h2>Rampa de neutros</h2>
        <p className="dato">
          Derivada de <code>--marca-hue</code> con OKLCH. Ninguno es gris puro: todos llevan matiz
          del verde de marca, que es lo que evita que una interfaz oscura se vea muerta.
        </p>
        <div className="rampa">
          {NEUTROS.map((n) => (
            <div key={n} className="paso" style={{ background: `var(--n-${n})`, color: Number(n) < 40 ? 'var(--n-90)' : 'var(--n-00)' }}>
              {n}
            </div>
          ))}
        </div>

        <h2 className="separado">Rampa de acento</h2>
        <p className="dato">El verde hoja del logo. Un solo acento: si hay dos, no hay ninguno.</p>
        <div className="rampa">
          {ACENTOS.map((a) => (
            <div key={a} className="paso" style={{ background: `var(--a-${a})`, color: 'var(--n-00)' }}>
              {a}
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2>Los tres cristales, al mismo tiempo</h2>
        <p className="dato">
          Las tres variantes sobre el mismo fondo, sin alternar. Cada tarjeta lleva su propio{' '}
          <code>data-cristal</code>: los ejes son atributos, no <code>:root</code>, así que
          funcionan en cualquier elemento. Estas tres <strong>no</strong> responden al selector de
          arriba — están fijas a propósito, para poder compararlas.
        </p>
        <div className="trio">
          {CRISTALES.map((c) => (
            <div key={c.v} data-cristal={c.v}>
              <Cristal className="vidrio">
                <h3>{c.titulo}</h3>
                <p className="dato">{c.texto}</p>
                <div className="medida">{c.medida}</div>
              </Cristal>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2>Mapa de capas</h2>
        <p className="dato">
          Decisión cerrada: <strong>el cristal es del cromo</strong> — shell y modales. Todo lo que
          vive dentro del área de contenido es <code>&lt;Panel&gt;</code> y se separa por
          contraste. Presupuesto: 1 frontera de blur en reposo, 2 solo con un modal abierto,
          nunca 3.
        </p>
        <div className="trio">
          <Cristal className="vidrio">
            <h3>&lt;Cristal&gt;</h3>
            <p className="dato">Barra lateral, notch, modales. Lo único que flota sobre el fondo.</p>
          </Cristal>
          <Panel>
            <h3>&lt;Panel&gt;</h3>
            <p className="dato">Panel de orden, tarjeta de producto. Dentro del contenido, sólido.</p>
          </Panel>
          <Panel nivel="elevada">
            <h3>&lt;Panel nivel="elevada"&gt;</h3>
            <p className="dato">Fila resaltada, hover. Se diferencia por contraste, no por blur.</p>
          </Panel>
        </div>
      </section>

      <section>
        <h2>Estados</h2>
        <p className="dato">
          Dos formas, una por trabajo. El componente no sabe cuál va dónde — el kit no conoce el
          negocio.
        </p>

        <h3 className="separado">forma="barra" — estado de una orden</h3>
        <div className="fila">
          <Estado forma="barra" tono="ok">Cobrada</Estado>
          <Estado forma="barra" tono="aviso">Preparando</Estado>
          <Estado forma="barra" tono="error">Rechazada</Estado>
          <Estado forma="barra">Borrador</Estado>
        </div>
        <p className="dato">
          Sin contenedor. En una lista de treinta filas todas las barras caen en la misma columna
          y el ojo escanea la columna, no fila por fila.
        </p>

        <h3 className="separado">forma="punto" — estado de sincronización</h3>
        <div className="fila">
          <Estado forma="punto" tono="ok">Sincronizado</Estado>
          <Estado forma="punto" tono="aviso"><b>3</b>&nbsp;sin subir</Estado>
          <Estado forma="punto" tono="error">Sin conexión</Estado>
        </div>
        <p className="dato">
          Cuadrado, no círculo. Relleno cuando está bien, hueco cuando no: se distingue sin
          depender del color, que importa si alguien no separa verde de rojo.
        </p>
      </section>

      <section>
        <h2>Botones</h2>
        <div className="fila">
          <Boton variante="acento">Cobrar</Boton>
          <Boton variante="normal">Agregar</Boton>
          <Boton variante="fantasma">Cancelar</Boton>
          <Boton variante="peligro">Anular orden</Boton>
          <Boton variante="normal" disabled>Sin turno</Boton>
        </div>
        <p className="dato">
          Un solo acento por pantalla. Regla 8: sin flecha, sin borde degradado, sin resplandor.
        </p>
      </section>

      <section>
        <h2>Campo</h2>
        <div className="columna-angosta">
          <Campo etiqueta="Efectivo recibido" inputMode="numeric" defaultValue="10 000" />
          <Campo
            etiqueta="Efectivo recibido"
            inputMode="numeric"
            defaultValue="500"
            error="Menos que el total de la orden."
          />
        </div>
      </section>

      <section>
        <h2>Cifras tabulares</h2>
        <div className="columna-angosta">
          <div className="fila-total"><span>Subtotal</span><Cifra>9 900</Cifra></div>
          <div className="fila-total"><span>Descuento 2x1</span><Cifra>−1 900</Cifra></div>
          <div className="fila-total grande"><span>Total</span><Cifra tamano="total">8 000</Cifra></div>
        </div>
        <p className="dato">
          Anchos de dígito idénticos. Sin <code>tnum</code> la columna bailaría con cada cambio:
          es la razón por la que se descartó la otra pareja tipográfica.
        </p>
      </section>

      <section>
        <h2>Radios</h2>
        <div className="fila">
          {RADIOS.map((r) => (
            <div key={r} className="radio-muestra" style={{ borderRadius: `var(--r-${r})` }}>
              {r}
            </div>
          ))}
        </div>
        <p className="dato">Un radio por tipo de componente, no 16px en todo (regla 15).</p>
      </section>
    </div>
  );
}
