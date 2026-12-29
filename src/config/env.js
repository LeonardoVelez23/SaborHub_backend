import dotenv from 'dotenv';

dotenv.config();

// Sin secreto propio cualquiera podría firmar tokens válidos (p. ej. de admin).
if (!process.env.JWT_SECRET) {
  throw new Error(
    'JWT_SECRET no está definido. Agrégalo al .env (ver .env.example) o a las variables del servidor.'
  );
}

const minutosDemora = (valor) => {
  const n = Number.parseInt(valor ?? '', 10);
  return Number.isInteger(n) && n >= 1 && n <= 60 ? n : 5;
};

const diasGracia = (valor) => {
  const n = Number.parseInt(valor ?? '', 10);
  return Number.isInteger(n) && n >= 0 && n <= 30 ? n : 3;
};

const MODOS_APP_CHECK = ['off', 'monitor', 'exigir'];

/** Modo de App Check (RN-36). Un valor desconocido se avisa y queda en `off`. */
export const modoAppCheck = (valor, registro = console) => {
  const modo = (valor ?? '').trim().toLowerCase() || 'off';
  if (MODOS_APP_CHECK.includes(modo)) return modo;
  registro.warn(`[AppCheck] APP_CHECK_MODO debe ser ${MODOS_APP_CHECK.join(', ')}; queda en off`);
  return 'off';
};

export const config = {
  port: process.env.PORT || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  // Ver src/config/cors.js.
  corsOrigin: process.env.CORS_ORIGIN,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  // Duración de la sesión (formato de jsonwebtoken: 20m, 8h...). Fija desde
  // el login, sin renovación: al vencer hay que volver a iniciar sesión.
  sesionCliente: process.env.JWT_EXPIRES_CLIENTE || '20m',
  sesionPersonal: process.env.JWT_EXPIRES_PERSONAL || '8h',
  // Límite de peticiones en /auth. Solo se desactiva en los tests.
  rateLimitEnabled: process.env.RATE_LIMIT_ENABLED !== 'false',
  // Zona horaria del restaurante: fecha y hora de los pedidos.
  zonaHoraria: process.env.APP_TIMEZONE || 'America/Guayaquil',
  // Aviso de pedidos demorados (RN-86, RN-87): minutos sin confirmar (1 a 60)
  // y secreto del disparo externo. Sin CRON_SECRET el endpoint responde 503.
  pedidoDemoraMinutos: minutosDemora(process.env.PEDIDO_DEMORA_MINUTOS),
  cronSecret: process.env.CRON_SECRET || '',
  // Suspensión automática por membresía vencida: días de gracia (0 a 30).
  membresiaDiasGracia: diasGracia(process.env.MEMBRESIA_DIAS_GRACIA),
  brevoApiKey: process.env.BREVO_API_KEY || '',
  smtpHost: process.env.SMTP_HOST || 'smtp-relay.brevo.com',
  smtpPort: parseInt(process.env.SMTP_PORT || '587', 10),
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  emailFrom: process.env.EMAIL_FROM || '"SaborHub" <no-reply@saborhub.com>',
  // Notificaciones push (RF-46): cuenta de servicio de Firebase, el JSON
  // tal cual o en base64. Sin ella las notificaciones quedan desactivadas.
  firebaseServiceAccount: process.env.FIREBASE_SERVICE_ACCOUNT || '',
  // Firebase App Check (RNF-24, RN-36): off, monitor o exigir.
  appCheckModo: modoAppCheck(process.env.APP_CHECK_MODO),
  // Pago con tarjeta (RF-22). Sin token y URL de respuesta el pago con
  // tarjeta queda desactivado (la API responde 503). StoreID es opcional.
  payphone: {
    apiUrl: process.env.PAYPHONE_API_URL || 'https://pay.payphonetodoesposible.com',
    token: process.env.PAYPHONE_TOKEN || '',
    storeId: process.env.PAYPHONE_STORE_ID || '',
    // Página pública de este backend: <servidor>/pagos/payphone/retorno
    responseUrl: process.env.PAYPHONE_RESPONSE_URL || '',
    // Enlace para volver a la app al terminar (se agrega /pedidos/<id>/pago).
    appUrl: process.env.APP_DEEP_LINK || 'saborpolitecnico://app'
  },
  // Almacenamiento de imágenes de producto en Supabase Storage.
  // Sin URL o service role key queda desactivado (la API responde 503).
  supabaseStorage: {
    url: process.env.SUPABASE_URL || '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    bucketProductos: process.env.SUPABASE_BUCKET_PRODUCTOS || 'productos'
  }
};
