/** Acceso a DireccionesCliente (M14). `m` son los modelos (se leen al usarse). */
export const crearDireccionRepository = (m) => ({
  listarDelCliente: (clienteId) =>
    m.DireccionCliente.findAll({
      where: { cliente_id: clienteId },
      order: [['id', 'ASC']]
    }),

  buscarDelCliente: (id, clienteId, t) =>
    m.DireccionCliente.findOne({
      where: { id, cliente_id: clienteId },
      ...(t && { transaction: t })
    }),

  contarDelCliente: (clienteId, t) =>
    m.DireccionCliente.count({
      where: { cliente_id: clienteId },
      ...(t && { transaction: t })
    }),

  crear: (datos, t) => m.DireccionCliente.create(datos, t ? { transaction: t } : undefined),

  actualizar: (direccion, datos) => direccion.update(datos),

  eliminar: (direccion) => direccion.destroy(),

  eliminarDelCliente: (clienteId, t) =>
    m.DireccionCliente.destroy({
      where: { cliente_id: clienteId },
      ...(t && { transaction: t })
    })
});
