'use strict';

/**
 * Envíos a domicilio (M14, fase 1 — DERCAS 14.9):
 *  - ENUMs: `domicilio` en Pedidos.modalidad y `en camino` en Pedidos.estado.
 *  - Sucursales: configuración de envíos (`envio_*`).
 *  - DireccionesCliente: direcciones guardadas del cliente, con RLS.
 *  - Pedidos: dirección (referencia + copia), distancia, costo de envío,
 *    repartidor asignado y marca de salida `en_camino_en`.
 *
 * `ALTER TYPE ... ADD VALUE` corre fuera de la transacción que usa el esquema
 * actualizado (Postgres no permite usar un valor nuevo en la misma transacción).
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.query(
      `ALTER TYPE "enum_Pedidos_modalidad" ADD VALUE IF NOT EXISTS 'domicilio';`
    );
    await queryInterface.sequelize.query(
      `ALTER TYPE "enum_Pedidos_estado" ADD VALUE IF NOT EXISTS 'en camino';`
    );

    const t = await queryInterface.sequelize.transaction();
    try {
      const sql = (texto) => queryInterface.sequelize.query(texto, { transaction: t });

      // Configuración de envíos por sucursal.
      await queryInterface.addColumn(
        'Sucursales',
        'envio_activo',
        { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'Sucursales',
        'envio_radio_km',
        { type: Sequelize.DECIMAL(5, 2), allowNull: true },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'Sucursales',
        'envio_costo',
        { type: Sequelize.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'Sucursales',
        'envio_minimo',
        { type: Sequelize.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'Sucursales',
        'envio_minutos_extra',
        { type: Sequelize.SMALLINT, allowNull: false, defaultValue: 0 },
        { transaction: t }
      );
      await sql(
        `ALTER TABLE "Sucursales"
           ADD CONSTRAINT "sucursales_envio_radio_rango" CHECK (envio_radio_km IS NULL OR (envio_radio_km >= 0.1 AND envio_radio_km <= 50)),
           ADD CONSTRAINT "sucursales_envio_costo_rango" CHECK (envio_costo >= 0 AND envio_costo <= 1000),
           ADD CONSTRAINT "sucursales_envio_minimo_rango" CHECK (envio_minimo >= 0 AND envio_minimo <= 1000),
           ADD CONSTRAINT "sucursales_envio_minutos_rango" CHECK (envio_minutos_extra >= 0 AND envio_minutos_extra <= 180);`
      );

      // Direcciones guardadas del cliente (máx. 5 en el servicio).
      await queryInterface.createTable(
        'DireccionesCliente',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          cliente_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'Clientes', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE'
          },
          alias: { type: Sequelize.STRING(40), allowNull: false },
          calle: { type: Sequelize.STRING(200), allowNull: false },
          referencia: { type: Sequelize.STRING(200), allowNull: true },
          latitud: { type: Sequelize.DECIMAL(9, 6), allowNull: false },
          longitud: { type: Sequelize.DECIMAL(9, 6), allowNull: false },
          createdAt: { type: Sequelize.DATE, allowNull: false },
          updatedAt: { type: Sequelize.DATE, allowNull: false }
        },
        { transaction: t }
      );
      await sql(
        `ALTER TABLE "DireccionesCliente"
           ADD CONSTRAINT "direcciones_latitud_rango" CHECK (latitud BETWEEN -90 AND 90),
           ADD CONSTRAINT "direcciones_longitud_rango" CHECK (longitud BETWEEN -180 AND 180);`
      );
      await queryInterface.addIndex('DireccionesCliente', ['cliente_id'], {
        name: 'direcciones_cliente_cliente_id',
        transaction: t
      });
      await sql('ALTER TABLE "DireccionesCliente" ENABLE ROW LEVEL SECURITY;');

      // Campos de envío y reparto en Pedidos.
      await queryInterface.addColumn(
        'Pedidos',
        'direccion_id',
        {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: 'DireccionesCliente', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL'
        },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'Pedidos',
        'direccion_entrega',
        { type: Sequelize.JSONB, allowNull: true },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'Pedidos',
        'distancia_km',
        { type: Sequelize.DECIMAL(5, 2), allowNull: true },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'Pedidos',
        'costo_envio',
        { type: Sequelize.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'Pedidos',
        'repartidor_id',
        {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: 'Empleados', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL'
        },
        { transaction: t }
      );
      await queryInterface.addColumn(
        'Pedidos',
        'en_camino_en',
        { type: Sequelize.DATE, allowNull: true },
        { transaction: t }
      );
      await sql(
        `ALTER TABLE "Pedidos"
           ADD CONSTRAINT "pedidos_costo_envio_no_negativo" CHECK (costo_envio >= 0),
           ADD CONSTRAINT "pedidos_distancia_km_no_negativa" CHECK (distancia_km IS NULL OR distancia_km >= 0);`
      );
      await queryInterface.addIndex('Pedidos', ['repartidor_id'], {
        name: 'pedidos_repartidor_id',
        transaction: t
      });
      await queryInterface.addIndex('Pedidos', ['direccion_id'], {
        name: 'pedidos_direccion_id',
        transaction: t
      });

      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  },

  // Postgres no quita valores de un ENUM: se recrean ambos tipos.
  async down(queryInterface) {
    const t = await queryInterface.sequelize.transaction();
    try {
      const sql = (texto) => queryInterface.sequelize.query(texto, { transaction: t });

      await queryInterface.removeIndex('Pedidos', 'pedidos_direccion_id', { transaction: t });
      await queryInterface.removeIndex('Pedidos', 'pedidos_repartidor_id', { transaction: t });
      await sql(
        `ALTER TABLE "Pedidos"
           DROP CONSTRAINT IF EXISTS "pedidos_distancia_km_no_negativa",
           DROP CONSTRAINT IF EXISTS "pedidos_costo_envio_no_negativo";`
      );
      await queryInterface.removeColumn('Pedidos', 'en_camino_en', { transaction: t });
      await queryInterface.removeColumn('Pedidos', 'repartidor_id', { transaction: t });
      await queryInterface.removeColumn('Pedidos', 'costo_envio', { transaction: t });
      await queryInterface.removeColumn('Pedidos', 'distancia_km', { transaction: t });
      await queryInterface.removeColumn('Pedidos', 'direccion_entrega', { transaction: t });
      await queryInterface.removeColumn('Pedidos', 'direccion_id', { transaction: t });

      await queryInterface.dropTable('DireccionesCliente', { transaction: t });

      await sql(
        `ALTER TABLE "Sucursales"
           DROP CONSTRAINT IF EXISTS "sucursales_envio_minutos_rango",
           DROP CONSTRAINT IF EXISTS "sucursales_envio_minimo_rango",
           DROP CONSTRAINT IF EXISTS "sucursales_envio_costo_rango",
           DROP CONSTRAINT IF EXISTS "sucursales_envio_radio_rango";`
      );
      await queryInterface.removeColumn('Sucursales', 'envio_minutos_extra', { transaction: t });
      await queryInterface.removeColumn('Sucursales', 'envio_minimo', { transaction: t });
      await queryInterface.removeColumn('Sucursales', 'envio_costo', { transaction: t });
      await queryInterface.removeColumn('Sucursales', 'envio_radio_km', { transaction: t });
      await queryInterface.removeColumn('Sucursales', 'envio_activo', { transaction: t });

      // El índice parcial `pedidos_sin_aviso_demora` depende del ENUM de estado:
      // se borra antes de recrear el tipo y se vuelve a crear después.
      await sql(`
        DROP INDEX IF EXISTS "pedidos_sin_aviso_demora";
        UPDATE "Pedidos" SET estado = 'listo' WHERE estado = 'en camino';
        ALTER TYPE "enum_Pedidos_estado" RENAME TO "enum_Pedidos_estado_old";
        CREATE TYPE "enum_Pedidos_estado" AS ENUM ('solicitado', 'confirmado', 'en preparación', 'listo', 'entregado', 'cancelado');
        ALTER TABLE "Pedidos" ALTER COLUMN estado DROP DEFAULT;
        ALTER TABLE "Pedidos" ALTER COLUMN estado TYPE "enum_Pedidos_estado"
          USING estado::text::"enum_Pedidos_estado";
        ALTER TABLE "Pedidos" ALTER COLUMN estado SET DEFAULT 'solicitado';
        DROP TYPE "enum_Pedidos_estado_old";
        CREATE INDEX "pedidos_sin_aviso_demora" ON "Pedidos" ("createdAt")
          WHERE estado = 'solicitado' AND aviso_demora_en IS NULL;
      `);

      // El CHECK `pedidos_mesa_solo_presencial` depende del ENUM de modalidad:
      // se quita antes de recrear el tipo y se vuelve a agregar después.
      await sql(`
        ALTER TABLE "Pedidos" DROP CONSTRAINT IF EXISTS "pedidos_mesa_solo_presencial";
        UPDATE "Pedidos" SET modalidad = 'en línea' WHERE modalidad = 'domicilio';
        ALTER TYPE "enum_Pedidos_modalidad" RENAME TO "enum_Pedidos_modalidad_old";
        CREATE TYPE "enum_Pedidos_modalidad" AS ENUM ('presencial', 'en línea');
        ALTER TABLE "Pedidos" ALTER COLUMN modalidad TYPE "enum_Pedidos_modalidad"
          USING modalidad::text::"enum_Pedidos_modalidad";
        DROP TYPE "enum_Pedidos_modalidad_old";
        ALTER TABLE "Pedidos" ADD CONSTRAINT "pedidos_mesa_solo_presencial"
          CHECK (mesa_id IS NULL OR modalidad = 'presencial');
      `);

      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  }
};
