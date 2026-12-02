import { Model, DataTypes } from 'sequelize';
import { comoNumero } from './decimal.js';
import sequelize from '../config/database.js';

class Producto extends Model {}

Producto.init({
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  // Único en la sucursal.
  codigo: {
    type: DataTypes.STRING(50),
    allowNull: false
  },
  sucursal_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: { model: 'Sucursales', key: 'id' }
  },
  nombre: {
    type: DataTypes.STRING(150),
    allowNull: false
  },
  descripcion: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  precio: {
    type: DataTypes.DECIMAL(10, 2),
    // Postgres devuelve NUMERIC como texto ("6.00"); la API envía número.
    get() {
      return comoNumero(this.getDataValue('precio'));
    },
    allowNull: false
  },
  cantidad_disponible: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  estado: {
    type: DataTypes.ENUM('disponible', 'no disponible'),
    allowNull: false,
    defaultValue: 'disponible'
  },
  categoria_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'Categorias',
      key: 'id'
    }
  },
  // Nombre del archivo en los assets de la app móvil, sin extensión
  // (assets/images/productos/<imagen_codigo>.webp).
  imagen_codigo: {
    type: DataTypes.STRING(60),
    allowNull: true,
    validate: { is: /^[a-z0-9_]{1,60}$/ }
  },
  // URL pública de la foto subida por el restaurante (Supabase Storage).
  imagen_url: {
    type: DataTypes.STRING(500),
    allowNull: true
  }
}, {
  sequelize,
  modelName: 'Producto',
  tableName: 'Productos',
  timestamps: true,
  indexes: [{ unique: true, fields: ['sucursal_id', 'codigo'] }]
});

export default Producto;
