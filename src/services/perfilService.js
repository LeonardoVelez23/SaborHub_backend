import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { decodificarImagenBase64, tipoDeImagen } from '../utils/imagen.js';

export { tipoDeImagen };

/** Tamaño máximo de la foto ya decodificada (la app la envía de 512 px). */
export const MAX_BYTES_FOTO = 600 * 1024;

/**
 * Perfil del cliente de la sesión (RF-06): sus datos con la fecha de su
 * foto, y la foto opcional (JPEG, PNG o WebP, máx. 600 KB). Editar los
 * datos usa las reglas de clienteService.
 */
export const crearPerfilService = ({ clientes, fotos, identidades }) => ({
  /**
   * Con `clave_propia` (false si entró con Google o Apple y no fijó
   * una) y los proveedores vinculados, para que la app sepa qué mostrar
   * (RF-51, RN-33).
   */
  obtener: async (clienteId) => {
    const cliente = await clientes.buscarConFoto(clienteId);
    if (!cliente) throw new ErrorNegocio('Cliente no encontrado', 404);
    const { foto, ...datos } = cliente.toJSON();
    const vinculadas = (await identidades?.delCliente(clienteId)) ?? [];
    return {
      ...datos,
      foto_actualizada_en: foto?.updatedAt ?? null,
      proveedores_vinculados: vinculadas.map((i) => ({ proveedor: i.proveedor, correo: i.correo, vinculado_en: i.vinculado_en }))
    };
  },

  /** `imagen` en base64; devuelve la fecha de la foto guardada. */
  guardarFoto: async (clienteId, imagen) => {
    const { contenido, tipo } = decodificarImagenBase64({
      imagen,
      maxBytes: MAX_BYTES_FOTO,
      statusTamano: 400,
      mensajeTamano: 'La imagen es demasiado grande (máximo 600 KB)'
    });
    return fotos.guardar(clienteId, contenido, tipo);
  },

  foto: async (clienteId) => {
    const foto = await fotos.buscar(clienteId);
    if (!foto) throw new ErrorNegocio('No tienes foto de perfil', 404);
    return { tipo: foto.tipo, imagen: Buffer.from(foto.datos).toString('base64'), actualizada_en: foto.updatedAt };
  },

  quitarFoto: (clienteId) => fotos.eliminar(clienteId)
});
