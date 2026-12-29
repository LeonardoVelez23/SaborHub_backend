/**
 * Notificaciones push del pedido y del pago (RF-46, RN-29, RN-30).
 *
 * Se llama después de guardar el cambio, fuera de la transacción. Nunca
 * lanza: si Firebase no está configurado o falla, el cambio ya quedó
 * guardado y el error solo se registra en el log (RN-29, CA-46). Los
 * mensajes no llevan datos personales ni montos (RN-30).
 */

const TEXTO_PEDIDO = {
  confirmado: (n) => `Tu pedido #${n} fue confirmado`,
  'en preparación': (n) => `Tu pedido #${n} se está preparando`,
  listo: (n) => `Tu pedido #${n} está listo`,
  'en camino': (n) => `Tu pedido #${n} va en camino`,
  entregado: (n) => `Tu pedido #${n} fue entregado`,
  cancelado: (n) => `Tu pedido #${n} fue cancelado`
};

const TEXTO_PAGO = {
  aprobado: (n) => `El pago de tu pedido #${n} fue aprobado`,
  rechazado: (n) => `El pago de tu pedido #${n} fue rechazado`,
  reembolsado: (n) => `El pago de tu pedido #${n} fue reembolsado`
};

export const ESTADOS_PEDIDO_NOTIFICADOS = Object.keys(TEXTO_PEDIDO);
export const ESTADOS_PAGO_NOTIFICADOS = Object.keys(TEXTO_PAGO);

/** Servicio que no envía nada (tests de otros servicios y sin Firebase). */
export const SIN_NOTIFICACIONES = {
  pedidoActualizado: async () => {},
  pagoActualizado: async () => {}
};

export const crearNotificacionService = ({ dispositivos, enviador, registro = console }) => {
  const enviar = async ({ clienteId, pedidoId, estado, tipo, texto }) => {
    try {
      if (!clienteId || !texto || !enviador.configurado()) return;
      const tokens = await dispositivos.tokensDeCliente(clienteId);
      if (tokens.length === 0) return;

      const { invalidos } = await enviador.enviar({
        tokens,
        titulo: 'SaborHub',
        cuerpo: texto(pedidoId),
        // FCM solo acepta textos en `data`.
        datos: { tipo, pedido_id: String(pedidoId), estado, ruta: `/pedidos/${pedidoId}` }
      });
      if (invalidos.length > 0) await dispositivos.eliminarTokens(invalidos);
    } catch (error) {
      registro.error(`[FCM] No se pudo notificar el pedido ${pedidoId} (${tipo} ${estado}):`, error.message);
    }
  };

  return {
    /** Cambio de estado del pedido hecho por el personal. */
    pedidoActualizado: ({ clienteId, pedidoId, estado }) =>
      enviar({ clienteId, pedidoId, estado, tipo: 'pedido', texto: TEXTO_PEDIDO[estado] }),

    /** El pago quedó aprobado, rechazado o reembolsado. */
    pagoActualizado: ({ clienteId, pedidoId, estado }) =>
      enviar({ clienteId, pedidoId, estado, tipo: 'pago', texto: TEXTO_PAGO[estado] })
  };
};
