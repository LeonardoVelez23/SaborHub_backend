import { sinDuplicados } from '../errors/RegistroDuplicado.js';
import { filtroEmpleados, porId } from './alcance.js';

const SIN_CONTRASENIA = { exclude: ['contrasenia'] };

/** Acceso a Empleados. `m` son los modelos (se leen al usarse). */
export const crearEmpleadoRepository = (m) => ({
  listar: (alcance) =>
    m.Empleado.findAll({
      where: filtroEmpleados(alcance),
      attributes: SIN_CONTRASENIA,
      order: [['apellidos', 'ASC'], ['nombres', 'ASC']]
    }),

  /** Solo si está en el alcance (SIN_FILTRO para el propio perfil). */
  buscar: (id, alcance) => m.Empleado.findOne({ where: porId(id, filtroEmpleados(alcance)) }),

  /** Sin filtro de alcance, dentro de una transacción (el pedido valida la sucursal). */
  porIdEnTransaccion: (id, t) => m.Empleado.findByPk(id, { transaction: t }),

  buscarSinContrasenia: (id, alcance) =>
    m.Empleado.findOne({ where: porId(id, filtroEmpleados(alcance)), attributes: SIN_CONTRASENIA }),

  /** Sin filtro de alcance: solo para administración desde el servidor. */
  porCorreo: (correo) => m.Empleado.findOne({ where: { correo_electronico: correo } }),

  /** Empleados con ese cargo exacto, sin contraseña. */
  conCargo: (cargo) => m.Empleado.findAll({ where: { cargo }, attributes: SIN_CONTRASENIA, order: [['id', 'ASC']] }),

  crear: (datos) => sinDuplicados(() => m.Empleado.create(datos)),

  actualizar: (empleado, datos) => sinDuplicados(() => empleado.update(datos)),

  eliminar: (empleado) => empleado.destroy()
});
