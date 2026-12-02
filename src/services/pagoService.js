import { politicas as politicasBase } from './politicas.js';
import { esCliente } from '../utils/roles.js';
import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { RegistroDuplicado } from '../errors/RegistroDuplicado.js';
import { SIN_FILTRO, alcanceDe } from './alcance.js';
import { ESTADOS_PAGO_NOTIFICADOS, SIN_NOTIFICACIONES } from './notificacionService.js';

export const METODOS_PAGO = ['efectivo', 'tarjeta', 'transferencia'];

/** Estados que se asignan a mano; `reembolsado` solo lo pone el sistema. */
const ESTADOS_MANUALES = ['pendiente', 'aprobado', 'rechazado'];

const validarMetodo = (metodo) => {
  if (!METODOS_PAGO.includes(metodo)) {
    throw new ErrorNegocio('metodo_pago debe ser: efectivo, tarjeta o transferencia');
  }
};

const validarEstado = (estado) => {
  if (!ESTADOS_MANUALES.includes(estado)) {
    throw new ErrorNegocio('estado debe ser: pendiente, aprobado o rechazado');
  }
};

const validarValor = (valor, totalPedido) => {
  if (Number(valor) <= 0) throw new ErrorNegocio('El valor del pago debe ser mayor a 0');
  // RN-11: el pago cubre exactamente el pedido.
  if (totalPedido !== undefined && Number(valor) !== Number(totalPedido)) {
    throw new ErrorNegocio(
      `El valor del pago (${valor}) debe coincidir con el total del pedido (${totalPedido})`
    );
  }
};

const sinPermiso = () => new ErrorNegocio('No tiene permisos para ver este pago', 403);

/**
 * Pagos registrados en caja o por el personal (RF-21, RF-23 a RF-25,
 * RN-09 a RN-12). El pago con tarjeta en línea está en pagoTarjetaService.
 */
/** El cliente ve lo suyo (se comprueba el dueño); el personal, su alcance (RN-21). */
const alcanceDel = (usuario) => (esCliente(usuario) ? SIN_FILTRO : alcanceDe(usuario));

