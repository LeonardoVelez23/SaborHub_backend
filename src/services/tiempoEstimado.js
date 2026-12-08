/**
 * Tiempo estimado de preparación de una sucursal (minutos). Puro: recibe los
 * minutos de preparación de sus últimos pedidos listos y la cantidad de
 * pedidos activos (antes de "listo") en la cola.
 */
export const TIEMPO_BASE_MIN = 15;
export const MIN_MUESTRAS = 3;
export const MIN_POR_PEDIDO_EN_COLA = 2;
export const TIEMPO_MINIMO_MIN = 5;
export const TIEMPO_MAXIMO_MIN = 90;

export const mediana = (valores) => {
  const orden = [...valores].sort((a, b) => a - b);
  const mitad = Math.floor(orden.length / 2);
  return orden.length % 2 ? orden[mitad] : (orden[mitad - 1] + orden[mitad]) / 2;
};

export const tiempoEstimadoMin = (muestras = [], activos = 0) => {
  const base = muestras.length >= MIN_MUESTRAS ? mediana(muestras) : TIEMPO_BASE_MIN;
  const total = Math.round(base + MIN_POR_PEDIDO_EN_COLA * activos);
  return Math.min(TIEMPO_MAXIMO_MIN, Math.max(TIEMPO_MINIMO_MIN, total));
};

/** Cuándo estará listo un pedido: lo mayor entre su hora de retiro y creación + estimado. */
export const listoEstimadoEn = ({ horaRetiro, creadoEn, tiempoMin }) => {
  const estimado = new Date(new Date(creadoEn).getTime() + tiempoMin * 60_000);
  if (!horaRetiro) return estimado;
  const retiro = new Date(horaRetiro);
  return retiro > estimado ? retiro : estimado;
};
