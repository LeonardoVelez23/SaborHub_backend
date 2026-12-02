'use strict';

/**
 * Ingreso con Google o Apple (DERCAS M1, RF-49 a RF-51, RN-32 a RN-34).
 *
 * - IdentidadesExternas: la cuenta del proveedor vinculada a un cliente.
 *   Única por (proveedor, uid): una identidad pertenece a un solo cliente;
 *   y por (cliente_id, proveedor): un cliente tiene como máximo una por
 *   proveedor. Se borra con el cliente (CASCADE) y al desvincularla.
 * - Clientes.clave_propia: false si la cuenta se creó con Google o
 *   Apple y aún no fijó una contraseña (RN-33). Las cuentas existentes ya
 *   tienen una, por eso el valor por defecto es true.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const sql = (texto, t) => queryInterface.sequelize.query(texto, { transaction: t });
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'IdentidadesExternas',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
          cliente_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'Clientes', key: 'id' },
            onDelete: 'CASCADE',
            onUpdate: 'CASCADE'
          },
          proveedor: { type: Sequelize.ENUM('google', 'apple'), allowNull: false },
          uid: { type: Sequelize.STRING(128), allowNull: false },
          correo: { type: Sequelize.STRING(150), allowNull: true },
          vinculado_en: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') }
        },
        { transaction: t }
      );
      await queryInterface.addConstraint('IdentidadesExternas', {
        fields: ['proveedor', 'uid'],
        type: 'unique',
        name: 'identidades_externas_proveedor_uid',
        transaction: t
      });
      await queryInterface.addConstraint('IdentidadesExternas', {
        fields: ['cliente_id', 'proveedor'],
        type: 'unique',
        name: 'identidades_externas_cliente_proveedor',
        transaction: t
      });
      await sql(
        `ALTER TABLE "IdentidadesExternas" ADD CONSTRAINT "identidades_externas_uid_no_vacio" CHECK (length(trim(uid)) > 0)`,
        t
      );

      // Igual que el resto de tablas: sin acceso por la API REST de Supabase.
      await sql('ALTER TABLE "IdentidadesExternas" ENABLE ROW LEVEL SECURITY;', t);

      await queryInterface.addColumn(
        'Clientes',
        'clave_propia',
        { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
        { transaction: t }
      );

      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.removeColumn('Clientes', 'clave_propia', { transaction: t });
      await queryInterface.dropTable('IdentidadesExternas', { transaction: t });
      await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_IdentidadesExternas_proveedor";', {
        transaction: t
      });
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  }
};
