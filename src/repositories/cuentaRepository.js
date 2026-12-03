import { Op } from 'sequelize';

/**
 * Lo que el inicio de sesión, la recuperación de contraseña y la sesión
 * necesitan de las dos tablas de cuentas: primero Clientes, luego Empleados.
 * `m` son los modelos (se leen al usarse).
 */
export const crearCuentaRepository = (m) => {
  const porCorreoOIdentificacion = (texto) => ({
    where: {
      [Op.or]: [{ correo_electronico: texto.trim().toLowerCase() }, { identificacion: texto.trim() }]
    }
  });

  return {
    /**
     * Todas las cuentas que coinciden con el texto, cliente primero:
     * [{cuenta, esCliente}] (puede haber una de cada tipo con el mismo
     * correo). El consumidor final nunca ingresa (RN-38).
     */
    paraIngresar: async (texto) => {
      const { where } = porCorreoOIdentificacion(texto);
      const candidatas = [];
      const cliente = await m.Cliente.findOne({ where: { ...where, es_consumidor_final: false } });
      if (cliente) candidatas.push({ cuenta: cliente, esCliente: true });
      const empleado = await m.Empleado.findOne(porCorreoOIdentificacion(texto));
      if (empleado) candidatas.push({ cuenta: empleado, esCliente: false });
      return candidatas;
    },

    /**
     * Cuenta a la que va el código de recuperación. Con cliente y empleado
     * del mismo correo: el cliente solo si tiene contraseña propia; si su
     * cuenta nació con Google (sin contraseña propia) el código es del
     * empleado, que si no quedaría sin forma de recuperar la suya. Es
     * determinista: pedir y usar el código elige la misma cuenta.
     */
    porCorreo: async (correo) => {
      const cliente = await m.Cliente.findOne({ where: { correo_electronico: correo, es_consumidor_final: false } });
      if (cliente?.clave_propia) return cliente;
      return (await m.Empleado.findOne({ where: { correo_electronico: correo } })) ?? cliente;
    },

    /** Lo mínimo para validar una sesión. */
    clienteDeSesion: (id) => m.Cliente.findByPk(id, { attributes: ['id', 'eliminado_en'] }),
    empleadoDeSesion: (id) =>
      m.Empleado.findByPk(id, { attributes: ['id', 'cargo', 'restaurante_id', 'sucursal_id'] }),

    actualizar: (cuenta, datos) => cuenta.update(datos),

    sumarIntentoOtp: (cuenta) => cuenta.increment('reset_password_attempts')
  };
};
