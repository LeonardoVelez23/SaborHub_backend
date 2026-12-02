import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import { config } from './config/env.js';
import routes from './routes/index.js';
import paginasLegales from './routes/paginasLegales.js';
import paginasPago from './routes/paginasPago.js';
import { notFoundHandler } from './middlewares/notFoundHandler.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { opcionesCors } from './config/cors.js';
import { sinAlmacenar } from './middlewares/cache.js';

const app = express();

// ETag débil sobre cada respuesta JSON: con If-None-Match igual, Express
// responde 304 sin cuerpo (ver middlewares/cache.js).
app.set('etag', 'weak');

// En producción la API va detrás del proxy de la plataforma de hosting:
// sin esto todas las peticiones tendrían la IP del proxy (y el límite de
// intentos sería compartido por todos los usuarios).
if (config.nodeEnv === 'production') {
  app.set('trust proxy', 1);
}

// Middlewares de seguridad y utilidad
app.use(helmet());
app.use(cors(opcionesCors(config)));
// La foto de perfil llega en base64 (hasta ~1 MB) y la de producto hasta
// ~1.33 MB (1 MB decodificada); el resto de la API usa el límite por defecto (100 KB).
app.use('/api/v1/perfil/foto', express.json({ limit: '1mb' }));
app.use(/^\/api\/v1\/productos\/[^/]+\/imagen\/?$/, express.json({ limit: '2mb' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
// Los textos se guardan tal cual: cada cliente (web, app, correo) escapa al
// mostrar. Escapar al guardar dejaba `O'Brien` como `O&#x27;Brien`.

if (config.nodeEnv === 'development') {
  app.use(morgan('dev'));
}

// Rutas base de la API. Por defecto nada se guarda (no-store); los GET
// públicos del catálogo lo cambian a no-cache (middlewares/cache.js).
app.use('/api/v1', sinAlmacenar, routes);

// Páginas públicas (HTML) de términos, privacidad y eliminación de cuenta:
// las tiendas de apps piden una URL que abra en el navegador.
app.use('/legal', paginasLegales);

// Página a la que vuelve el cliente desde Payphone (fuera de /api/v1: la
// abre el navegador, sin token).
app.use('/pagos/payphone', paginasPago);

// Middleware para rutas no encontradas (404)
app.use(notFoundHandler);

// Middleware centralizado de errores (500)
app.use(errorHandler);

export default app;
