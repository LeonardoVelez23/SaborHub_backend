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
    type: DataTypes.ENUM('presencial', 'en línea', 'domicilio'),
    allowNull: false
  },
  estado: {
    type: DataTypes.ENUM('solicitado', 'confirmado', 'en preparación', 'listo', 'en camino', 'entregado', 'cancelado'),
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
  },
  // Código de 4 dígitos que el cliente da al recibir un pedido en línea;
  // solo lo ve el cliente (null en presenciales y pedidos anteriores).
  codigo_retiro: {
    type: DataTypes.STRING(4),
    allowNull: true
  },
  // Cuándo se avisó que seguía sin confirmar (una sola vez, RN-86).
  aviso_demora_en: {
    type: DataTypes.DATE,
    allowNull: true
  },
  // Intentos fallidos de entrega con código (máx. 5); nunca se publica.
  intentos_codigo: {
    type: DataTypes.SMALLINT,
    allowNull: false,
    defaultValue: 0
  },
  // Envíos a domicilio (M14, RN-89 a RN-93).
  direccion_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: { model: 'DireccionesCliente', key: 'id' }
  },
  // Copia inmutable de la dirección al crear el pedido; null al eliminar la cuenta.
  direccion_entrega: {
    type: DataTypes.JSONB,
    allowNull: true
  },
  distancia_km: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: true,
    get() {
      return comoNumero(this.getDataValue('distancia_km'));
    }
  },
  costo_envio: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    defaultValue: 0,
    get() {
      return comoNumero(this.getDataValue('costo_envio'));
    }
  },
  repartidor_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: { model: 'Empleados', key: 'id' }
  },
  en_camino_en: {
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
