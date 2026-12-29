import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { ROL, rolDeCargo as rolDeCargoBase } from '../utils/roles.js';
import { politicas as politicasBase } from './politicas.js';
import { SIN_FILTRO, alcanceDe } from './alcance.js';
import { SIN_NOTIFICACIONES } from './notificacionService.js';
import { MAX_INTENTOS_CODIGO, evaluarCodigoDeEntrega } from './codigoRetiro.js';
import { validarTransicion } from './reglasPedido.js';
import { cotizarEnvio } from './reglasEnvio.js';

const enteroPositivo = (valor, mensaje, status = 400) => {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorNegocio(mensaje, status);
  return n;
};

/**
 * Cotización y operación de entregas a domicilio (RF-105, RF-106 a RF-108,
 * RN-89 a RN-93). El repartidor opera únicamente pedidos de su sucursal;
 * la dirección y el teléfono del cliente solo se revelan al repartidor
 * asignado mientras el pedido está `listo` o `en camino`.
 */
export const crearEntregaService = ({
  pedidos,
  pagos,
  sucursales,
  direcciones,
  empleados,
  transacciones,
  notificaciones = SIN_NOTIFICACIONES,
  politicas = politicasBase,
  rolDeCargo = rolDeCargoBase,
  ahora = () => new Date()
}) => {
  /**
   * Formatea un pedido de entrega respetando la privacidad (RN-93) y el
   * secreto del código de retiro (RF-98).
   */
  const presentarEntrega = (pedido, usuario, { disponible = false } = {}) => {
    if (!pedido) return pedido;
    const plano = pedido.toJSON ? pedido.toJSON() : { ...pedido };
    const {
      intentos_codigo,
      codigo_retiro,
      pago,
      cliente,
      direccion_entrega,
      direccion_id,
      ...resto
    } = plano;

    const puedeVerDireccion =
      !disponible &&
      politicas.puede(usuario, 'pedido.ver_direccion', {
        clienteId: resto.cliente_id,
        repartidorId: resto.repartidor_id,
        estado: resto.estado
      });

    const vista = {
      ...resto,
      pagado: pago?.estado === 'aprobado',
      requiere_codigo: Boolean(codigo_retiro),
      codigo_bloqueado: Boolean(codigo_retiro) && (intentos_codigo ?? 0) >= MAX_INTENTOS_CODIGO
    };

    if (puedeVerDireccion) {
      vista.direccion_id = direccion_id ?? null;
      vista.direccion_entrega = direccion_entrega ?? null;
      if (cliente) {
        vista.cliente = {
          id: cliente.id,
          nombres: cliente.nombres,
          apellidos: cliente.apellidos,
          telefono: cliente.telefono ?? null
        };
      }
    } else if (!disponible && cliente) {
      vista.cliente = {
        id: cliente.id,
        nombres: cliente.nombres,
        apellidos: cliente.apellidos
      };
    }

    return vista;
  };

  return {
    /** Cotiza envío a domicilio para una sucursal, dirección propia y subtotal (RF-105). */
    cotizar: async (clienteId, { sucursal_id, direccion_id, subtotal } = {}) => {
      const sucursalId = enteroPositivo(sucursal_id, 'sucursal_id es obligatorio');
      const direccionId = enteroPositivo(direccion_id, 'direccion_id es obligatorio');
      if (typeof subtotal !== 'number' || !Number.isFinite(subtotal) || subtotal < 0) {
        throw new ErrorNegocio('subtotal debe ser un número mayor o igual a 0');
      }

      const sucursal = await sucursales.buscarConRestaurante(sucursalId, SIN_FILTRO);
      if (!sucursal) throw new ErrorNegocio('Sucursal no encontrada', 404);
      const direccion = await direcciones.buscarDelCliente(direccionId, clienteId);
      if (!direccion) throw new ErrorNegocio('Dirección no encontrada', 404);

      return cotizarEnvio({ sucursal, direccion, subtotal });
    },

    /** Entregas disponibles (listos sin repartidor) y asignadas al repartidor (listo o en camino). */
    listar: async (usuario) => {
      const { disponibles, mias } = await pedidos.listarEntregas(alcanceDe(usuario), usuario.id);
      return {
        disponibles: disponibles.map((p) => presentarEntrega(p, usuario, { disponible: true })),
        mias: mias.map((p) => presentarEntrega(p, usuario))
      };
    },

    /**
     * Toma un pedido a domicilio listo de la sucursal del repartidor (RN-91).
     * Bloqueo de fila: si otro repartidor lo tomó antes → 409. Idempotente si
     * ya era del mismo repartidor.
     */
    tomar: async (id, usuario) => {
      const pedidoId = enteroPositivo(id, 'Pedido no encontrado', 404);
      const alcance = alcanceDe(usuario);
      await transacciones.ejecutar(async (t) => {
        const pedido = await pedidos.bloquear(pedidoId, t, alcance);
        if (!pedido) throw new ErrorNegocio('Pedido no encontrado', 404);
        if (pedido.modalidad !== 'domicilio') {
          throw new ErrorNegocio('Este pedido no es de envío a domicilio');
        }
        if (pedido.estado !== 'listo') {
          throw new ErrorNegocio('Solo se pueden tomar pedidos a domicilio en estado listo', 409);
        }
        if (pedido.repartidor_id && pedido.repartidor_id !== usuario.id) {
          throw new ErrorNegocio('Este pedido ya fue tomado por otro repartidor', 409);
        }
        if (!pedido.repartidor_id) {
          await pedidos.actualizar(
            pedido,
            {
              repartidor_id: usuario.id,
              // RN-02: si aún no tenía empleado responsable, queda el repartidor.
              ...(!pedido.empleado_id && { empleado_id: usuario.id })
            },
            t
          );
        }
      });
      return presentarEntrega(await pedidos.buscarEntrega(pedidoId, alcance), usuario);
    },

    /** Pasa el pedido asignado de `listo` a `en camino` y envía push al cliente. */
    marcarEnCamino: async (id, usuario) => {
      const pedidoId = enteroPositivo(id, 'Pedido no encontrado', 404);
      const alcance = alcanceDe(usuario);
      const cambio = await transacciones.ejecutar(async (t) => {
        const pedido = await pedidos.bloquear(pedidoId, t, alcance);
        if (!pedido) throw new ErrorNegocio('Pedido no encontrado', 404);
        if (pedido.modalidad !== 'domicilio') {
          throw new ErrorNegocio('Este pedido no es de envío a domicilio');
        }
        if (!politicas.puede(usuario, 'entrega.operar', { repartidorId: pedido.repartidor_id })) {
          throw new ErrorNegocio('Solo el repartidor asignado puede marcar este pedido en camino', 403);
        }
        validarTransicion(pedido.estado, 'en camino', usuario.rol, pedido.modalidad);
        await pedidos.actualizar(pedido, { estado: 'en camino', en_camino_en: ahora() }, t);
        return { clienteId: pedido.cliente_id };
      });
      void notificaciones.pedidoActualizado({
        clienteId: cambio.clienteId,
        pedidoId,
        estado: 'en camino'
      });
      return presentarEntrega(await pedidos.buscarEntrega(pedidoId, alcance), usuario);
    },

    /**
     * Entrega el pedido asignado (`en camino → entregado`) validando el código
     * de retiro (RF-98) y el cobro en efectivo cuando corresponde (RF-108).
     */
    entregar: async (id, usuario, { codigo_retiro, cobro_efectivo } = {}) => {
      const pedidoId = enteroPositivo(id, 'Pedido no encontrado', 404);
      if (cobro_efectivo !== undefined && typeof cobro_efectivo !== 'boolean') {
        throw new ErrorNegocio('cobro_efectivo debe ser true o false');
      }
      const alcance = alcanceDe(usuario);
      const cambio = await transacciones.ejecutar(async (t) => {
        const pedido = await pedidos.bloquear(pedidoId, t, alcance);
        if (!pedido) throw new ErrorNegocio('Pedido no encontrado', 404);
        if (pedido.modalidad !== 'domicilio') {
          throw new ErrorNegocio('Este pedido no es de envío a domicilio');
        }
        if (!politicas.puede(usuario, 'entrega.operar', { repartidorId: pedido.repartidor_id })) {
          throw new ErrorNegocio('Solo el repartidor asignado puede entregar este pedido', 403);
        }
        validarTransicion(pedido.estado, 'entregado', usuario.rol, pedido.modalidad);

        // Código de retiro (RF-98): si falla, no se cobra nada y se guarda el intento.
        const veredicto = evaluarCodigoDeEntrega(pedido, codigo_retiro);
        if (veredicto === 'bloqueado') {
          throw new ErrorNegocio('Demasiados intentos; verifica el pedido con el cliente', 429);
        }
        if (veredicto === 'falta') throw new ErrorNegocio('Pide al cliente su código de retiro');
        if (veredicto === 'incorrecto') {
          await pedidos.actualizar(pedido, { intentos_codigo: (pedido.intentos_codigo ?? 0) + 1 }, t);
          return { rechazo: new ErrorNegocio('El código de retiro no coincide') };
        }

        // Cobro (RF-108): en la misma transacción que la entrega.
        const pago = await pagos.bloquearDelPedido(pedido.id, t);
        let pagoAprobado = false;
        if (pago?.estado === 'aprobado') {
          if (cobro_efectivo === true) {
            throw new ErrorNegocio('Este pedido ya está pagado', 409, { codigo: 'ya_pagado' });
          }
        } else {
          if (cobro_efectivo !== true) {
            throw new ErrorNegocio('El pedido no tiene pago aprobado; confirma el cobro en efectivo', 409, {
              codigo: 'cobro_requerido'
            });
          }
          const datosPago = {
            fecha: ahora(),
            valor: pedido.valor_total,
            metodo_pago: 'efectivo',
            // Un pago pendiente por otro método deja su referencia: ya no aplica.
            numero_referencia: null,
            estado: 'aprobado',
            // El cierre de caja suma por quien recibió el dinero (RF-108).
            cobrado_por_id: usuario.id
          };
          if (!pago) {
            await pagos.crear({ pedido_id: pedido.id, ...datosPago }, t);
          } else {
            await pagos.actualizar(pago, datosPago, t);
          }
          pagoAprobado = true;
        }

        await pedidos.actualizar(pedido, { estado: 'entregado' }, t);
        return { clienteId: pedido.cliente_id, pagoAprobado };
      });

      if (cambio.rechazo) throw cambio.rechazo;
      void notificaciones.pedidoActualizado({
        clienteId: cambio.clienteId,
        pedidoId,
        estado: 'entregado'
      });
      if (cambio.pagoAprobado) {
        void notificaciones.pagoActualizado({
          clienteId: cambio.clienteId,
          pedidoId,
          estado: 'aprobado'
        });
      }
      return presentarEntrega(await pedidos.buscarEntrega(pedidoId, alcance), usuario);
    },

    /**
     * Reasigna o libera el repartidor de un pedido a domicilio (solo admin).
     * `repartidor_id: null` lo libera solo en `listo`; con id, reasigna en
     * `listo` o `en camino` a un repartidor de esa sucursal.
     */
    asignarRepartidor: async (id, usuario, { repartidor_id } = {}) => {
      const pedidoId = enteroPositivo(id, 'Pedido no encontrado', 404);
      if (repartidor_id === undefined) {
        throw new ErrorNegocio('repartidor_id es obligatorio (id de repartidor o null)');
      }
      const alcance = alcanceDe(usuario);
      await transacciones.ejecutar(async (t) => {
        const pedido = await pedidos.bloquear(pedidoId, t, alcance);
        if (!pedido) throw new ErrorNegocio('Pedido no encontrado', 404);
        if (pedido.modalidad !== 'domicilio') {
          throw new ErrorNegocio('Solo los pedidos a domicilio tienen repartidor');
        }
        if (repartidor_id === null) {
          if (pedido.estado !== 'listo') {
            throw new ErrorNegocio('Solo se puede liberar el repartidor cuando el pedido está listo');
          }
          await pedidos.actualizar(pedido, { repartidor_id: null }, t);
          return;
        }
        const repId = enteroPositivo(repartidor_id, 'repartidor_id inválido');
        if (!['listo', 'en camino'].includes(pedido.estado)) {
          throw new ErrorNegocio('Solo se puede asignar repartidor cuando el pedido está listo o en camino');
        }
        const empleado = await empleados.porIdEnTransaccion(repId, t);
        if (!empleado || empleado.sucursal_id !== pedido.sucursal_id || rolDeCargo(empleado.cargo) !== ROL.REPARTIDOR) {
          throw new ErrorNegocio('El repartidor indicado no existe o no pertenece a esta sucursal');
        }
        await pedidos.actualizar(
          pedido,
          {
            repartidor_id: empleado.id,
            ...(!pedido.empleado_id && { empleado_id: empleado.id })
          },
          t
        );
      });
      return presentarEntrega(await pedidos.buscarEntrega(pedidoId, alcance), usuario);
    }
  };
};
