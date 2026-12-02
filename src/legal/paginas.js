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
  tenue: '#6B6660',
  borde: '#E2DDD5'
};

const ENLACES = [
  ['terminos', 'Términos y condiciones'],
  ['privacidad', 'Política de privacidad'],
  ['eliminar-cuenta', 'Eliminar cuenta']
];

/** Página HTML pública de un documento `{tipo, titulo, version, secciones}`. */
export const paginaLegal = (documento) => {
  const e = escaparHtml;
  const secciones = documento.secciones
    .map(
      (s) =>
        `<section><h2>${e(s.titulo)}</h2>${s.parrafos.map((p) => `<p>${e(p)}</p>`).join('')}</section>`
    )
    .join('\n');
  const nav = ENLACES.map(
    ([tipo, texto]) =>
      `<a href="./${tipo}"${tipo === documento.tipo ? ' aria-current="page"' : ''}>${e(texto)}</a>`
  ).join('');

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(documento.titulo)} · SaborHub</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: ${COLORES.piedra}; color: ${COLORES.carbon};
    font: 16px/1.6 Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  header { background: ${COLORES.tarjeta}; color: ${COLORES.carbon}; border-top: 3px solid ${COLORES.brasa};
    border-bottom: 1px solid ${COLORES.borde}; padding: 20px 16px; }
  header .marca { max-width: 760px; margin: 0 auto; font-weight: 700; font-size: 18px; }
  header .marca span { color: ${COLORES.brasaTexto}; }
  nav { max-width: 760px; margin: 12px auto 0; display: flex; flex-wrap: wrap; gap: 8px; }
  nav a { color: ${COLORES.carbon}; text-decoration: none; font-size: 14px; padding: 4px 10px;
    border: 1px solid ${COLORES.borde}; border-radius: 999px; }
  nav a[aria-current="page"] { background: ${COLORES.carbon}; color: ${COLORES.sobreCarbon}; border-color: ${COLORES.carbon}; }
  nav a:focus-visible { outline: 2px solid ${COLORES.carbon}; outline-offset: 2px; }
  main { max-width: 760px; margin: 24px auto; padding: 24px 16px; background: ${COLORES.tarjeta};
    border: 1px solid ${COLORES.borde}; border-radius: 12px; }
  h1 { color: ${COLORES.carbon}; font-size: 26px; line-height: 1.25; margin: 0 0 4px; }
  .version { color: ${COLORES.tenue}; font-size: 14px; margin: 0 0 8px; }
  h2 { font-size: 18px; margin: 28px 0 8px; color: ${COLORES.carbon}; }
  p { color: ${COLORES.textoSecundario}; margin: 0 0 10px; }
  footer { text-align: center; color: ${COLORES.tenue}; font-size: 13px; padding: 0 16px 32px; }
  @media (min-width: 600px) { main { padding: 32px 40px; } }
</style>
</head>
<body>
<header>
  <div class="marca">Sabor<span>Hub</span></div>
  <nav>${nav}</nav>
</header>
<main>
  <h1>${e(documento.titulo)}</h1>
  <p class="version">Versión del ${e(documento.version)}</p>
${secciones}
</main>
<footer>SaborHub · Plataforma de pedidos a restaurantes</footer>
</body>
</html>`;
};
