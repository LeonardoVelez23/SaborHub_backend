'use strict';

/**
 * Calificación de 1 a 5 estrellas de un pedido entregado (recomendador de
 * locales). Una por pedido. Al eliminar la cuenta se anonimiza `cliente_id`
 * y se conservan las estrellas para el promedio de la sucursal.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'CalificacionesPedido',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
          pedido_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            unique: true,
            references: { model: 'Pedidos', key: 'id' },
            onDelete: 'CASCADE',
            onUpdate: 'CASCADE'
          },
          cliente_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'Clientes', key: 'id' },
            onDelete: 'SET NULL',
            onUpdate: 'CASCADE'
          },
          sucursal_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'Sucursales', key: 'id' },
            onUpdate: 'CASCADE'
          },
          restaurante_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'Restaurantes', key: 'id' },
            onUpdate: 'CASCADE'
          },
          estrellas: { type: Sequelize.SMALLINT, allowNull: false },
          createdAt: { type: Sequelize.DATE, allowNull: false },
          updatedAt: { type: Sequelize.DATE, allowNull: false }
        },
        { transaction: t }
      );
      const sql = (texto) => queryInterface.sequelize.query(texto, { transaction: t });
      await sql(
        'ALTER TABLE "CalificacionesPedido" ADD CONSTRAINT "calificaciones_estrellas_rango" CHECK (estrellas BETWEEN 1 AND 5)'
      );
      await queryInterface.addIndex('CalificacionesPedido', ['sucursal_id'], {
        name: 'calificaciones_sucursal_id',
        transaction: t
      });
      await queryInterface.addIndex('CalificacionesPedido', ['cliente_id'], {
        name: 'calificaciones_cliente_id',
        transaction: t
      });
      await queryInterface.addIndex('CalificacionesPedido', ['restaurante_id'], {
        name: 'calificaciones_restaurante_id',
        transaction: t
      });
      // Igual que el resto de tablas: sin acceso por la API REST de Supabase.
      await sql('ALTER TABLE "CalificacionesPedido" ENABLE ROW LEVEL SECURITY;');
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    await queryInterface.dropTable('CalificacionesPedido');
  }
};
