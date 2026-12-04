'use strict';

/** Identificador de Google Maps de la sucursal (RF-88, RN-75); NULL = sin enlaces a Google. */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columnas = await queryInterface.describeTable('Sucursales');
    if (!columnas.google_place_id) {
      await queryInterface.addColumn('Sucursales', 'google_place_id', { type: Sequelize.STRING(255), allowNull: true });
    }
  },

  async down(queryInterface) {
    const columnas = await queryInterface.describeTable('Sucursales');
    if (columnas.google_place_id) await queryInterface.removeColumn('Sucursales', 'google_place_id');
  }
};
