import { Model, DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// Campos que nunca deben salir en una respuesta JSON: la contraseña y el OTP
// de recuperación (con el OTP cualquiera podría cambiar la contraseña).
const CAMPOS_PRIVADOS = [
  'contrasenia',
  // Obsoleto (18-11-2026): ya no se pide ni se muestra; solo sale en la
  // exportación de datos del cliente (privacidadService).
  'tipo_cliente',
  'reset_password_token',
  'reset_password_expires',
  'reset_password_attempts'
];

class Cliente extends Model {
  toJSON() {
    const values = { ...this.get() };
    for (const campo of CAMPOS_PRIVADOS) delete values[campo];
    return values;
  }
}

Cliente.init({
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  identificacion: {
    type: DataTypes.STRING(20),
    allowNull: false,
    unique: true
  },
  nombres: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  apellidos: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  correo_electronico: {
    type: DataTypes.STRING(150),
    allowNull: false,
    unique: true,
    validate: {
      isEmail: true
    }
  },
  telefono: {
    type: DataTypes.STRING(20),
    allowNull: true
  },
  tipo_cliente: {
    // Obsoleto: opcional desde la migración 20261118000001.
    type: DataTypes.ENUM('Estudiante', 'Docente', 'Personal Administrativo', 'Persona externa'),
    allowNull: true
  },
  contrasenia: {
    type: DataTypes.STRING(255),
    allowNull: false
  },
  reset_password_token: {
    type: DataTypes.STRING(255),
    allowNull: true
  },
  reset_password_expires: {
    type: DataTypes.DATE,
    allowNull: true
  },
  // Versión de los términos y la política de datos aceptada al registrarse
  // y cuándo (LOPDP). Null si lo creó el personal desde el panel.
  legal_version: {
    type: DataTypes.STRING(20),
    allowNull: true
  },
  legal_aceptado_en: {
    type: DataTypes.DATE,
    allowNull: true
  },
  // Fecha en que el cliente eliminó su cuenta (datos ya anonimizados).
  eliminado_en: {
    type: DataTypes.DATE,
    allowNull: true
  },
  // Cliente genérico de los pedidos presenciales sin datos del comensal
  // (RN-38): no inicia sesión ni se lista, edita o elimina.
  es_consumidor_final: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  // False si la cuenta se creó con Google o Apple y aún no fijó una
  // contraseña (RN-33). Pasa a true al fijarla (hook en models/index.js).
  clave_propia: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  // Intentos fallidos con el OTP vigente (máximo OTP_MAX_ATTEMPTS).
  reset_password_attempts: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  }
}, {
  sequelize,
  modelName: 'Cliente',
  tableName: 'Clientes',
  timestamps: true
});

export default Cliente;