export const crearPagoService = ({ pagos, pedidos, notificaciones = SIN_NOTIFICACIONES, politicas = politicasBase }) => {
  /** Después de guardar y sin esperar a Firebase (RN-29). */
  const notificar = (clienteId, pedidoId, estado) => {
    if (ESTADOS_PAGO_NOTIFICADOS.includes(estado)) {
      void notificaciones.pagoActualizado({ clienteId, pedidoId, estado });
    }
  };

  return {
    listar: (usuario) => pagos.listar(alcanceDe(usuario)),

    misPagos: (clienteId) => pagos.listarDeCliente(clienteId),

    obtener: async (id, usuario) => {
      const pago = await pagos.buscarDetallado(id, alcanceDel(usuario));
      if (!pago) throw new ErrorNegocio('Pago no encontrado', 404);
      if (!politicas.puede(usuario, 'pago.del_pedido', { clienteId: pago.pedido?.cliente_id })) throw sinPermiso();
      return pago;
    },

    delPedido: async (pedidoId, usuario) => {
      if (esCliente(usuario)) {
        const pedido = await pedidos.buscar(pedidoId, SIN_FILTRO, { atributos: ['id', 'cliente_id'] });
        if (pedido && !politicas.puede(usuario, 'pago.del_pedido', { clienteId: pedido.cliente_id })) throw sinPermiso();
      }
      const pago = await pagos.delPedido(pedidoId, alcanceDel(usuario));
      if (!pago) throw new ErrorNegocio('No se encontró pago para este pedido', 404);
      return pago;
    },

    /**
     * Un pago por pedido, por su total exacto, con el pedido confirmado o
     * después y nunca cancelado. Un cliente no aprueba su propio pago: queda
     * pendiente hasta que el personal lo confirme.
     */
    crear: async (usuario, { pedido_id, fecha, valor, metodo_pago, numero_referencia, estado }) => {
      if (!pedido_id || !fecha || valor === undefined || !metodo_pago) {
        throw new ErrorNegocio('pedido_id, fecha, valor y metodo_pago son obligatorios');
      }
      validarValor(valor);
      validarMetodo(metodo_pago);

      const estadoFinal = politicas.puede(usuario, 'pago.fijar_estado') ? estado || 'pendiente' : 'pendiente';
      validarEstado(estadoFinal);

      const pedido = await pedidos.buscar(pedido_id, alcanceDel(usuario));
      if (!pedido) throw new ErrorNegocio('El pedido indicado no existe');
      if (!politicas.puede(usuario, 'pago.del_pedido', { clienteId: pedido.cliente_id })) {
        throw new ErrorNegocio('No tiene permisos para pagar este pedido', 403);
      }
      if (pedido.estado === 'cancelado') {
        throw new ErrorNegocio('No se puede registrar pago: el pedido está cancelado y no requiere pago');
      }
      if (pedido.estado === 'solicitado') {
        throw new ErrorNegocio('El pedido debe estar al menos confirmado para registrar un pago');
      }
      validarValor(valor, pedido.valor_total);

      const yaPagado = new ErrorNegocio('Este pedido ya tiene un pago registrado');
      if (await pagos.existeDelPedido(pedido_id)) throw yaPagado;

      let pago;
      try {
        pago = await pagos.crear({
          pedido_id,
          fecha,
          valor,
          metodo_pago,
          numero_referencia: numero_referencia?.trim() || null,
          estado: estadoFinal
        });
      } catch (error) {
        // Otro pago se registró al mismo tiempo (pedido_id es único).
        if (error instanceof RegistroDuplicado) throw yaPagado;
        throw error;
      }
      // El cliente solo registra pagos pendientes: lo notificado lo hizo el personal.
      notificar(pedido.cliente_id, pedido.id, estadoFinal);
      return pagos.buscarConResumen(pago.id);
    },

    /** RN-12: no se aprueba el pago de un pedido cancelado. */
    actualizar: async (id, usuario, { fecha, valor, metodo_pago, numero_referencia, estado }) => {
      const pago = await pagos.buscarConPedido(id, alcanceDe(usuario));
      if (!pago) throw new ErrorNegocio('Pago no encontrado', 404);
      const estadoAnterior = pago.estado;

      if (pago.pedido?.estado === 'cancelado' && estado === 'aprobado') {
        throw new ErrorNegocio('No se puede aprobar un pago de un pedido cancelado');
      }
      if (valor !== undefined) validarValor(valor, pago.pedido?.valor_total);
      if (metodo_pago) validarMetodo(metodo_pago);
      if (estado) {
        validarEstado(estado);
        if (estado === 'aprobado') {
          const aprobado = await pagos.aprobadoDelPedido(pago.pedido_id);
          if (aprobado && aprobado.id !== pago.id) {
            throw new ErrorNegocio('Este pedido ya tiene un pago aprobado');
          }
        }
      }

      await pagos.actualizar(pago, {
        fecha: fecha ?? pago.fecha,
        valor: valor ?? pago.valor,
        metodo_pago: metodo_pago ?? pago.metodo_pago,
        numero_referencia:
          numero_referencia !== undefined ? numero_referencia?.trim() || null : pago.numero_referencia,
        estado: estado ?? pago.estado
      });
      if (estado && estado !== estadoAnterior) notificar(pago.pedido?.cliente_id, pago.pedido_id, estado);
      return pagos.buscarConResumen(id);
    },

    eliminar: async (id, usuario) => {
      const pago = await pagos.buscar(id, alcanceDe(usuario));
      if (!pago) throw new ErrorNegocio('Pago no encontrado', 404);
      await pagos.eliminar(pago);
    }
  };
};
