import { Model, DataTypes } from 'sequelize';
import sequelize from '../config/database.js';
import { comoNumero } from './decimal.js';

/** Dirección de entrega guardada por un cliente (M14, RN-89). */
class DireccionCliente extends Model {}

DireccionCliente.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    cliente_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: 'Clientes', key: 'id' }
    },
    alias: { type: DataTypes.STRING(40), allowNull: false },
    calle: { type: DataTypes.STRING(200), allowNull: false },
    referencia: { type: DataTypes.STRING(200), allowNull: true },
    latitud: {
      type: DataTypes.DECIMAL(9, 6),
      allowNull: false,
      get() {
        return comoNumero(this.getDataValue('latitud'));
      }
    },
    longitud: {
      type: DataTypes.DECIMAL(9, 6),
      allowNull: false,
      get() {
        return comoNumero(this.getDataValue('longitud'));
      }
    }
  },
  {
    sequelize,
    modelName: 'DireccionCliente',
    tableName: 'DireccionesCliente',
    timestamps: true
  }
);

export default DireccionCliente;
