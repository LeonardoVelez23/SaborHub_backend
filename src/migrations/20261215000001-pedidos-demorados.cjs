'use strict';

/**
 * Aviso de pedidos demorados (RF-102, RN-86):
 *  - DispositivosPersonal: tokens de FCM de los teléfonos del personal (un token
 *    pertenece a una sola cuenta; se borra con el empleado).
 *  - Pedidos.aviso_demora_en: cuándo se avisó (una sola vez) que el pedido
 *    seguía sin confirmar.
 *  - Índice parcial para buscar solo los pedidos solicitados sin avisar.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'DispositivosPersonal',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
          empleado_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'Empleados', key: 'id' },
            onDelete: 'CASCADE',
            onUpdate: 'CASCADE'
          },
          token: { type: Sequelize.STRING(255), allowNull: false, unique: true },
          plataforma: { type: Sequelize.ENUM('android', 'ios'), allowNull: false },
          ultimo_registro: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') }
        },
        { transaction: t }
      );
      await queryInterface.addIndex('DispositivosPersonal', ['empleado_id'], {
        name: 'dispositivos_personal_empleado_id',
        transaction: t
      });
      const sql = (texto) => queryInterface.sequelize.query(texto, { transaction: t });
      // Igual que el resto de tablas: sin acceso por la API REST de Supabase.
      await sql('ALTER TABLE "DispositivosPersonal" ENABLE ROW LEVEL SECURITY;');

      await queryInterface.addColumn('Pedidos', 'aviso_demora_en', { type: Sequelize.DATE, allowNull: true }, { transaction: t });
      await sql(
        `CREATE INDEX "pedidos_sin_aviso_demora" ON "Pedidos" ("createdAt") WHERE estado = 'solicitado' AND aviso_demora_en IS NULL`
      );
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS "pedidos_sin_aviso_demora"');
    await queryInterface.removeColumn('Pedidos', 'aviso_demora_en');
    await queryInterface.dropTable('DispositivosPersonal');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_DispositivosPersonal_plataforma"');
  }
};
