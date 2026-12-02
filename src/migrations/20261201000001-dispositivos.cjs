'use strict';

/**
 * Dispositivos del cliente para las notificaciones push (DERCAS M5,
 * RF-46, RF-47, RN-29 a RN-31).
 *
 * Cada fila es el token de Firebase Cloud Messaging de un teléfono. El token
 * es único: pertenece a un solo cliente y pasa al que inicie sesión después
 * en el mismo dispositivo (RN-31). Se borra con la cuenta (CASCADE).
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const sql = (texto, t) => queryInterface.sequelize.query(texto, { transaction: t });
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'Dispositivos',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
          cliente_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'Clientes', key: 'id' },
            onDelete: 'CASCADE',
            onUpdate: 'CASCADE'
          },
          token: { type: Sequelize.STRING(255), allowNull: false, unique: true },
          plataforma: { type: Sequelize.ENUM('android', 'ios'), allowNull: false },
          ultimo_registro: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') }
        },
        { transaction: t }
      );
      await queryInterface.addIndex('Dispositivos', ['cliente_id'], {
        name: 'dispositivos_cliente_id',
        transaction: t
      });
      await sql(`ALTER TABLE "Dispositivos" ADD CONSTRAINT "dispositivos_token_no_vacio" CHECK (length(trim(token)) > 0)`, t);

      // Igual que el resto de tablas: sin acceso por la API REST de Supabase.
      await sql('ALTER TABLE "Dispositivos" ENABLE ROW LEVEL SECURITY;', t);

      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.dropTable('Dispositivos', { transaction: t });
      await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_Dispositivos_plataforma";', { transaction: t });
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  }
};
