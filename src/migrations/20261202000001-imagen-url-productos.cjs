'use strict';

/**
 * Añade `imagen_url` (nullable) a Productos para almacenar la URL pública de
 * la foto subida por cada restaurante a Supabase Storage.
 * `imagen_codigo` se conserva para compatibilidad con los assets locales de
 * la app móvil.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columnas = await queryInterface.describeTable('Productos');
    if (!columnas.imagen_url) {
      await queryInterface.addColumn('Productos', 'imagen_url', {
        type: Sequelize.STRING(500),
        allowNull: true
      });
    }
  },

  async down(queryInterface) {
    const columnas = await queryInterface.describeTable('Productos');
    if (columnas.imagen_url) {
      await queryInterface.removeColumn('Productos', 'imagen_url');
    }
  }
};
