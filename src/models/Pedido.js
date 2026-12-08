import { Model, DataTypes } from 'sequelize';
import { comoNumero } from './decimal.js';
import sequelize from '../config/database.js';

class Pedido extends Model {}

Pedido.init({
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  fecha: {
    type: DataTypes.DATEONLY,
    allowNull: false
  },
  hora: {
    type: DataTypes.TIME,
    allowNull: false
  },
  modalidad: {
    type: DataTypes.ENUM('presencial', 'en línea'),
    allowNull: false
  },
  estado: {
    type: DataTypes.ENUM('solicitado', 'confirmado', 'en preparación', 'listo', 'entregado', 'cancelado'),
    allowNull: false,
    defaultValue: 'solicitado'
  },
  valor_total: {
    type: DataTypes.DECIMAL(10, 2),
    // Postgres devuelve NUMERIC como texto ("6.00"); la API envía número.
    get() {
      return comoNumero(this.getDataValue('valor_total'));
    },
    allowNull: false,
    defaultValue: 0.00
  },
  cliente_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'Clientes',
      key: 'id'
    }
  },
  empleado_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'Empleados',
      key: 'id'
    }
  },
  empleado_preparacion_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'Empleados',
      key: 'id'
    }
  },
  // Sucursal de sus productos (RN-20).
  sucursal_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: { model: 'Sucursales', key: 'id' }
  },
  // Mesa de un pedido presencial del personal (RN-39).
  mesa_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: { model: 'Mesas', key: 'id' }
  },
  // Hora de retiro programada (solo en línea); null = lo antes posible.
  hora_retiro: {
    type: DataTypes.DATE,
    allowNull: true
  },
  // Cuándo pasó a "listo" (una sola vez); base del tiempo estimado.
  listo_en: {
    type: DataTypes.DATE,
    allowNull: true
  }
}, {
  sequelize,
  modelName: 'Pedido',
  tableName: 'Pedidos',
  timestamps: true
});

export default Pedido;
