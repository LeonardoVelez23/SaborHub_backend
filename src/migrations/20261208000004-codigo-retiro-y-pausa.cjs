'use strict';

/**
 * Operación del local:
 *  - Pedidos.codigo_retiro: 4 dígitos que el cliente da al recibir su pedido en
 *    línea; null en presenciales y en los pedidos anteriores (no se pide).
 *  - Pedidos.intentos_codigo: intentos fallidos al entregar (máx. 5).
 *  - Sucursales.pausada_hasta / motivo_pausa: la sucursal no recibe pedidos en
 *    línea hasta esa hora; vencida = sin pausa (no hay trabajos programados).
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.addColumn('Pedidos', 'codigo_retiro', { type: Sequelize.STRING(4), allowNull: true }, { transaction: t });
      await queryInterface.addColumn(
        'Pedidos',
        'intentos_codigo',
        { type: Sequelize.SMALLINT, allowNull: false, defaultValue: 0 },
        { transaction: t }
      );
      await queryInterface.addColumn('Sucursales', 'pausada_hasta', { type: Sequelize.DATE, allowNull: true }, { transaction: t });
      await queryInterface.addColumn('Sucursales', 'motivo_pausa', { type: Sequelize.STRING(80), allowNull: true }, { transaction: t });
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('Sucursales', 'motivo_pausa');
    await queryInterface.removeColumn('Sucursales', 'pausada_hasta');
    await queryInterface.removeColumn('Pedidos', 'intentos_codigo');
    await queryInterface.removeColumn('Pedidos', 'codigo_retiro');
  }
};
