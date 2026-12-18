import { ErrorNegocio } from '../errors/ErrorNegocio.js';

/**
 * Reglas puras de la membresía de un restaurante. Las fechas son 'AAAA-MM-DD'
 * en la zona del negocio; "hoy" lo da quien llama (reloj inyectado).
 */
export const ESTADOS_MEMBRESIA = Object.freeze(['sin_fecha', 'al_dia', 'por_vencer', 'vencida']);
export const DIAS_POR_VENCER = 7;
export const MESES_MAXIMOS = 12;

const MS_DIA = 86_400_000;
const aUtc = (fecha) => Date.parse(`${fecha}T00:00:00Z`);
const aTexto = (ms) => new Date(ms).toISOString().slice(0, 10);

export const fechaValida = (valor) => {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const ms = aUtc(valor);
  return Number.isFinite(ms) && aTexto(ms) === valor;
};

/** Días de `hasta` menos `desde` (negativo si ya pasó). */
export const diasEntre = (desde, hasta) => Math.round((aUtc(hasta) - aUtc(desde)) / MS_DIA);

/** Suma meses de calendario; si el día no existe en el mes destino, el último (31-ene + 1 = 28/29-feb). */
export const sumarMeses = (fecha, meses) => {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const indice = anio * 12 + (mes - 1) + meses;
  const anioNuevo = Math.floor(indice / 12);
  const mesNuevo = indice % 12;
  const ultimo = new Date(Date.UTC(anioNuevo, mesNuevo + 1, 0)).getUTCDate();
  return aTexto(Date.UTC(anioNuevo, mesNuevo, Math.min(dia, ultimo)));
};

export const diasRestantes = (venceEn, hoy) => (venceEn ? diasEntre(hoy, venceEn) : null);

export const estadoMembresia = (venceEn, hoy) => {
  if (!venceEn) return 'sin_fecha';
  const dias = diasEntre(hoy, venceEn);
  if (dias < 0) return 'vencida';
  return dias <= DIAS_POR_VENCER ? 'por_vencer' : 'al_dia';
};

/** Campos de membresía que se publican de un restaurante. */
export const resumenMembresia = (venceEn, hoy) => ({
  membresia_vence_en: venceEn ?? null,
  membresia_estado: estadoMembresia(venceEn, hoy),
  membresia_dias_restantes: diasRestantes(venceEn, hoy)
});

/** Nuevo vencimiento: desde el vencimiento si sigue vigente; desde hoy si venció o no tiene. */
export const renovar = (venceEn, hoy, meses) => sumarMeses(venceEn && venceEn >= hoy ? venceEn : hoy, meses);

export const mesesDe = (valor) => {
  if (valor === undefined) return 1;
  if (!Number.isInteger(valor) || valor < 1 || valor > MESES_MAXIMOS) {
    throw new ErrorNegocio(`meses debe ser un entero entre 1 y ${MESES_MAXIMOS}`);
  }
  return valor;
};

export const vencimientoDe = (valor) => {
  if (valor === null) return null;
  if (!fechaValida(valor)) throw new ErrorNegocio('membresia_vence_en debe ser una fecha AAAA-MM-DD válida o null');
  return valor;
};

export const filtroDe = (valor) => {
  if (valor === undefined) return null;
  if (!ESTADOS_MEMBRESIA.includes(valor)) {
    throw new ErrorNegocio(`membresia debe ser uno de: ${ESTADOS_MEMBRESIA.join(', ')}`);
  }
  return valor;
};

export const MOTIVO_MEMBRESIA_VENCIDA = 'Membresía vencida';
export const ORIGENES_SUSPENSION = Object.freeze(['manual', 'membresia']);

/** Fecha límite: se suspenden los vencimientos anteriores a hoy − días de gracia. */
export const limiteSuspension = (hoy, gracia) => aTexto(aUtc(hoy) - gracia * MS_DIA);

/** ¿Debe suspenderse? Sin fecha nunca; solo si lleva más de `gracia` días vencida. */
export const debeSuspenderse = (venceEn, hoy, gracia) => Boolean(venceEn) && venceEn < limiteSuspension(hoy, gracia);

/**
 * Campos que reactivan un restaurante suspendido por membresía cuando la nueva
 * fecha ya no está vencida. {} si no corresponde (activo, suspensión manual o
 * fecha aún vencida).
 */
export const reactivacionPorRenovacion = (restaurante, nuevaFecha, hoy) => {
  const porMembresia = restaurante.estado === 'suspendido' && restaurante.suspension_origen === 'membresia';
  if (!porMembresia || !nuevaFecha || nuevaFecha < hoy) return {};
  return { estado: 'activo', motivo_suspension: null, suspendido_en: null, suspension_origen: null };
};
