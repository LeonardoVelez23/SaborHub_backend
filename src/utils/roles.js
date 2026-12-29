/** Cargos con alcance mayor que una sucursal (DERCAS 12). */
export const CARGO_SUPERADMIN = 'superadmin';
export const CARGO_ADMIN_RESTAURANTE = 'admin_restaurante';

/**
 * Rol de un empleado según su cargo (RF-03): define QUÉ puede hacer. El
 * superadmin y el administrador de restaurante tienen el rol admin; DÓNDE
 * lo puede hacer lo define su nivel (ver nivelDeCargo).
 */
export const rolDeCargo = (cargo) => {
  const valor = cargo?.toLowerCase() || '';
  if (['admin', 'administrador', CARGO_SUPERADMIN, CARGO_ADMIN_RESTAURANTE].includes(valor)) return 'admin';
  if (valor === 'mesero' || valor === 'cajero' || valor === 'cocinero' || valor === 'repartidor') return valor;
  return 'empleado';
};

/**
 * Nivel de alcance según el cargo (RN-21): `plataforma` (superadmin, todo),
 * `restaurante` (todas las sucursales de su restaurante) o `sucursal` (el
 * resto del personal, solo la suya). Sale del cargo, no de que falten
 * datos: un empleado sin sucursal no ve más, ve nada.
 */
export const nivelDeCargo = (cargo) => {
  const valor = cargo?.toLowerCase() || '';
  if (valor === CARGO_SUPERADMIN) return 'plataforma';
  if (valor === CARGO_ADMIN_RESTAURANTE) return 'restaurante';
  return 'sucursal';
};

/** Roles del token (RF-03). */
export const ROL = Object.freeze({
  ADMIN: 'admin',
  EMPLEADO: 'empleado',
  CAJERO: 'cajero',
  MESERO: 'mesero',
  COCINERO: 'cocinero',
  REPARTIDOR: 'repartidor',
  CLIENTE: 'cliente'
});

const grupo = (...roles) => Object.freeze(roles.flat());

/**
 * Grupos de roles con nombre para `restrictTo` y las políticas: un rol nuevo
 * se agrega aquí, no en cada ruta. Cada grupo amplía al anterior.
 * - GESTION: administra catálogo, mesas, cobros y estadísticas.
 * - ATENCION: además atiende en sala (mesero): busca clientes y toma pedidos.
 * - PERSONAL: todo el personal, incluida la cocina.
 */
const GESTION = grupo(ROL.ADMIN, ROL.EMPLEADO, ROL.CAJERO);
const ATENCION = grupo(GESTION, ROL.MESERO);
/** Operación del local sin atender sala: agota productos y pausa pedidos (RF-99, RF-100). */
const OPERACION = grupo(GESTION, ROL.COCINERO);

export const GRUPO = Object.freeze({
  ADMIN: grupo(ROL.ADMIN),
  CLIENTE: grupo(ROL.CLIENTE),
  GESTION,
  ATENCION,
  OPERACION,
  PERSONAL: grupo(ATENCION, ROL.COCINERO),
  /** Repartidores de la sucursal (M14): no entran en PERSONAL ni ven /pedidos o /pagos. */
  REPARTO: grupo(ROL.REPARTIDOR),
  /** El propio cliente o el admin (cuenta del cliente). */
  CLIENTE_O_ADMIN: grupo(ROL.CLIENTE, ROL.ADMIN)
});

/** Quien llama es un cliente (ve solo lo suyo) y no personal. */
export const esCliente = (usuario) => usuario?.rol === ROL.CLIENTE;
