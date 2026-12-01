import { Model, DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

/**
 * Cuenta de Google o Apple vinculada a un cliente (RF-49 a RF-51, RN-32).
 * Única por (proveedor, uid) y por (cliente_id, proveedor).
 */
class IdentidadExterna extends Model {}

IdentidadExterna.init({
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  cliente_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  proveedor: {
    type: DataTypes.ENUM('google', 'apple'),
    allowNull: false
  },
  uid: {
    type: DataTypes.STRING(128),
    allowNull: false
  },
  correo: {
    type: DataTypes.STRING(150),
    allowNull: true
  },
  vinculado_en: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  }
}, {
  sequelize,
  modelName: 'IdentidadExterna',
  tableName: 'IdentidadesExternas',
  timestamps: false
});

export default IdentidadExterna;
