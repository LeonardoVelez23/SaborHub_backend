import { Model, DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

/**
 * Token de Firebase Cloud Messaging de un teléfono del personal (RF-102).
 * Único: un token pertenece a una sola cuenta, de cliente o de personal.
 */
class DispositivoPersonal extends Model {}

DispositivoPersonal.init({
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  empleado_id: { type: DataTypes.INTEGER, allowNull: false },
  token: { type: DataTypes.STRING(255), allowNull: false, unique: true },
  plataforma: { type: DataTypes.ENUM('android', 'ios'), allowNull: false },
  ultimo_registro: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
}, {
  sequelize,
  modelName: 'DispositivoPersonal',
  tableName: 'DispositivosPersonal',
  timestamps: false
});

export default DispositivoPersonal;
