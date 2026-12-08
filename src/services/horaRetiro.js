import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { abiertaEn } from './horario.js';

/**
 * Hora de retiro programada de un pedido en línea. Funciones puras: el
 * instante actual y la conversión a hora local llegan como parámetros.
 */
export const MIN_ANTICIPACION_MIN = 15;
export const MAX_ANTICIPACION_H = 24;

const MS_MIN = 60_000;
const ISO_CON_ZONA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

const sinValor = (v) => v === undefined || v === null || v === '';

/**
 * Valida el valor recibido y devuelve la fecha (Date) o null («lo antes
 * posible»). Presencial: sin valor se ignora; con valor, 400.
 */
export const validarHoraRetiro = (valor, { modalidad, ahora }) => {
  if (sinValor(valor)) return null;
  if (modalidad !== 'en línea') {
    throw new ErrorNegocio('La hora de retiro solo aplica a pedidos en línea');
  }
  if (typeof valor !== 'string' || !ISO_CON_ZONA.test(valor.trim())) {
    throw new ErrorNegocio('hora_retiro debe ser una fecha y hora ISO 8601 con zona, p. ej. 2026-12-09T13:30:00-05:00');
  }
  const fecha = new Date(valor.trim());
  if (Number.isNaN(fecha.getTime())) throw new ErrorNegocio('hora_retiro no es una fecha válida');
  const minutos = (fecha.getTime() - ahora.getTime()) / MS_MIN;
  if (minutos < MIN_ANTICIPACION_MIN) {
    throw new ErrorNegocio(`La hora de retiro debe ser al menos ${MIN_ANTICIPACION_MIN} minutos después de ahora`);
  }
  if (minutos > MAX_ANTICIPACION_H * 60) {
    throw new ErrorNegocio(`La hora de retiro no puede pasar de ${MAX_ANTICIPACION_H} horas desde ahora`);
  }
  return fecha;
};

/**
 * La hora de retiro debe caer en un tramo abierto de la sucursal ese día.
 * `aLocal(Date)` → {fecha, hora} en la zona del restaurante.
 */
export const validarHorarioDeRetiro = (horario, fecha, aLocal) => {
  if (!abiertaEn(horario, aLocal(fecha))) {
    throw new ErrorNegocio('La sucursal no atiende a la hora de retiro elegida');
  }
};
