/**
 * Aviso de catálogo cambiado: un mensaje de datos silencioso de FCM al topic
 * `sucursal_<id>` para que la app recargue el menú sin esperar a que el
 * cliente vuelva a abrirlo. Payload: `{ tipo: 'catalogo', sucursal_id: '<id>' }`
 * (FCM solo admite valores de texto).
 *
 * - Agrupa por sucursal: el primer cambio programa un envío a los
 *   `esperaMs` (10 s); los cambios que lleguen antes van en ese mismo envío.
 *   Así llega como mucho un aviso cada 10 s por sucursal.
 * - Los servicios lo llaman después del commit (cuando la escritura ya
 *   terminó), así el teléfono nunca recarga antes de que el cambio exista.
 * - Nunca lanza: un fallo de FCM solo queda en el log.
 * - El temporizador es en memoria de este proceso (no es una caché de datos).
 */

export const ESPERA_AVISO_MS = 10_000;

export const topicDeSucursal = (sucursalId) => `sucursal_${sucursalId}`;

/** Para los servicios que no reciben avisos (tests, scripts). */
export const SIN_AVISOS = Object.freeze({
  sucursal: () => {},
  restaurante: () => {}
});

export const crearAvisoCatalogoService = ({
  enviador,
  sucursalesDeRestaurante = async () => [],
  esperaMs = ESPERA_AVISO_MS,
  registro = console,
  programar = setTimeout
}) => {
  const pendientes = new Set();

  const enviar = async (sucursalId) => {
    pendientes.delete(sucursalId);
    try {
      await enviador.enviarATopic({
        topic: topicDeSucursal(sucursalId),
        datos: { tipo: 'catalogo', sucursal_id: String(sucursalId) }
      });
    } catch (error) {
      registro.error(`[FCM] No se pudo avisar del catálogo de la sucursal ${sucursalId}: ${error?.message ?? error}`);
    }
  };

  const sucursal = (sucursalId) => {
    const id = Number(sucursalId);
    if (!Number.isInteger(id) || id <= 0 || pendientes.has(id)) return;
    pendientes.add(id);
    const temporizador = programar(() => void enviar(id), esperaMs);
    temporizador?.unref?.();
  };

  return {
    /** Programa el aviso de una sucursal (agrupado cada `esperaMs`). */
    sucursal,

    /** Cambió algo del restaurante: avisa a todas sus sucursales. */
    restaurante: (restauranteId) => {
      void (async () => {
        try {
          for (const id of await sucursalesDeRestaurante(restauranteId)) sucursal(id);
        } catch (error) {
          registro.error(`[FCM] No se pudo avisar al restaurante ${restauranteId}: ${error?.message ?? error}`);
        }
      })();
    },

    /** Para pruebas: sucursales con un aviso en espera. */
    pendientes: () => [...pendientes]
  };
};
