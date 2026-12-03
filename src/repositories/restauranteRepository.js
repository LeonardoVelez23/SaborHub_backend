import { literal } from 'sequelize';
import { porId } from './alcance.js';
import { sinDuplicados } from '../errors/RegistroDuplicado.js';

/** Total de sucursales calculado en la misma consulta (sin N+1). */
const SUCURSALES_TOTAL = [
  literal('(SELECT COUNT(*)::int FROM "Sucursales" s WHERE s.restaurante_id = "Restaurante"."id")'),
  'sucursales_total'
];
const CON_TOTAL = { include: [SUCURSALES_TOTAL] };

/** Restaurantes. `filtro` es el where del alcance (lo arma el servicio). */
export const crearRestauranteRepository = (m) => ({
  listar: (filtro) =>
    m.Restaurante.findAll({ where: filtro, attributes: CON_TOTAL, order: [['nombre', 'ASC']] }),
  buscar: (id, filtro) => m.Restaurante.findOne({ where: porId(id, filtro), attributes: CON_TOTAL }),
  crear: (datos) => sinDuplicados(() => m.Restaurante.create(datos)),
  actualizar: (fila, datos) => sinDuplicados(() => fila.update(datos))
});
