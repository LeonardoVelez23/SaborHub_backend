/**
 * Envío de notificaciones push con Firebase Cloud Messaging (API HTTP v1,
 * `firebase-admin`). Contrato del enviador que usa notificacionService:
 *
 * - `configurado()`: true si hay credenciales.
 * - `enviar({ tokens, titulo, cuerpo, datos })` → `{ enviados, invalidos }`,
 *   donde `invalidos` son los tokens que FCM declara no registrados o mal
 *   formados (hay que borrarlos). Lanza si el envío entero falla.
 *
 * `firebase-admin` se carga e inicializa la primera vez que se envía, así
 * el arranque no depende de Firebase.
 */

/** Errores de FCM que significan que el token ya no sirve (RN-29). */
export const ERRORES_TOKEN_INVALIDO = [
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token'
];

const NOMBRE_APP = 'saborhub-notificaciones';

/**
 * Lee la cuenta de servicio de `FIREBASE_SERVICE_ACCOUNT`: el JSON tal
 * cual o codificado en base64. Devuelve null si falta o no es válida.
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
    registro.warn(`[FCM] FIREBASE_SERVICE_ACCOUNT no es válida; notificaciones desactivadas: ${error.message}`);
    return null;
  }
};

export const crearEnviadorFcm = ({ cuentaServicio, registro = console } = {}) => {
  const cuenta = leerCuentaServicio(cuentaServicio, registro);
  let mensajeria = null;

  const obtenerMensajeria = async () => {
    if (mensajeria) return mensajeria;
    const { initializeApp, cert, getApps } = await import('firebase-admin/app');
    const { getMessaging } = await import('firebase-admin/messaging');
    const app =
      getApps().find((a) => a.name === NOMBRE_APP) ??
      initializeApp({ credential: cert(cuenta), projectId: cuenta.project_id }, NOMBRE_APP);
    mensajeria = getMessaging(app);
    return mensajeria;
  };

  return {
    configurado: () => cuenta !== null,

    enviar: async ({ tokens, titulo, cuerpo, datos }) => {
      if (!cuenta) return { enviados: 0, invalidos: [] };
      const respuesta = await (await obtenerMensajeria()).sendEachForMulticast({
        tokens,
        notification: { title: titulo, body: cuerpo },
        data: datos,
        android: { priority: 'high', notification: { channelId: 'pedidos' } },
        apns: { headers: { 'apns-priority': '10' } }
      });

      const invalidos = [];
      respuesta.responses.forEach((r, i) => {
        if (r.success) return;
        if (ERRORES_TOKEN_INVALIDO.includes(r.error?.code)) invalidos.push(tokens[i]);
        else registro.error(`[FCM] No se pudo enviar a un dispositivo: ${r.error?.code ?? r.error?.message}`);
      });
      return { enviados: respuesta.successCount, invalidos };
    }
  };
};
