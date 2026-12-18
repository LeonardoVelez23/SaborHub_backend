import { Op } from 'sequelize';

/** Tokens de notificaciones push de los clientes (RF-47, RN-31). */
export const crearDispositivoRepository = (m) => ({
  /**
   * Crea el token o, si ya existe (de este u otro cliente), lo pasa al
   * titular indicado y renueva `ultimo_registro`. Un solo `INSERT … ON
   * CONFLICT`: dos registros simultáneos del mismo token no chocan.
   */
  registrar: async ({ titularId: clienteId, token, plataforma, ahora }) => {
    await m.Dispositivo.upsert(
      { cliente_id: clienteId, token, plataforma, ultimo_registro: ahora },
      { conflictFields: ['token'] }
    );
    return m.Dispositivo.findOne({ where: { token } });
  },

  /** Deja solo los `maximo` más recientes del cliente. */
  conservarRecientes: async (titularId, maximo) => {
    const sobrantes = await m.Dispositivo.findAll({
      where: { cliente_id: titularId },
      order: [['ultimo_registro', 'DESC'], ['id', 'DESC']],
      offset: maximo,
      attributes: ['id']
    });
    if (sobrantes.length > 0) {
      await m.Dispositivo.destroy({ where: { id: sobrantes.map((d) => d.id) } });
    }
  },

  /** Borra el token solo si es del titular (cliente); devuelve cuántos borró. */
  eliminarDeTitularPorToken: (titularId, token) =>
    m.Dispositivo.destroy({ where: { cliente_id: titularId, token } }),

  tokensDeCliente: async (clienteId) => {
    const filas = await m.Dispositivo.findAll({ where: { cliente_id: clienteId }, attributes: ['token'] });
    return filas.map((d) => d.token);
  },

  /** Tokens que FCM declaró inválidos o no registrados (RN-29). */
  eliminarTokens: (tokens) =>
    tokens.length === 0 ? 0 : m.Dispositivo.destroy({ where: { token: { [Op.in]: tokens } } }),

  /** Para "Descargar mis datos". */
  delCliente: (clienteId) =>
    m.Dispositivo.findAll({
      where: { cliente_id: clienteId },
      attributes: ['token', 'plataforma', 'ultimo_registro'],
      order: [['ultimo_registro', 'DESC']]
    }),

  /** Con la cuenta (también lo hace el CASCADE si se borrara la fila). */
  eliminarDelCliente: (clienteId, t) =>
    m.Dispositivo.destroy({ where: { cliente_id: clienteId }, transaction: t })
});
