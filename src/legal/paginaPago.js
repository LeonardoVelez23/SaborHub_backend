import { escaparHtml } from '../utils/html.js';

// Colores de marca de SaborHub (ver docs/design/paleta.md en la app).
const COLORES = {
  piedra: '#F6F4F0',
  tarjeta: '#FFFFFF',
  carbon: '#1C1917',
  sobreCarbon: '#FAF9F7',
  brasa: '#C8431B',
  brasaTexto: '#B33814',
  textoSecundario: '#57534E',
  borde: '#E2DDD5',
  exito: '#1F633F',
  peligro: '#B41E32'
};

const ICONOS = { aprobado: '✓', cancelado: '✕', error: '!' };

/**
 * Página que ve el cliente en el navegador al volver de Payphone, con un
 * botón para regresar a la app. Sin JavaScript: la CSP de Helmet no permite
 * scripts en línea, y abrir la app necesita que el usuario toque el botón.
 */
export const paginaResultadoPago = ({ tipo, titulo, mensaje, enlaceApp }) => {
  const e = escaparHtml;
  const color = tipo === 'aprobado' ? COLORES.exito : tipo === 'cancelado' ? COLORES.textoSecundario : COLORES.peligro;
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(titulo)} · SaborHub</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; background: ${COLORES.piedra}; color: ${COLORES.carbon};
    font: 16px/1.6 Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  header { background: ${COLORES.tarjeta}; color: ${COLORES.carbon}; border-top: 3px solid ${COLORES.brasa};
    border-bottom: 1px solid ${COLORES.borde}; padding: 20px 16px; font-weight: 700; font-size: 18px; text-align: center; }
  header span { color: ${COLORES.brasaTexto}; }
  main { max-width: 440px; margin: 32px auto; padding: 32px 24px; background: ${COLORES.tarjeta};
    border: 1px solid ${COLORES.borde}; border-radius: 16px; text-align: center; }
  .icono { width: 64px; height: 64px; margin: 0 auto 16px; border-radius: 50%; background: ${color};
    color: #FFFFFF; font-size: 34px; line-height: 64px; font-weight: 700; }
  h1 { font-size: 22px; margin: 0 0 8px; color: ${COLORES.carbon}; }
  p { color: ${COLORES.textoSecundario}; margin: 0 0 24px; }
  a.boton { display: block; padding: 14px; border-radius: 12px; background: ${COLORES.carbon}; color: ${COLORES.sobreCarbon};
    text-decoration: none; font-weight: 600; }
  a.boton:focus-visible { outline: 2px solid ${COLORES.carbon}; outline-offset: 2px; }
</style>
</head>
<body>
<header>Sabor<span>Hub</span></header>
<main>
  <div class="icono" aria-hidden="true">${ICONOS[tipo] ?? '!'}</div>
  <h1>${e(titulo)}</h1>
  <p>${e(mensaje)}</p>
  ${enlaceApp ? `<a class="boton" href="${e(enlaceApp)}">Volver a la app</a>` : ''}
</main>
</body>
</html>`;
};

/**
 * Página intermedia que abre el formulario de Payphone desde nuestro
 * dominio: Payphone solo acepta pagos cuyo Referer es el "Dominio web"
 * registrado. Redirige sola (script con nonce) y deja un botón por si el
 * navegador no lo hace.
 */
export const paginaIrAPago = ({ urlPago, nonce }) => {
  const e = escaparHtml;
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="origin">
<title>Ir al pago · SaborHub</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; min-height: 100vh; background: ${COLORES.piedra}; color: ${COLORES.carbon};
    font: 16px/1.6 Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  header { background: ${COLORES.tarjeta}; color: ${COLORES.carbon}; border-top: 3px solid ${COLORES.brasa};
    border-bottom: 1px solid ${COLORES.borde}; padding: 20px 16px; font-weight: 700; font-size: 18px; text-align: center; }
  header span { color: ${COLORES.brasaTexto}; }
  main { max-width: 440px; margin: 32px auto; padding: 32px 24px; background: ${COLORES.tarjeta};
    border: 1px solid ${COLORES.borde}; border-radius: 16px; text-align: center; }
  p { color: ${COLORES.textoSecundario}; margin: 0 0 24px; }
  a.boton { display: block; padding: 14px; border-radius: 12px; background: ${COLORES.carbon}; color: ${COLORES.sobreCarbon};
    text-decoration: none; font-weight: 600; }
  a.boton:focus-visible { outline: 2px solid ${COLORES.carbon}; outline-offset: 2px; }
</style>
</head>
<body>
<header>Sabor<span>Hub</span></header>
<main>
  <p>Te llevamos a la página segura de Payphone…</p>
  <a class="boton" id="ir" href="${e(urlPago)}" referrerpolicy="origin">Continuar al pago</a>
</main>
<script nonce="${e(nonce)}">location.replace(document.getElementById('ir').href);</script>
</body>
</html>`;
};
