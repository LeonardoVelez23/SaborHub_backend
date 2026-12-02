import { Model, DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

/**
 * Token de Firebase Cloud Messaging de un teléfono del cliente (RF-47).
 * Único: un token pertenece a un solo cliente (RN-31).
 */
class Dispositivo extends Model {}

Dispositivo.init({
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  cliente_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  token: {
    type: DataTypes.STRING(255),
    allowNull: false,
    unique: true
  },
  plataforma: {
    type: DataTypes.ENUM('android', 'ios'),
    allowNull: false
  },
  ultimo_registro: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  }
}, {
  sequelize,
  modelName: 'Dispositivo',
  tableName: 'Dispositivos',
  timestamps: false
});

export default Dispositivo;
