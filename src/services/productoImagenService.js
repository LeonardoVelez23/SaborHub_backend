import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { decodificarImagenBase64 } from '../utils/imagen.js';
import { SIN_FILTRO, alcanceDe } from './alcance.js';
import { SIN_AVISOS } from './avisoCatalogoService.js';
import { comprobarAlmacen, extraerRutaDeUrl } from './almacen/almacenImagenes.js';

/** Tamaño máximo de la imagen de producto ya decodificada (1 MB). */
export const MAX_BYTES_IMAGEN_PRODUCTO = 1024 * 1024;

const noEncontrado = () => new ErrorNegocio('Producto no encontrado', 404);

/**
 * Gestión de imágenes de productos (subida y borrado en AlmacenImagenes).
 * Funciona con cualquier implementación que cumpla el contrato de
 * `services/almacen/almacenImagenes.js`.
 */
export const crearProductoImagenService = ({
  almacen,
  productos,
  sucursales,
  avisos = SIN_AVISOS,
  ahora = () => Date.now(),
  registro = console
}) => {
  comprobarAlmacen(almacen);

  const borrarSilencioso = async (ruta) => {
    if (!ruta) return;
    try {
      await almacen.borrar(ruta);
    } catch (error) {
      registro.error(`[AlmacenImagenes] No se pudo borrar la imagen (${ruta}):`, error?.message ?? error);
    }
  };

  return {
    /** Sube o reemplaza la foto de un producto y avisa al catálogo de su sucursal. */
    subir: async (id, usuario, datos = {}) => {
      if (!almacen.configurado()) {
        throw new ErrorNegocio('El almacenamiento de imágenes no está configurado', 503);
      }

      const producto = await productos.buscar(id, alcanceDe(usuario));
      if (!producto) throw noEncontrado();

      const { contenido, tipo, extension } = decodificarImagenBase64({
        imagen: datos?.imagen,
        tipoDeclarado: datos?.tipo,
        maxBytes: MAX_BYTES_IMAGEN_PRODUCTO,
        statusTamano: 413,
        mensajeTamano: 'La imagen es demasiado grande (máximo 1 MB)'
      });

      const sucursal = await sucursales.buscar(producto.sucursal_id, SIN_FILTRO);
      if (!sucursal) throw new ErrorNegocio('Sucursal no encontrada', 404);

      const ruta = `restaurante_${sucursal.restaurante_id}/sucursal_${producto.sucursal_id}/producto_${producto.id}-${ahora()}.${extension}`;

      let urlPublica;
      try {
        urlPublica = await almacen.subir({ ruta, contenido, tipo });
      } catch (error) {
        registro.error(`[AlmacenImagenes] No se pudo subir la imagen del producto ${producto.id}:`, error?.message ?? error);
        throw new ErrorNegocio('No se pudo subir la imagen del producto. Inténtalo de nuevo.', 502);
      }

      const imagenAnterior = producto.imagen_url;
      try {
        await productos.actualizar(producto, { imagen_url: urlPublica });
      } catch (error) {
        await borrarSilencioso(ruta);
        throw error;
      }

      const rutaAnterior = extraerRutaDeUrl(imagenAnterior, almacen);
      if (rutaAnterior && rutaAnterior !== ruta) {
        await borrarSilencioso(rutaAnterior);
      }

      avisos.sucursal(producto.sucursal_id);
      return productos.buscarConCategoria(producto.id);
    },

    /** Quita la foto de un producto, borra el archivo si es posible y avisa al catálogo. */
    eliminar: async (id, usuario) => {
      const producto = await productos.buscar(id, alcanceDe(usuario));
      if (!producto) throw noEncontrado();

      const imagenAnterior = producto.imagen_url;
      if (!imagenAnterior) {
        return productos.buscarConCategoria(producto.id);
      }

      await productos.actualizar(producto, { imagen_url: null });

      if (almacen.configurado()) {
        await borrarSilencioso(extraerRutaDeUrl(imagenAnterior, almacen));
      }

      avisos.sucursal(producto.sucursal_id);
      return productos.buscarConCategoria(producto.id);
    }
  };
};
