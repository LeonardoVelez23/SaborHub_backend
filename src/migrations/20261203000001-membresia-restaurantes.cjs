'use strict';

/**
 * Vencimiento de la membresía (cobro mensual de la plataforma al restaurante).
 * Fecha sin hora, en la zona del negocio; NULL = sin fecha fijada.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columnas = await queryInterface.describeTable('Restaurantes');
    if (!columnas.membresia_vence_en) {
      await queryInterface.addColumn('Restaurantes', 'membresia_vence_en', { type: Sequelize.DATEONLY, allowNull: true });
    }
  },

  async down(queryInterface) {
    const columnas = await queryInterface.describeTable('Restaurantes');
    if (columnas.membresia_vence_en) await queryInterface.removeColumn('Restaurantes', 'membresia_vence_en');
  }
};
