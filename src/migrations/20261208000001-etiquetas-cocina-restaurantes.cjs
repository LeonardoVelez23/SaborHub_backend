'use strict';

/** Etiquetas de cocina del restaurante (recomendador de locales); arreglo JSON de claves del catálogo. */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columnas = await queryInterface.describeTable('Restaurantes');
    if (!columnas.etiquetas_cocina) {
      await queryInterface.addColumn('Restaurantes', 'etiquetas_cocina', {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: Sequelize.literal(`'[]'::jsonb`)
      });
    }
  },

  async down(queryInterface) {
    const columnas = await queryInterface.describeTable('Restaurantes');
    if (columnas.etiquetas_cocina) await queryInterface.removeColumn('Restaurantes', 'etiquetas_cocina');
  }
};
