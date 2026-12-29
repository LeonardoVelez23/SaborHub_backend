'use strict';

/**
 * Quién cobró en efectivo al entregar (RF-108): `Pagos.cobrado_por_id`. Solo
 * lo llena la entrega a domicilio; un pago hecho en caja lo deja en NULL, así
 * el cierre no le suma al repartidor dinero que recibió la caja.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        'Pagos',
        'cobrado_por_id',
        {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: 'Empleados', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL'
        },
        { transaction }
      );
      await queryInterface.addIndex('Pagos', ['cobrado_por_id'], {
        name: 'pagos_cobrado_por_id',
        transaction
      });
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('Pagos', 'cobrado_por_id');
  }
};
