import { Model, DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

/**
 * Calificación de 1 a 5 de un pedido entregado. `cliente_id` pasa a null al
 * eliminar la cuenta; las estrellas se conservan para el promedio.
 */
class CalificacionPedido extends Model {}

CalificacionPedido.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    pedido_id: { type: DataTypes.INTEGER, allowNull: false, unique: true },
    cliente_id: { type: DataTypes.INTEGER, allowNull: true },
    sucursal_id: { type: DataTypes.INTEGER, allowNull: false },
    restaurante_id: { type: DataTypes.INTEGER, allowNull: false },
    estrellas: { type: DataTypes.SMALLINT, allowNull: false, validate: { min: 1, max: 5 } }
  },
  { sequelize, modelName: 'CalificacionPedido', tableName: 'CalificacionesPedido', timestamps: true }
);

export default CalificacionPedido;
