import { Model, DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

/** Negocio que usa la plataforma (DERCAS 12). */
class Restaurante extends Model {}

Restaurante.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    nombre: { type: DataTypes.STRING(150), allowNull: false },
    ruc: { type: DataTypes.STRING(13), allowNull: true, unique: true },
    telefono: { type: DataTypes.STRING(20), allowNull: true },
    correo_electronico: { type: DataTypes.STRING(150), allowNull: true },
    estado: { type: DataTypes.ENUM('activo', 'suspendido'), allowNull: false, defaultValue: 'activo' },
    motivo_suspension: { type: DataTypes.TEXT, allowNull: true },
    suspendido_en: { type: DataTypes.DATE, allowNull: true },
    // Quién suspendió: 'manual' (superadmin) o 'membresia' (automática); null si está activo.
    suspension_origen: { type: DataTypes.STRING(20), allowNull: true, validate: { isIn: [['manual', 'membresia']] } },
    membresia_vence_en: { type: DataTypes.DATEONLY, allowNull: true },
    // Claves de utils/cocinas.js (máx. 5); alimenta el recomendador de locales.
    etiquetas_cocina: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] }
  },
  { sequelize, modelName: 'Restaurante', tableName: 'Restaurantes', timestamps: true }
);

export default Restaurante;
