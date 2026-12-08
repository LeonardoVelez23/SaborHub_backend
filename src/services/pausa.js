import { ErrorNegocio } from '../errors/ErrorNegocio.js';

/**
 * Pausa de pedidos en línea de una sucursal (RF-100). Funciones puras: el
 * instante y la conversión a hora local llegan como parámetros. Una pausa
 * vencida equivale a no tener pausa (no hay trabajos programados).
 */
export const MINUTOS_PAUSA = Object.freeze([10, 20, 30, 60]);
export const MAX_MOTIVO = 80;

const MS_MIN = 60_000;

/** Fecha de fin si la pausa sigue vigente en `ahora`; si no, null. */
export const pausaVigente = (pausadaHasta, ahora) => {
  if (!pausadaHasta) return null;
  const fin = new Date(pausadaHasta);
  return fin.getTime() > ahora.getTime() ? fin : null;
};

/** Lo que publica la API: {pausada_hasta: ISO|null, motivo_pausa: texto|null}. */
export const estadoDePausa = ({ pausada_hasta, motivo_pausa }, ahora) => {
  const fin = pausaVigente(pausada_hasta, ahora);
  return { pausada_hasta: fin ? fin.toISOString() : null, motivo_pausa: fin ? (motivo_pausa ?? null) : null };
};

/** Texto plano recortado (sin escapar HTML); vacío o ausente → null; más de 80 → 400. */
export const motivoDe = (motivo) => {
  if (motivo === undefined || motivo === null) return null;
  if (typeof motivo !== 'string') throw new ErrorNegocio('motivo debe ser texto');
  const limpio = motivo.trim();
  if (limpio === '') return null;
  if ([...limpio].length > MAX_MOTIVO) throw new ErrorNegocio(`El motivo admite como máximo ${MAX_MOTIVO} caracteres`);
  return limpio;
};

/**
 * Cuerpo de PUT /sucursales/:id/pausa → columnas a guardar. `minutos` null
 * reanuda; si no, debe ser 10, 20, 30 o 60.
 */
export const pausaDe = ({ minutos, motivo } = {}, ahora) => {
  if (minutos === null) return { pausada_hasta: null, motivo_pausa: null };
  if (!MINUTOS_PAUSA.includes(minutos)) {
    throw new ErrorNegocio(`minutos debe ser ${MINUTOS_PAUSA.join(', ')} o null para reanudar`);
  }
  return { pausada_hasta: new Date(ahora.getTime() + minutos * MS_MIN), motivo_pausa: motivoDe(motivo) };
};

/**
 * ¿La pausa impide este pedido? Un pedido programado con hora de retiro
 * posterior al fin de la pausa se acepta.
 */
export const pausaBloqueaPedido = (pausadaHasta, ahora, horaRetiro = null) => {
  const fin = pausaVigente(pausadaHasta, ahora);
  if (!fin) return false;
  return !(horaRetiro && horaRetiro.getTime() > fin.getTime());
};

/** «<Sucursal> no recibe pedidos hasta las HH:MM» (hora local). `aLocal(Date)` → {hora: 'HH:MM:SS'}. */
export const mensajeDePausa = (nombre, fin, aLocal) =>
  `${nombre} no recibe pedidos hasta las ${aLocal(fin).hora.slice(0, 5)}`;
