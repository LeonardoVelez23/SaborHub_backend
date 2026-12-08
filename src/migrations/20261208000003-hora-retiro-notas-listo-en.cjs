'use strict';

/**
 * Pedidos con hora de retiro programada, notas por producto y marca de
 * cuando el pedido pasó a "listo" (base del tiempo estimado de preparación).
 *  - Pedidos.hora_retiro: null = «lo antes posible».
 *  - Pedidos.listo_en: se rellena una sola vez al pasar a "listo".
 *  - DetallePedidos.nota y CarritoItems.nota: texto plano de hasta 140 caracteres.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.addColumn('Pedidos', 'hora_retiro', { type: Sequelize.DATE, allowNull: true }, { transaction: t });
      await queryInterface.addColumn('Pedidos', 'listo_en', { type: Sequelize.DATE, allowNull: true }, { transaction: t });
      await queryInterface.addColumn('DetallePedidos', 'nota', { type: Sequelize.STRING(140), allowNull: true }, { transaction: t });
      await queryInterface.addColumn('CarritoItems', 'nota', { type: Sequelize.STRING(140), allowNull: true }, { transaction: t });
      await queryInterface.addIndex('Pedidos', ['sucursal_id', 'listo_en'], {
        name: 'pedidos_sucursal_listo_en',
        transaction: t
      });
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('Pedidos', 'pedidos_sucursal_listo_en');
    await queryInterface.removeColumn('CarritoItems', 'nota');
    await queryInterface.removeColumn('DetallePedidos', 'nota');
    await queryInterface.removeColumn('Pedidos', 'listo_en');
    await queryInterface.removeColumn('Pedidos', 'hora_retiro');
  }
};
