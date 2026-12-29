import { randomInt, timingSafeEqual } from 'node:crypto';
import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { aplicarPrivacidadDireccion } from './reglasEnvio.js';

/**
 * Código de retiro (RF-98): 4 dígitos que el cliente da al recibir su pedido
 * en línea. Funciones puras: el generador de números llega como parámetro
 * para probarlas sin azar. El código nunca se registra ni se muestra al
 * personal.
 */
export const MAX_INTENTOS_CODIGO = 5;
const TOPE = 10_000;
const REINTENTOS_GENERACION = 100;

const aTexto = (n) => String(n).padStart(4, '0');

/**
 * Código aleatorio ("0000"–"9999") que no esté en `ocupados` (los de los
 * pedidos activos de la sucursal). Reintenta si choca.
 */
export const generarCodigoRetiro = ({ ocupados = new Set(), generar = () => randomInt(0, TOPE) } = {}) => {
  for (let i = 0; i < REINTENTOS_GENERACION; i += 1) {
    const codigo = aTexto(generar());
    if (!ocupados.has(codigo)) return codigo;
  }
  throw new ErrorNegocio('No se pudo generar el código de retiro; intenta de nuevo', 503);
};

/** Comparación en tiempo constante; cualquier valor que no sea de 4 dígitos no coincide. */
export const codigoCoincide = (esperado, recibido) => {
  if (typeof esperado !== 'string' || typeof recibido !== 'string') return false;
  const a = Buffer.from(esperado.trim());
  const b = Buffer.from(recibido.trim());
  return a.length === b.length && timingSafeEqual(a, b);
};

const sinValor = (valor) => valor === undefined || valor === null || String(valor).trim() === '';

/**
 * Qué pasa al entregar un pedido: 'no_requerido' (presencial o sin código),
 * 'bloqueado' (agotó los intentos), 'falta', 'incorrecto' o 'correcto'.
 */
export const evaluarCodigoDeEntrega = ({ codigo_retiro, intentos_codigo = 0 }, recibido) => {
  if (!codigo_retiro) return 'no_requerido';
  if (intentos_codigo >= MAX_INTENTOS_CODIGO) return 'bloqueado';
  if (sinValor(recibido)) return 'falta';
  return codigoCoincide(codigo_retiro, recibido) ? 'correcto' : 'incorrecto';
};

/**
 * Salida del bloqueo: solo un admin entrega sin código un pedido que agotó
 * sus intentos. 'sin_permiso' (403), 'no_bloqueado' (400) o 'ok'.
 */
export const evaluarEntregaSinCodigo = ({ codigo_retiro, intentos_codigo = 0 }, { esAdmin }) => {
  if (!esAdmin) return 'sin_permiso';
  return codigo_retiro && intentos_codigo >= MAX_INTENTOS_CODIGO ? 'ok' : 'no_bloqueado';
};

/**
 * Pedido listo para responder: sin los intentos, sin el código salvo para su
 * cliente (RF-98) y sin dirección/teléfono del cliente salvo para quien tiene
 * permiso (RN-93). Acepta una fila de Sequelize o un objeto plano.
 */
export const presentarPedido = (pedido, { paraCliente, puedeVerDireccion = paraCliente }) => {
  if (!pedido) return pedido;
  const { intentos_codigo, codigo_retiro, ...resto } = pedido.toJSON ? pedido.toJSON() : pedido;
  const saneado = aplicarPrivacidadDireccion(resto, { puedeVerDireccion });
  if (paraCliente) return { ...saneado, codigo_retiro: codigo_retiro ?? null };
  // El personal no ve el código, solo si lo debe pedir y si ya está bloqueado.
  return {
    ...saneado,
    requiere_codigo: ['en línea', 'domicilio'].includes(saneado.modalidad) && Boolean(codigo_retiro),
    codigo_bloqueado: Boolean(codigo_retiro) && (intentos_codigo ?? 0) >= MAX_INTENTOS_CODIGO
  };
};
