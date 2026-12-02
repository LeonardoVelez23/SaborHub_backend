'use strict';

/**
 * Motivo y fecha de la suspensión de un restaurante (p. ej. falta de pago
 * mensual): lo escribe el superadmin y lo lee el personal del restaurante.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columnas = await queryInterface.describeTable('Restaurantes');
    if (!columnas.motivo_suspension) {
      await queryInterface.addColumn('Restaurantes', 'motivo_suspension', { type: Sequelize.TEXT, allowNull: true });
    }
    if (!columnas.suspendido_en) {
      await queryInterface.addColumn('Restaurantes', 'suspendido_en', { type: Sequelize.DATE, allowNull: true });
    }
  },

  async down(queryInterface) {
    const columnas = await queryInterface.describeTable('Restaurantes');
    if (columnas.suspendido_en) await queryInterface.removeColumn('Restaurantes', 'suspendido_en');
    if (columnas.motivo_suspension) await queryInterface.removeColumn('Restaurantes', 'motivo_suspension');
  }
};
