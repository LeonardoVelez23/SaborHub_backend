import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { distanciaKm } from './recomendador.js';

/**
 * Reglas puras de envíos a domicilio (M14, RN-89 a RN-93). Sin base de datos
 * ni HTTP: se prueban con datos en memoria y las consumen `pedidoService`,
 * `entregaService`, `direccionService` y `restauranteService`.
 */

export const MAX_DIRECCIONES = 5;
export const RADIO_MIN_KM = 0.1;
export const RADIO_MAX_KM = 50;
export const MONTO_ENVIO_MIN = 0;
export const MONTO_ENVIO_MAX = 1000;
export const MINUTOS_EXTRA_MIN = 0;
export const MINUTOS_EXTRA_MAX = 180;

const redondear = (valor) => Math.round(valor * 100) / 100;

/** Distancia haversine (km, 2 decimales) entre una sucursal y una dirección. */
export const distanciaEntregaKm = (sucursal, direccion) => {
  if (
    sucursal?.latitud == null ||
    sucursal?.longitud == null ||
    direccion?.latitud == null ||
    direccion?.longitud == null
  ) {
    return null;
  }
  const km = distanciaKm(
    { lat: Number(sucursal.latitud), lng: Number(sucursal.longitud) },
    { lat: Number(direccion.latitud), lng: Number(direccion.longitud) }
  );
  return redondear(km);
};

/** ¿La distancia entra en el radio de cobertura configurado? */
export const estaEnCobertura = (distancia, radioKm) =>
  distancia !== null && radioKm !== null && radioKm !== undefined && distancia <= Number(radioKm);

/** Total del pedido a domicilio: subtotal + costo de envío redondeado a centavos (RN-90). */
export const calcularTotalConEnvio = (subtotal, costoEnvio) =>
  redondear(Number(subtotal) + Number(costoEnvio));

/** Copia congelada de la dirección guardada en `Pedidos.direccion_entrega`. */
export const copiaDireccionEntrega = (direccion) => ({
  alias: direccion.alias,
  calle: direccion.calle,
  referencia: direccion.referencia ?? null,
  latitud: Number(direccion.latitud),
  longitud: Number(direccion.longitud)
});

/**
 * Cotiza un envío a domicilio para una sucursal, dirección y subtotal (RF-104, RN-89).
 * `motivo` es `null` cuando está disponible, o uno de los códigos:
 * `envio_no_disponible`, `fuera_de_cobertura`, `minimo_no_alcanzado`.
 */
export const cotizarEnvio = ({ sucursal, direccion, subtotal }) => {
  const distancia = distanciaEntregaKm(sucursal, direccion);
  const costoEnvio = redondear(Number(sucursal?.envio_costo ?? 0));
  const minimo = redondear(Number(sucursal?.envio_minimo ?? 0));
  const minutosExtra = Number(sucursal?.envio_minutos_extra ?? 0);
  const sucursalOperativa =
    sucursal &&
    sucursal.activa !== false &&
    (!sucursal.restaurante || sucursal.restaurante.estado === 'activo');

  if (
    !sucursalOperativa ||
    !sucursal.envio_activo ||
    sucursal.latitud == null ||
    sucursal.longitud == null ||
    sucursal.envio_radio_km == null
  ) {
    return {
      disponible: false,
      motivo: 'envio_no_disponible',
      distancia_km: distancia,
      costo_envio: costoEnvio,
      minimo,
      minutos_extra: minutosExtra
    };
  }

  if (!estaEnCobertura(distancia, sucursal.envio_radio_km)) {
    return {
      disponible: false,
      motivo: 'fuera_de_cobertura',
      distancia_km: distancia,
      costo_envio: costoEnvio,
      minimo,
      minutos_extra: minutosExtra
    };
  }

  if (Number(subtotal) < minimo) {
    return {
      disponible: false,
      motivo: 'minimo_no_alcanzado',
      distancia_km: distancia,
      costo_envio: costoEnvio,
      minimo,
      minutos_extra: minutosExtra
    };
  }

  return {
    disponible: true,
    motivo: null,
    distancia_km: distancia,
    costo_envio: costoEnvio,
    minimo,
    minutos_extra: minutosExtra
  };
};

const MENSAJES_RECHAZO = Object.freeze({
  envio_no_disponible: 'Esta sucursal no tiene habilitado el envío a domicilio',
  fuera_de_cobertura: 'La dirección está fuera de la zona de cobertura de la sucursal',
  minimo_no_alcanzado: 'El subtotal de productos no alcanza el monto mínimo de envío'
});

/**
 * Valida las condiciones de envío al crear un pedido a domicilio (RN-89, RN-90).
 * Lanza `ErrorNegocio` (400) con el `codigo` estable si no cumple; si cumple,
 * devuelve los campos congelados del pedido.
 */
