'use strict';

/**
 * Origen de la suspensión de un restaurante: 'manual' (superadmin) o
 * 'membresia' (automática por vencimiento). Null si está activo. Relleno de
 * los ya suspendidos según su motivo.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.addColumn(
        'Restaurantes',
        'suspension_origen',
        { type: Sequelize.STRING(20), allowNull: true },
        { transaction: t }
      );
      await queryInterface.sequelize.query(
        `UPDATE "Restaurantes"
            SET suspension_origen = CASE
              WHEN motivo_suspension ILIKE '%membres%' OR motivo_suspension ILIKE '%pago%' THEN 'membresia'
              ELSE 'manual' END
          WHERE estado = 'suspendido'`,
        { transaction: t }
      );
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('Restaurantes', 'suspension_origen');
  }
};
