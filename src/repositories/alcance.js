import { Op, literal } from 'sequelize';

/**
 * Traduce un alcance (services/alcance.js) al filtro de Sequelize. Es el
 * único lugar que decide qué filas ve el personal (RN-21). Sin alcance,
 * falla: una consulta que olvida el filtro no puede devolver datos de otros
 * restaurantes. Las públicas pasan SIN_FILTRO a propósito.
 */

const entero = (valor) => {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) throw new TypeError(`Id de alcance inválido: ${valor}`);
  return n;
};

const exigir = (alcance) => {
  if (!alcance?.nivel) throw new TypeError('Consulta sin alcance: pasa el del usuario o SIN_FILTRO');
  return alcance;
};

/**
 * Cada filtro es una tabla `nivel → función(alcance, columna)`: un nivel nuevo
 * es una entrada, no un `if` más. Un nivel que no está en la tabla falla.
 */
const aplicar = (tabla, alcance, ...extra) => {
  const { nivel } = exigir(alcance);
  const estrategia = tabla[nivel];
  if (!estrategia) throw new TypeError(`Nivel de alcance desconocido: ${nivel}`);
  return estrategia(alcance, ...extra);
};

export const FILTROS_SUCURSAL = Object.freeze({
  plataforma: () => ({}),
  sucursal: ({ sucursalId }, columna) => ({ [columna]: entero(sucursalId) }),
  restaurante: ({ restauranteId }, columna) => ({
    [columna]: { [Op.in]: literal(`(SELECT id FROM "Sucursales" WHERE restaurante_id = ${entero(restauranteId)})`) }
  }),
  ninguno: (_alcance, columna) => ({ [columna]: null }) // la columna es NOT NULL: no coincide nada
});

export const FILTROS_DE_SUCURSALES = Object.freeze({
  plataforma: () => ({}),
  sucursal: ({ sucursalId }) => ({ id: entero(sucursalId) }),
  restaurante: ({ restauranteId }) => ({ restaurante_id: entero(restauranteId) }),
  ninguno: () => ({ id: null })
});

export const FILTROS_EMPLEADOS = Object.freeze({
  plataforma: () => ({}),
  sucursal: ({ sucursalId }) => ({ sucursal_id: entero(sucursalId) }),
  restaurante: ({ restauranteId }) => ({ restaurante_id: entero(restauranteId) }),
  ninguno: () => ({ id: null })
});

/** Filas con columna `sucursal_id` (categorías, productos, pedidos). */
export const filtroSucursal = (alcance, columna = 'sucursal_id') => aplicar(FILTROS_SUCURSAL, alcance, columna);

/** La tabla Sucursales misma. */
export const filtroDeSucursales = (alcance) => aplicar(FILTROS_DE_SUCURSALES, alcance);

/** Empleados (tienen restaurante_id y sucursal_id propios). */
export const filtroEmpleados = (alcance) => aplicar(FILTROS_EMPLEADOS, alcance);

/**
 * `where` de una fila por id dentro del alcance. El filtro va en un AND
 * aparte: con `{ id, ...filtro }` un filtro que también usa `id` (sucursal
 * propia, restaurante propio) reemplazaría el id pedido.
 */
export const porId = (id, filtro) => ({ id, [Op.and]: [filtro] });
