import { politicas } from './politicas.js';
import { ErrorNegocio } from '../errors/ErrorNegocio.js';

/**
 * Reglas de negocio de los pedidos, sin base de datos ni HTTP (funciones
 * puras: se prueban con datos en memoria). Ver DERCAS 5.1 y 5.2.
 */

export const MODALIDADES = ['presencial', 'en línea', 'domicilio'];

export const MAX_UNIDADES_POR_PRODUCTO = 50;

/** Diagrama de estados para presencial y en línea (RN-01). Entregado y cancelado son finales. */
export const TRANSICIONES = {
  solicitado: ['confirmado', 'en preparación', 'cancelado'],
  confirmado: ['en preparación', 'cancelado'],
  'en preparación': ['listo', 'cancelado'],
  listo: ['entregado', 'cancelado'],
  entregado: [],
  cancelado: []
};

/** Diagrama de estados para envíos a domicilio (M14): listo → en camino → entregado. */
export const TRANSICIONES_DOMICILIO = {
  solicitado: ['confirmado', 'en preparación', 'cancelado'],
  confirmado: ['en preparación', 'cancelado'],
  'en preparación': ['listo', 'cancelado'],
  listo: ['en camino', 'cancelado'],
  'en camino': ['entregado', 'cancelado'],
  entregado: [],
  cancelado: []
};

export const ESTADOS = ['solicitado', 'confirmado', 'en preparación', 'listo', 'en camino', 'entregado', 'cancelado'];

/** Desde confirmado en adelante el pedido necesita responsable (RN-02). */
export const ESTADOS_CON_RESPONSABLE = ['confirmado', 'en preparación', 'listo', 'en camino', 'entregado'];

/** Solo se eliminan pedidos en estos estados (RN-05). */
export const ESTADOS_ELIMINABLES = ['solicitado', 'cancelado'];

export const validarModalidad = (modalidad) => {
  if (!MODALIDADES.includes(modalidad)) {
    throw new ErrorNegocio('modalidad debe ser: presencial, en línea o domicilio');
  }
};

/**
 * Valida las líneas del pedido y suma las cantidades de un mismo producto
 * (RN-06). Devuelve un Map producto_id → cantidad total.
 */
export const agruparDetalles = (detalles) => {
  if (!Array.isArray(detalles) || detalles.length === 0) {
    throw new ErrorNegocio('detalles debe ser un array con al menos 1 producto');
  }

  const cantidades = new Map();
  for (const item of detalles) {
    const productoId = Number(item?.producto_id);
    const { cantidad } = item ?? {};
    if (!Number.isInteger(productoId) || productoId < 1 || !Number.isInteger(cantidad) || cantidad < 1) {
      throw new ErrorNegocio('Cada detalle debe tener producto_id y una cantidad entera >= 1');
    }
    cantidades.set(productoId, (cantidades.get(productoId) ?? 0) + cantidad);
  }

  for (const [productoId, cantidad] of cantidades) {
    if (cantidad > MAX_UNIDADES_POR_PRODUCTO) {
      throw new ErrorNegocio(
        `Cantidad máxima por producto: ${MAX_UNIDADES_POR_PRODUCTO} (producto id ${productoId})`
      );
    }
  }
  return cantidades;
};

export const MAX_NOTA = 140;

/**
 * Nota de un producto: texto plano recortado; vacía o ausente → null; más de
 * 140 caracteres → 400. No se escapa HTML (la app no lo interpreta).
 */
export const normalizarNota = (nota) => {
  if (nota === undefined || nota === null) return null;
  if (typeof nota !== 'string') throw new ErrorNegocio('nota debe ser texto');
  const limpia = nota.trim();
  if (limpia === '') return null;
  if ([...limpia].length > MAX_NOTA) throw new ErrorNegocio(`La nota admite como máximo ${MAX_NOTA} caracteres`);
  return limpia;
};

/**
 * Agrupa las líneas por producto y nota: la misma nota suma cantidades; notas
 * distintas del mismo producto quedan como líneas separadas. El tope por
 * producto (y el stock) se valida sobre el total del producto (agruparDetalles).
 * Devuelve {cantidades: Map producto_id → total, grupos: [{producto_id, cantidad, nota}]}.
 */
export const agruparConNotas = (detalles) => {
  const cantidades = agruparDetalles(detalles);
  const grupos = new Map();
  for (const item of detalles) {
    const nota = normalizarNota(item.nota);
    const clave = `${Number(item.producto_id)}\u0000${nota ?? ''}`;
    const grupo = grupos.get(clave) ?? { producto_id: Number(item.producto_id), cantidad: 0, nota };
    grupo.cantidad += item.cantidad;
    grupos.set(clave, grupo);
  }
  return { cantidades, grupos: [...grupos.values()] };
};

/** Líneas por producto (calcularLineas) → líneas por producto y nota, con el total. */
export const lineasConNotas = (lineas, grupos) => {
  const precios = new Map(lineas.map((l) => [l.producto_id, l.precio_unitario]));
  const resultado = grupos.map(({ producto_id, cantidad, nota }) => {
    const precio = precios.get(producto_id);
    return { producto_id, cantidad, precio_unitario: precio, subtotal: redondear(precio * cantidad), nota };
  });
  return { lineas: resultado, total: redondear(resultado.reduce((suma, l) => suma + l.subtotal, 0)) };
};

const redondear = (valor) => Math.round(valor * 100) / 100;

