import { tiempoEstimadoMin } from './tiempoEstimado.js';

export const VENTANA_DIAS = 14;

/**
 * Tiempo estimado por sucursal con dos consultas agregadas (no una por
 * sucursal): los últimos 20 pedidos listos de cada una en 14 días y los
 * pedidos activos en cola.
 */
export const crearTiempoEstimadoService = ({ pedidos, ahora = () => new Date() }) => ({
  /** Devuelve una función sucursal_id → minutos (entero). */
  estimador: async () => {
    const desde = new Date(ahora().getTime() - VENTANA_DIAS * 86_400_000);
    const [muestras, activos] = await Promise.all([
      pedidos.minutosDePreparacion(desde),
      pedidos.contarActivosPorSucursal()
    ]);
    const porSucursal = new Map();
    for (const { sucursal_id: id, minutos } of muestras) {
      porSucursal.set(id, [...(porSucursal.get(id) ?? []), Number(minutos)]);
    }
    const enCola = new Map(activos.map((a) => [a.sucursal_id, Number(a.cantidad)]));
    return (sucursalId) => tiempoEstimadoMin(porSucursal.get(sucursalId) ?? [], enCola.get(sucursalId) ?? 0);
  }
});

/** Sin datos de pedidos (pruebas y servicios que no lo necesitan): solo la base. */
export const SIN_TIEMPOS = { estimador: async () => () => tiempoEstimadoMin([], 0) };
