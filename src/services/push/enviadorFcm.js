/**
 * Envío de notificaciones push con Firebase Cloud Messaging (API HTTP v1,
 * `firebase-admin`). Contrato del enviador que usa notificacionService:
 *
 * - `configurado()`: true si hay credenciales.
 * - `enviar({ tokens, titulo, cuerpo, datos, canal? })` → `{ enviados, invalidos }`,
 *   donde `invalidos` son los tokens que FCM declara no registrados o mal
 *   formados (hay que borrarlos). Lanza si el envío entero falla.
 *
 * `firebase-admin` se carga e inicializa la primera vez que se envía, así
 * el arranque no depende de Firebase. Recibe la app compartida
 * (`firebase/admin.js`) o, si no, la crea desde `cuentaServicio`.
 */
import { crearFirebaseAdmin, leerCuentaServicio } from '../firebase/admin.js';

/** Canal Android por defecto (avisos al cliente). */
export const CANAL_PEDIDOS = 'pedidos';

/** Errores de FCM que significan que el token ya no sirve (RN-29). */
export const ERRORES_TOKEN_INVALIDO = [
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token'
];

/** Se mantiene aquí por compatibilidad: la lectura vive en firebase/admin.js. */
export { leerCuentaServicio };

export const crearEnviadorFcm = ({ firebase, cuentaServicio, registro = console } = {}) => {
  const admin = firebase ?? crearFirebaseAdmin({ cuentaServicio, registro });
  let mensajeria = null;

  const obtenerMensajeria = async () => {
    if (mensajeria) return mensajeria;
    const { getMessaging } = await import('firebase-admin/messaging');
    mensajeria = getMessaging(await admin.app());
    return mensajeria;
  };

  return {
    configurado: () => admin.configurado(),

    enviar: async ({ tokens, titulo, cuerpo, datos, canal = CANAL_PEDIDOS }) => {
      if (!admin.configurado()) return { enviados: 0, invalidos: [] };
      const respuesta = await (await obtenerMensajeria()).sendEachForMulticast({
        tokens,
        notification: { title: titulo, body: cuerpo },
        data: datos,
        android: { priority: 'high', notification: { channelId: canal } },
        apns: { headers: { 'apns-priority': '10' } }
      });

      const invalidos = [];
      respuesta.responses.forEach((r, i) => {
        if (r.success) return;
        if (ERRORES_TOKEN_INVALIDO.includes(r.error?.code)) invalidos.push(tokens[i]);
        else registro.error(`[FCM] No se pudo enviar a un dispositivo: ${r.error?.code ?? r.error?.message}`);
      });
      return { enviados: respuesta.successCount, invalidos };
    },

    /**
     * Mensaje de datos silencioso (sin `notification`) a un topic, p. ej.
     * `sucursal_3`: la app lo recibe sin mostrar nada y recarga lo que
     * corresponda. Prioridad normal en Android y en segundo plano en iOS
     * (`content-available: 1`, `apns-priority: 5`). Lanza si FCM falla.
     */
    enviarATopic: async ({ topic, datos }) => {
      if (!admin.configurado()) return { enviado: false };
      await (await obtenerMensajeria()).send({
        topic,
        data: datos,
        android: { priority: 'normal' },
        apns: {
          headers: { 'apns-priority': '5', 'apns-push-type': 'background' },
          payload: { aps: { 'content-available': 1 } }
        }
      });
      return { enviado: true };
    }
  };
};
