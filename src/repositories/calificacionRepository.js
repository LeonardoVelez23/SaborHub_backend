import { sinDuplicados } from '../errors/RegistroDuplicado.js';

/** Calificaciones de pedidos entregados. `m` son los modelos (se leen al usarse). */
export const crearCalificacionRepository = (m) => ({
  crear: (datos) => sinDuplicados(() => m.CalificacionPedido.create(datos)),

  delPedido: (pedidoId) => m.CalificacionPedido.findOne({ where: { pedido_id: pedidoId } }),

  /** Estrellas dadas por el cliente (para "Mis datos"). */
  delCliente: (clienteId) =>
    m.CalificacionPedido.findAll({
      where: { cliente_id: clienteId },
      attributes: ['pedido_id', 'estrellas', 'createdAt'],
      order: [['pedido_id', 'ASC']]
    }),

  /** Quita el vínculo con el cliente y conserva las estrellas (eliminar cuenta). */
  anonimizarDelCliente: (clienteId, t) =>
    m.CalificacionPedido.update({ cliente_id: null }, { where: { cliente_id: clienteId }, transaction: t }),

  /** Por sucursal: [{sucursal_id, total, suma}] (solo las que tienen calificaciones). */
  resumenPorSucursal: async () => {
    const filas = await m.CalificacionPedido.findAll({
      attributes: [
        'sucursal_id',
        [m.sequelize.fn('COUNT', m.sequelize.col('id')), 'total'],
        [m.sequelize.fn('SUM', m.sequelize.col('estrellas')), 'suma']
      ],
      group: ['sucursal_id'],
      raw: true
    });
    return filas.map((f) => ({ sucursal_id: f.sucursal_id, total: Number(f.total), suma: Number(f.suma) }));
  }
});