/**
 * Comprueba existencia, disponibilidad y stock de cada producto y calcula
 * las líneas con el precio vigente (RN-06, RN-07). `productos` es un Map
 * id → {nombre, estado, precio, cantidad_disponible}.
 */
export const calcularLineas = (cantidades, productos) => {
  const lineas = [];
  let total = 0;
  for (const [productoId, cantidad] of cantidades) {
    const producto = productos.get(productoId);
    if (!producto) {
      throw new ErrorNegocio(`El producto con id ${productoId} no existe`);
    }
    if (producto.estado === 'no disponible') {
      throw new ErrorNegocio(`El producto "${producto.nombre}" no está disponible`);
    }
    if (producto.cantidad_disponible < cantidad) {
      throw new ErrorNegocio(
        `Stock insuficiente para "${producto.nombre}". Disponible: ${producto.cantidad_disponible}`
      );
    }
    const precioUnitario = Number(producto.precio);
    const subtotal = redondear(precioUnitario * cantidad);
    total += subtotal;
    lineas.push({ producto_id: productoId, cantidad, precio_unitario: precioUnitario, subtotal });
  }
  return { lineas, total: redondear(total) };
};

/** Suma por producto las cantidades de las líneas de un pedido. */
export const cantidadesDeLineas = (detalles) => {
  const cantidades = new Map();
  for (const d of detalles) {
    cantidades.set(d.producto_id, (cantidades.get(d.producto_id) ?? 0) + d.cantidad);
  }
  return cantidades;
};

/**
 * Lo único que el mesero cambia de un pedido: lo entrega cuando está listo
 * (RN-40). Cualquier otro cambio → 403.
 */
export const validarCambioDeMesero = (pedido, cambios) => {
  const campos = Object.entries(cambios)
    .filter(([, valor]) => valor !== undefined)
    .map(([campo]) => campo);
  const soloEntrega = campos.length === 1 && campos[0] === 'estado' && cambios.estado === 'entregado';
  if (!soloEntrega || pedido.estado !== 'listo') {
    throw new ErrorNegocio('El mesero solo puede marcar como entregado un pedido listo', 403);
  }
};

/**
 * Comprueba un cambio de estado (RN-01, RN-03, M14). `rol` es el de quien lo
 * pide; el cocinero no cancela y un pedido `en camino` solo lo cancela un admin.
 */
export const validarTransicion = (estadoActual, nuevoEstado, rol, modalidad = 'en línea') => {
  if (nuevoEstado === 'cancelado') {
    if (estadoActual === 'en camino' && !politicas.puede({ rol }, 'pedido.cancelar_en_camino')) {
      throw new ErrorNegocio('Solo un administrador puede cancelar un pedido en camino', 403);
    }
    if (!politicas.puede({ rol }, 'pedido.cancelar')) {
      throw new ErrorNegocio('Los cocineros no tienen permiso para cancelar pedidos', 403);
    }
  }
  const tabla = modalidad === 'domicilio' ? TRANSICIONES_DOMICILIO : TRANSICIONES;
  const permitidos = tabla[estadoActual] || [];
  if (!permitidos.includes(nuevoEstado)) {
    throw new ErrorNegocio(
      `No se puede cambiar de "${estadoActual}" a "${nuevoEstado}". Transiciones válidas: ${permitidos.join(', ') || 'ninguna (estado final)'}`
    );
  }
};

/**
 * Estado del pago cuando se cancela su pedido (RN-04): el pendiente ya no
 * se cobrará y el aprobado se devuelve. null = no cambia.
 */
export const estadoPagoAlCancelar = (estadoPago) =>
  ({ pendiente: 'rechazado', aprobado: 'reembolsado' })[estadoPago] ?? null;

/** AAAA-MM-DD que exista en el calendario (RF-33). Vacío = sin filtro. */
export const esFechaValida = (valor) => {
  if (!valor) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(valor);
  const [anio, mes, dia] = valor.split('-').map(Number);
  return (
    !Number.isNaN(fecha.getTime()) &&
    fecha.getUTCFullYear() === anio &&
    fecha.getUTCMonth() + 1 === mes &&
    fecha.getUTCDate() === dia
  );
};

/** Minutos antes de la hora de retiro desde los que empieza a contar la demora. */
export const MINUTOS_ANTES_DE_RETIRO = 30;

/**
 * Desde cuándo se cuenta la espera de un pedido (RN-86): su creación o, si es
 * programado, 30 minutos antes de la hora de retiro (lo que sea más tarde).
 */
export const referenciaDeDemora = ({ createdAt, hora_retiro: horaRetiro }) => {
  const creado = new Date(createdAt).getTime();
  if (!horaRetiro) return creado;
  return Math.max(creado, new Date(horaRetiro).getTime() - MINUTOS_ANTES_DE_RETIRO * 60000);
};

/** Minutos que lleva esperando sin confirmar (RN-86). */
export const minutosEnEspera = (pedido, ahora) =>
  Math.floor((new Date(ahora).getTime() - referenciaDeDemora(pedido)) / 60000);

/**
 * Un pedido está demorado si sigue solicitado, no se avisó antes y lleva al
 * menos `minutos` esperando (RN-86).
 */
export const estaDemorado = (pedido, ahora, minutos) =>
  pedido.estado === 'solicitado' && !pedido.aviso_demora_en && minutosEnEspera(pedido, ahora) >= minutos;
