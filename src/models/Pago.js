import { Model, DataTypes } from 'sequelize';
import { comoNumero } from './decimal.js';
import sequelize from '../config/database.js';

class Pago extends Model {}

Pago.init({
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  pedido_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    unique: true, // One-to-one relationship constraint
    references: {
      model: 'Pedidos',
      key: 'id'
    }
  },
  fecha: {
    type: DataTypes.DATE,
    allowNull: false
  },
  valor: {
    type: DataTypes.DECIMAL(10, 2),
    // Postgres devuelve NUMERIC como texto ("6.00"); la API envía número.
    get() {
      return comoNumero(this.getDataValue('valor'));
    },
    allowNull: false
  },
  metodo_pago: {
    type: DataTypes.ENUM('efectivo', 'tarjeta', 'transferencia'),
    allowNull: false
  },
  numero_referencia: {
    type: DataTypes.STRING(100),
    allowNull: true
  },
  estado: {
    type: DataTypes.ENUM('pendiente', 'aprobado', 'rechazado', 'reembolsado'),
    allowNull: false,
    defaultValue: 'pendiente'
  },
  // Repartidor que cobró en efectivo al entregar (RF-108); NULL si cobró la caja.
  cobrado_por_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: { model: 'Empleados', key: 'id' }
  }
}, {
  sequelize,
  modelName: 'Pago',
  tableName: 'Pagos',
  timestamps: true
});

export default Pago;
