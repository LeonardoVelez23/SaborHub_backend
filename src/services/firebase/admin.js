/**
 * Firebase Admin compartido: una sola app de `firebase-admin` para las
 * notificaciones push (FCM, RF-46) y la verificación del ingreso con Google
 * o Apple (Firebase Authentication, RN-32).
 *
 * Las credenciales salen de `FIREBASE_SERVICE_ACCOUNT` (el JSON de la
 * cuenta de servicio, tal cual o en base64). `firebase-admin` se carga e
 * inicializa la primera vez que se usa: el arranque no depende de Firebase
 * y, sin credenciales, `configurado()` es false y nada se rompe.
 */

const NOMBRE_APP = 'saborhub';

/**
 * Lee la cuenta de servicio: el JSON tal cual o codificado en base64.
 * Devuelve null si falta o no es válida (y lo avisa en el log).
 */
export const leerCuentaServicio = (valor, registro = console) => {
  const texto = typeof valor === 'string' ? valor.trim() : '';
  if (!texto) return null;
  try {
    const json = texto.startsWith('{') ? texto : Buffer.from(texto, 'base64').toString('utf8');
    const cuenta = JSON.parse(json);
    if (!cuenta.project_id || !cuenta.client_email || !cuenta.private_key) {
      throw new Error('faltan project_id, client_email o private_key');
    }
    // Algunas consolas guardan los saltos de línea de la clave como "\n".
    return { ...cuenta, private_key: cuenta.private_key.replace(/\\n/g, '\n') };
  } catch (error) {
    registro.warn(`[Firebase] FIREBASE_SERVICE_ACCOUNT no es válida; Firebase desactivado: ${error.message}`);
    return null;
  }
};

/**
 * `{ configurado(), app() }`: `app()` devuelve (y crea la primera vez) la
 * app de firebase-admin. Solo se llama si `configurado()`.
 */
export const crearFirebaseAdmin = ({ cuentaServicio, registro = console } = {}) => {
  const cuenta = leerCuentaServicio(cuentaServicio, registro);
  let app = null;

  return {
    configurado: () => cuenta !== null,

    app: async () => {
      if (app) return app;
      const { initializeApp, cert, getApps } = await import('firebase-admin/app');
      app =
        getApps().find((a) => a.name === NOMBRE_APP) ??
        initializeApp({ credential: cert(cuenta), projectId: cuenta.project_id }, NOMBRE_APP);
      return app;
    }
  };
};
