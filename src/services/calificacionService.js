import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { RegistroDuplicado } from '../errors/RegistroDuplicado.js';
import { SIN_FILTRO } from './alcance.js';

/** Estrellas: entero de 1 a 5 (también acepta "4"). */
export const estrellasDe = (valor) => {
  const numero = typeof valor === 'string' && /^\d+$/.test(valor.trim()) ? Number(valor) : valor;
  if (!Number.isInteger(numero) || numero < 1 || numero > 5) {
    throw new ErrorNegocio('estrellas debe ser un número entero de 1 a 5');
  }
  return numero;
};

/**
 * Calificación de un pedido entregado por su cliente: una sola vez, sin
 * editarla. Guarda la sucursal y el restaurante para el promedio.
 */
export const crearCalificacionService = ({ calificaciones, pedidos, sucursales }) => ({
  calificar: async (pedidoId, usuario, entrada = {}) => {
    const estrellas = estrellasDe(entrada.estrellas);
    const pedido = await pedidos.buscar(pedidoId, SIN_FILTRO);
    if (!pedido) throw new ErrorNegocio('Pedido no encontrado', 404);
    if (pedido.cliente_id !== usuario.id) {
      throw new ErrorNegocio('No tiene permisos para calificar este pedido', 403);
    }
    if (pedido.estado !== 'entregado') {
      throw new ErrorNegocio('Solo se califican los pedidos entregados');
    }
    const yaCalificado = () => new ErrorNegocio('Este pedido ya fue calificado', 409);
    if (await calificaciones.delPedido(pedido.id)) throw yaCalificado();

    const sucursal = await sucursales.buscarConRestaurante(pedido.sucursal_id, SIN_FILTRO);
    try {
      const creada = await calificaciones.crear({
        pedido_id: pedido.id,
        cliente_id: usuario.id,
        sucursal_id: pedido.sucursal_id,
        restaurante_id: sucursal.restaurante_id,
        estrellas
      });
      return {
        id: creada.id,
        pedido_id: creada.pedido_id,
        sucursal_id: creada.sucursal_id,
        restaurante_id: creada.restaurante_id,
        estrellas: creada.estrellas,
        createdAt: creada.createdAt
      };
    } catch (error) {
      if (error instanceof RegistroDuplicado) throw yaCalificado();
      throw error;
    }
  }
});
