import { Op } from 'sequelize';

/**
 * Tokens de notificaciones push del personal (RF-102). Mismo contrato de
 * titular que `dispositivoRepository` (registrar, conservarRecientes,
 * eliminarDeTitularPorToken, eliminarTokens): el servicio los usa por igual.
 */
export const crearDispositivoPersonalRepository = (m) => ({
  /** Un solo `INSERT … ON CONFLICT`: si el token era de otro empleado, pasa a este. */
  registrar: async ({ titularId, token, plataforma, ahora }) => {
    await m.DispositivoPersonal.upsert(
      { empleado_id: titularId, token, plataforma, ultimo_registro: ahora },
      { conflictFields: ['token'] }
    );
    return m.DispositivoPersonal.findOne({ where: { token } });
  },

  /** Deja solo los `maximo` más recientes del empleado. */
  conservarRecientes: async (titularId, maximo) => {
    const sobrantes = await m.DispositivoPersonal.findAll({
      where: { empleado_id: titularId },
      order: [['ultimo_registro', 'DESC'], ['id', 'DESC']],
      offset: maximo,
      attributes: ['id']
    });
    if (sobrantes.length > 0) {
      await m.DispositivoPersonal.destroy({ where: { id: sobrantes.map((d) => d.id) } });
    }
  },

  /** Borra el token solo si es del empleado; devuelve cuántos borró. */
  eliminarDeTitularPorToken: (titularId, token) =>
    m.DispositivoPersonal.destroy({ where: { empleado_id: titularId, token } }),

  /** Tokens que FCM declaró inválidos o no registrados (RN-29). */
  eliminarTokens: (tokens) =>
    tokens.length === 0 ? 0 : m.DispositivoPersonal.destroy({ where: { token: { [Op.in]: tokens } } }),

  /**
   * Tokens con el cargo de su dueño, de los empleados de la sucursal. El
   * servicio decide a quién avisar según el cargo.
   */
  tokensDeSucursal: async (sucursalId) => {
    const filas = await m.DispositivoPersonal.findAll({
      attributes: ['token'],
      include: { model: m.Empleado, as: 'empleado', attributes: ['cargo'], where: { sucursal_id: sucursalId }, required: true }
    });
    return filas.map((f) => ({ token: f.token, cargo: f.empleado.cargo }));
  }
});
