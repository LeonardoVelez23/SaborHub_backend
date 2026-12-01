import { sinDuplicados } from '../errors/RegistroDuplicado.js';

/** Cuentas de Google o Apple vinculadas a los clientes (RF-49 a RF-51). */
export const crearIdentidadRepository = (m) => ({
  /** La identidad (proveedor, uid) con su cliente, o null. */
  buscar: (proveedor, uid) =>
    m.IdentidadExterna.findOne({
      where: { proveedor, uid },
      include: { model: m.Cliente, as: 'cliente' }
    }),

  /** Cliente que puede vincular o iniciar sesión con este correo. */
  clientePorCorreo: (correo) =>
    m.Cliente.findOne({ where: { correo_electronico: correo, es_consumidor_final: false, eliminado_en: null } }),

  /** Lanza RegistroDuplicado si la identidad o el proveedor del cliente ya existen. */
  crear: (datos, t) => sinDuplicados(() => m.IdentidadExterna.create(datos, t ? { transaction: t } : undefined)),

  /** Proveedores vinculados, para el perfil y "Descargar mis datos". */
  delCliente: (clienteId, t) =>
    m.IdentidadExterna.findAll({
      where: { cliente_id: clienteId },
      attributes: ['proveedor', 'uid', 'correo', 'vinculado_en'],
      order: [['vinculado_en', 'ASC']],
      transaction: t
    }),

  eliminar: (clienteId, proveedor, t) =>
    m.IdentidadExterna.destroy({ where: { cliente_id: clienteId, proveedor }, transaction: t }),

  /** Con la cuenta (la fila del cliente se conserva anonimizada, RN-34). */
  eliminarDelCliente: (clienteId, t) =>
    m.IdentidadExterna.destroy({ where: { cliente_id: clienteId }, transaction: t })
});
