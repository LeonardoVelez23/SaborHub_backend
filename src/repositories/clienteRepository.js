import { sinDuplicados } from '../errors/RegistroDuplicado.js';

const SIN_CONTRASENIA = { exclude: ['contrasenia'] };

/** Acceso a Clientes. `m` son los modelos (se leen al usarse). */
export const crearClienteRepository = (m) => ({
  /** Sin las cuentas eliminadas ni el consumidor final, por apellidos y nombres. */
  listarActivos: () =>
    m.Cliente.findAll({
      where: { eliminado_en: null, es_consumidor_final: false },
      attributes: SIN_CONTRASENIA,
      order: [['apellidos', 'ASC'], ['nombres', 'ASC']]
    }),

  buscar: (id) => m.Cliente.findByPk(id),

  /** Dentro de una transacción (los pedidos lo leen así). */
  porIdEnTransaccion: (id, t) => m.Cliente.findByPk(id, { transaction: t }),

  /** Cliente genérico de los pedidos presenciales sin datos (RN-38). */
  consumidorFinal: (t) => m.Cliente.findOne({ where: { es_consumidor_final: true }, transaction: t }),

  /** Total de clientes registrados (dashboard), sin el consumidor final. */
  contarRegistrados: () => m.Cliente.count({ where: { es_consumidor_final: false } }),

  buscarSinContrasenia: (id) => m.Cliente.findByPk(id, { attributes: SIN_CONTRASENIA }),

  /** Con la fecha de su foto de perfil (`foto.updatedAt`), si tiene. */
  buscarConFoto: (id) =>
    m.Cliente.findByPk(id, {
      attributes: SIN_CONTRASENIA,
      include: { model: m.FotoPerfil, as: 'foto', attributes: ['updatedAt'] }
    }),

  bloquear: (id, t) => m.Cliente.findByPk(id, { lock: t.LOCK.UPDATE, transaction: t }),

  crear: (datos, t) => sinDuplicados(() => m.Cliente.create(datos, t ? { transaction: t } : undefined)),

  actualizar: (cliente, datos, t) =>
    sinDuplicados(() => (t ? cliente.update(datos, { transaction: t }) : cliente.update(datos))),

  eliminar: (cliente) => cliente.destroy()
});