export const evaluarEnvioParaPedido = ({ sucursal, direccion, subtotal }) => {
  const cotizacion = cotizarEnvio({ sucursal, direccion, subtotal });
  if (!cotizacion.disponible) {
    throw new ErrorNegocio(MENSAJES_RECHAZO[cotizacion.motivo], 400, { codigo: cotizacion.motivo });
  }
  return {
    distancia_km: cotizacion.distancia_km,
    costo_envio: cotizacion.costo_envio,
    valor_total: calcularTotalConEnvio(subtotal, cotizacion.costo_envio),
    direccion_entrega: copiaDireccionEntrega(direccion)
  };
};

const numeroEnRango = (valor, campo, min, max, { entero = false } = {}) => {
  const valido =
    typeof valor === 'number' &&
    Number.isFinite(valor) &&
    (!entero || Number.isInteger(valor)) &&
    valor >= min &&
    valor <= max;
  if (!valido) {
    throw new ErrorNegocio(
      `${campo} debe ser un número${entero ? ' entero' : ''} entre ${min} y ${max}`
    );
  }
  return entero ? valor : redondear(valor);
};

/**
 * Valida los campos `envio_*` al crear o editar una sucursal (RF-103).
 * Activarlo exige coordenadas en la sucursal y un radio entre 0.1 y 50 km.
 */
export const validarConfiguracionEnvio = (entrada, actual = {}) => {
  const { envio_activo, envio_radio_km, envio_costo, envio_minimo, envio_minutos_extra } = entrada;
  const datos = {};

  if (envio_activo !== undefined) {
    if (typeof envio_activo !== 'boolean') {
      throw new ErrorNegocio('envio_activo debe ser true o false');
    }
    datos.envio_activo = envio_activo;
  }
  if (envio_radio_km !== undefined) {
    datos.envio_radio_km =
      envio_radio_km === null ? null : numeroEnRango(envio_radio_km, 'envio_radio_km', RADIO_MIN_KM, RADIO_MAX_KM);
  }
  if (envio_costo !== undefined) {
    datos.envio_costo = numeroEnRango(envio_costo, 'envio_costo', MONTO_ENVIO_MIN, MONTO_ENVIO_MAX);
  }
  if (envio_minimo !== undefined) {
    datos.envio_minimo = numeroEnRango(envio_minimo, 'envio_minimo', MONTO_ENVIO_MIN, MONTO_ENVIO_MAX);
  }
  if (envio_minutos_extra !== undefined) {
    datos.envio_minutos_extra = numeroEnRango(
      envio_minutos_extra,
      'envio_minutos_extra',
      MINUTOS_EXTRA_MIN,
      MINUTOS_EXTRA_MAX,
      { entero: true }
    );
  }

  const activoFinal = datos.envio_activo !== undefined ? datos.envio_activo : Boolean(actual.envio_activo);
  const latFinal = entrada.latitud !== undefined ? entrada.latitud : actual.latitud;
  const lngFinal = entrada.longitud !== undefined ? entrada.longitud : actual.longitud;
  const radioFinal = datos.envio_radio_km !== undefined ? datos.envio_radio_km : actual.envio_radio_km;

  if (activoFinal) {
    if (latFinal == null || lngFinal == null) {
      throw new ErrorNegocio('Para activar los envíos a domicilio la sucursal debe tener coordenadas');
    }
    if (radioFinal == null || Number(radioFinal) < RADIO_MIN_KM || Number(radioFinal) > RADIO_MAX_KM) {
      throw new ErrorNegocio(
        `Para activar los envíos a domicilio debes indicar envio_radio_km entre ${RADIO_MIN_KM} y ${RADIO_MAX_KM}`
      );
    }
  }

  return datos;
};

/** Vista pública de envío en GET /sucursales y GET /sucursales/:id. */
export const resumenEnvioPublico = (sucursal) =>
  sucursal?.envio_activo
    ? {
        radio_km: sucursal.envio_radio_km,
        costo: sucursal.envio_costo,
        minimo: sucursal.envio_minimo,
        minutos_extra: sucursal.envio_minutos_extra
      }
    : null;

/**
 * Privacidad de dirección y teléfono del cliente en un pedido (RN-93).
 * Si `puedeVerDireccion` es falso, elimina `direccion_entrega`, `direccion_id`
 * y `cliente.telefono`, manteniendo `distancia_km` y `costo_envio`. Solo en
 * pedidos a domicilio: en los demás el local sí ve el teléfono de contacto.
 */
export const aplicarPrivacidadDireccion = (datos, { puedeVerDireccion }) => {
  if (!datos || puedeVerDireccion || datos.modalidad !== 'domicilio') return datos;
  const { direccion_entrega: _dir, direccion_id: _dirId, ...resto } = datos;
  if (resto.cliente && typeof resto.cliente === 'object') {
    const { telefono: _tel, ...clienteSinTelefono } = resto.cliente;
    resto.cliente = clienteSinTelefono;
  }
  return resto;
};
