import { politicas as politicasBase } from './politicas.js';
import { ROL, esCliente } from '../utils/roles.js';
import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { SIN_NOTIFICACIONES } from './notificacionService.js';
import { SIN_AVISOS } from './avisoCatalogoService.js';
import { SIN_FILTRO, alcanceDe, sucursalDeProductos } from './alcance.js';
import { abiertaEn } from './horario.js';
import { pausaBloqueaPedido, pausaVigente, mensajeDePausa } from './pausa.js';
import { evaluarCodigoDeEntrega, evaluarEntregaSinCodigo, generarCodigoRetiro, presentarPedido } from './codigoRetiro.js';
import { validarHoraRetiro, validarHorarioDeRetiro } from './horaRetiro.js';
import { SIN_TIEMPOS } from './tiempoEstimadoService.js';
import { listoEstimadoEn } from './tiempoEstimado.js';
import { evaluarEnvioParaPedido } from './reglasEnvio.js';
import {
  ESTADOS_CON_RESPONSABLE,
  ESTADOS_ELIMINABLES,
  agruparConNotas,
  calcularLineas,
  lineasConNotas,
  cantidadesDeLineas,
  estadoPagoAlCancelar,
  validarCambioDeMesero,
  validarModalidad,
  validarTransicion
} from './reglasPedido.js';

/**
 * Casos de uso de los pedidos (RF-14 a RF-20, RF-26, RF-29 a RF-33).
 * Recibe sus dependencias (repositorios, transacciones y reloj): se prueba
 * con implementaciones en memoria, sin base de datos.
 *
 * `usuario` es el de la sesión: {id, rol}.
 */
/** Estados previos a "listo": el pedido está en la cola de la cocina. */
const ESTADOS_EN_COLA = ['solicitado', 'confirmado', 'en preparación'];

export const crearPedidoService = ({
  pedidos,
  productos,
  pagos,
  clientes,
  mesas,
  empleados,
  carritos,
  sucursales,
  direcciones = null,
  afiliacion,
  transacciones,
  reloj,
  ahora = () => new Date(),
  aLocal = null,
  generarNumero = undefined,
  tiempos = SIN_TIEMPOS,
  notificaciones = SIN_NOTIFICACIONES,
  avisos = SIN_AVISOS,
  politicas = politicasBase
}) => {
  /** El cliente ve lo suyo (se filtra por cliente); el personal, su alcance. */
  const alcanceDel = (usuario) => (esCliente(usuario) ? SIN_FILTRO : alcanceDe(usuario));

  /** null/'' → sin empleado; un id → debe existir y ser de la sucursal del pedido. */
  const empleadoValido = async (id, campo, sucursalId, t) => {
    if (id === undefined || id === null || id === '') return null;
    const empleado = await empleados.porIdEnTransaccion(id, t);
    if (!empleado || empleado.sucursal_id !== sucursalId) {
      throw new ErrorNegocio(`El empleado indicado en ${campo} no existe`);
    }
    return empleado.id;
  };

  /**
   * La sucursal recibe pedidos: activa, con su restaurante activo y dentro de su horario (RN-22).
   * El personal solo registra pedidos de su alcance (RN-21).
   */
  const sucursalQueRecibe = async (sucursalId, usuario, { programado = false, modalidad, retiro = null } = {}) => {
    const sucursal = await sucursales.buscarConRestaurante(sucursalId, alcanceDel(usuario));
    if (!sucursal) throw new ErrorNegocio('Los productos del pedido no son de tu sucursal');
    if (!sucursal.activa || sucursal.restaurante?.estado !== 'activo') {
      throw new ErrorNegocio('Esta sucursal no está recibiendo pedidos por ahora');
    }
    // Un pedido programado se valida contra el horario de la hora de retiro,
    // no contra el de ahora; «lo antes posible» exige estar abierta ya.
    if (!programado && !abiertaEn(sucursal.horario, reloj())) {
      throw new ErrorNegocio('La sucursal está fuera de su horario de atención');
    }
    // Pausa del local (RF-100): frena los pedidos en línea y a domicilio del
    // cliente; los presenciales del personal siguen. Uno programado para
    // después de la pausa se acepta.
    if (
      esCliente(usuario) &&
      (modalidad === 'en línea' || modalidad === 'domicilio') &&
      pausaBloqueaPedido(sucursal.pausada_hasta, ahora(), retiro)
    ) {
      throw new ErrorNegocio(
        mensajeDePausa(sucursal.nombre, pausaVigente(sucursal.pausada_hasta, ahora()), aLocal),
        409,
        { codigo: 'sucursal_pausada' }
      );
    }
    return sucursal;
  };

  /**
   * Mesa de un pedido presencial del personal (RN-39): activa y de la
   * sucursal del pedido. Sin mesa → null.
   */
  const mesaValida = async (mesaId, { deCliente, modalidad, sucursalId }, t) => {
    if (mesaId === undefined || mesaId === null || mesaId === '') return null;
    if (deCliente || modalidad !== 'presencial') {
      throw new ErrorNegocio('Solo los pedidos presenciales del personal llevan mesa');
    }
    const id = Number(mesaId);
    const mesa = Number.isInteger(id) && id > 0 ? await mesas.porIdEnTransaccion(id, t) : null;
    if (!mesa || mesa.sucursal_id !== sucursalId) {
      throw new ErrorNegocio('La mesa indicada no existe en esta sucursal');
    }
    if (!mesa.activa) throw new ErrorNegocio('La mesa indicada está desactivada');
    return mesa.id;
  };

  /**
   * Cliente del pedido: el de la sesión, el indicado por el personal o, en
   * un pedido presencial del personal sin cliente, el consumidor final
   * (RN-38).
   */
  const clienteDelPedido = async ({ usuario, deCliente, clienteId, modalidad }, t) => {
    if (deCliente) return clientes.porIdEnTransaccion(usuario.id, t);
    if (clienteId === undefined || clienteId === null || clienteId === '') {
      if (modalidad !== 'presencial') {
        throw new ErrorNegocio('cliente_id es obligatorio para registrar un pedido a nombre de un cliente');
      }
      const consumidorFinal = await clientes.consumidorFinal(t);
      if (!consumidorFinal) throw new ErrorNegocio('No está configurado el consumidor final', 500);
      return consumidorFinal;
    }
    const cliente = await clientes.porIdEnTransaccion(clienteId, t);
    if (cliente?.es_consumidor_final && modalidad !== 'presencial') {
      throw new ErrorNegocio('El consumidor final solo se usa en pedidos presenciales');
    }
    return cliente;
  };

  /**
   * Bloquea los productos, valida y descuenta el stock: dos pedidos
   * simultáneos no pueden vender la misma unidad (RN-06).
   */
  const reservarStock = async (cantidades, grupos, t) => {
    const filas = await productos.bloquear(cantidades.keys(), t);
    const porId = new Map(filas.map((p) => [p.id, p]));
    const resultado = calcularLineas(cantidades, porId);
    const sucursalId = sucursalDeProductos(filas);
    for (const { producto_id: id, cantidad } of resultado.lineas) {
      await productos.descontar(porId.get(id), cantidad, t);
    }
    // El stock y el tope van por producto; el detalle, por producto y nota.
    return { ...lineasConNotas(resultado.lineas, grupos), sucursalId };
  };

  /** Devuelve al stock las cantidades de las líneas (RN-04, RN-05). */
  const devolverStock = async (detalles, t) => {
    const cantidades = cantidadesDeLineas(detalles);
    if (cantidades.size === 0) return;
    for (const producto of await productos.bloquear(cantidades.keys(), t)) {
      await productos.reponer(producto, cantidades.get(producto.id), t);
    }
  };

  /** Sin los intentos; el código solo lo ve el cliente (RF-98) y la dirección según RN-93. */
  const presentar = (pedido, usuario) =>
    presentarPedido(pedido, {
      paraCliente: esCliente(usuario),
      puedeVerDireccion: politicas.puede(usuario, 'pedido.ver_direccion', {
        clienteId: pedido?.cliente_id,
        repartidorId: pedido?.repartidor_id,
        estado: pedido?.estado
      })
    });

  return {
    /** El cliente ve solo los suyos; el personal, los de su alcance (puede filtrar por cliente). */
    listar: async (usuario, { clienteId } = {}) => {
      const presentarTodos = (filas) => filas.map((fila) => presentar(fila, usuario));
      if (esCliente(usuario)) return presentarTodos(await pedidos.listar({ clienteId: usuario.id, alcance: SIN_FILTRO }));
      const alcance = alcanceDe(usuario);
      // El personal ve la cola por hora de retiro (o de creación) ascendente.
      if (clienteId === undefined) return presentarTodos(await pedidos.listar({ alcance, cola: true }));
      const id = Number(clienteId);
      if (!Number.isInteger(id) || id <= 0) throw new ErrorNegocio('cliente_id inválido');
      return presentarTodos(await pedidos.listar({ clienteId: id, alcance, cola: true }));
    },

    /**
     * Con su `calificacion` (estrellas o null) y, mientras no esté listo,
     * `listo_estimado_en` = max(hora_retiro, creación + tiempo estimado de su sucursal).
     */
    misPedidos: async (clienteId) => {
      const filas = (await pedidos.listarDeCliente(clienteId)).map((fila) =>
        fila.toJSON ? fila.toJSON() : { ...fila }
      );
      const enCola = filas.some((f) => ESTADOS_EN_COLA.includes(f.estado));
      const estimar = enCola ? await tiempos.estimador() : null;
      return filas.map(({ calificacion, intentos_codigo: _intentos, sucursal, ...datos }) => {
        const listoEstimado = ESTADOS_EN_COLA.includes(datos.estado)
          ? listoEstimadoEn({
              horaRetiro: datos.hora_retiro,
              creadoEn: datos.createdAt,
              tiempoMin: estimar(datos.sucursal_id)
            })
          : null;
        const minutosExtra = Number(sucursal?.envio_minutos_extra ?? 0);
        const llegadaEstimada =
          datos.modalidad === 'domicilio' && listoEstimado
            ? new Date(listoEstimado.getTime() + minutosExtra * 60_000).toISOString()
            : null;
        const sucursalLimpia = sucursal
          ? { id: sucursal.id, nombre: sucursal.nombre, restaurante: sucursal.restaurante }
          : sucursal;
        return {
          ...datos,
          ...(sucursal !== undefined && { sucursal: sucursalLimpia }),
          calificacion: calificacion?.estrellas ?? null,
          listo_estimado_en: listoEstimado ? listoEstimado.toISOString() : null,
          llegada_estimada_en: llegadaEstimada
        };
      });
    },

    /** Fuera del alcance del personal: 404, como si no existiera (CA-32). */
    obtener: async (id, usuario) => {
      const pedido = await pedidos.buscarCompleto(id, alcanceDel(usuario), { conCategoria: true });
      if (!pedido) throw new ErrorNegocio('Pedido no encontrado', 404);
      if (esCliente(usuario) && pedido.cliente_id !== usuario.id) {
        throw new ErrorNegocio('No tiene permisos para ver este pedido', 403);
      }
      return presentar(pedido, usuario);
    },

    /**
     * El cliente del pedido sale de la sesión (o de los datos, si lo
     * registra el personal), y la fecha y hora del reloj del servidor
     * (RN-19). Exige la afiliación del cliente al restaurante (RN-27). Si
     * lo hace el cliente, se vacía su carrito.
     */
    crear: async (
      usuario,
      {
        modalidad,
        detalles,
        cliente_id,
        empleado_id,
        empleado_preparacion_id,
        consentimiento_presencial,
        mesa_id,
        hora_retiro,
        direccion_id
      }
    ) => {
      const { pedidoId, sucursalId: sucursalDelPedido } = await transacciones.ejecutar(async (t) => {
        validarModalidad(modalidad);
        const { cantidades, grupos } = agruparConNotas(detalles);
        const retiro = validarHoraRetiro(hora_retiro, { modalidad, ahora: ahora() });

        const deCliente = esCliente(usuario);
        const esDomicilio = modalidad === 'domicilio';
        const conDireccion = direccion_id !== undefined && direccion_id !== null && direccion_id !== '';
        if (esDomicilio && !deCliente) {
          throw new ErrorNegocio('Solo el cliente puede crear pedidos a domicilio');
        }
        if (conDireccion && !esDomicilio) {
          throw new ErrorNegocio('direccion_id solo aplica a pedidos a domicilio');
        }
        if (esDomicilio && !conDireccion) {
          throw new ErrorNegocio('direccion_id es obligatorio para pedidos a domicilio');
        }

        const conMesa = mesa_id !== undefined && mesa_id !== null && mesa_id !== '';
        if (conMesa && (deCliente || modalidad !== 'presencial')) {
          throw new ErrorNegocio('Solo los pedidos presenciales del personal llevan mesa');
        }
        const cliente = await clienteDelPedido({ usuario, deCliente, clienteId: cliente_id, modalidad }, t);
        if (!cliente) throw new ErrorNegocio('El cliente indicado no existe');

        let direccion = null;
        if (esDomicilio) {
          const dirId = Number(direccion_id);
          if (!Number.isInteger(dirId) || dirId <= 0) {
            throw new ErrorNegocio('direccion_id inválido');
          }
          direccion = await direcciones?.buscarDelCliente(dirId, cliente.id, t);
          if (!direccion) throw new ErrorNegocio('Dirección no encontrada', 404);
        }

        const { lineas, total: subtotal, sucursalId } = await reservarStock(cantidades, grupos, t);
        const sucursal = await sucursalQueRecibe(sucursalId, usuario, {
          programado: Boolean(retiro),
          modalidad,
          retiro
        });
        if (retiro) validarHorarioDeRetiro(sucursal.horario, retiro, aLocal);

        const datosEnvio = esDomicilio
          ? evaluarEnvioParaPedido({ sucursal, direccion, subtotal })
          : { distancia_km: null, costo_envio: 0, valor_total: subtotal, direccion_entrega: null };

        const mesaId = await mesaValida(mesa_id, { deCliente, modalidad, sucursalId }, t);
        // El primer pedido afilia al cliente al restaurante (RN-27); un
        // cliente bloqueado ahí no puede pedir. El consumidor final no se
        // afilia (RN-38).
        if (!cliente.es_consumidor_final) {
          await afiliacion.asegurarParaPedido({
            clienteId: cliente.id,
            restaurante: sucursal.restaurante,
            deCliente,
            consentimientoPresencial: consentimiento_presencial,
            t
          });
        }

        // Un cliente no asigna personal a su pedido. El mesero que no
        // indica responsable queda como responsable (RF-56).
        const empleadoPedido =
          empleado_id === undefined && usuario.rol === ROL.MESERO ? usuario.id : empleado_id;
        const empleadoId = deCliente ? null : await empleadoValido(empleadoPedido, 'empleado_id', sucursalId, t);
        const preparacionId = deCliente
          ? null
          : await empleadoValido(empleado_preparacion_id, 'empleado_preparacion_id', sucursalId, t);

        const { fecha, hora } = reloj();
        // Pedido en línea o a domicilio: código de retiro distinto de los activos de la sucursal (RF-98).
        const codigoRetiro =
          modalidad === 'en línea' || esDomicilio
            ? generarCodigoRetiro({
                ocupados: await pedidos.codigosActivos(sucursalId, t),
                ...(generarNumero && { generar: generarNumero })
              })
            : null;

        const pedido = await pedidos.crear(
          {
            fecha,
            hora,
            modalidad,
            estado: 'solicitado',
            valor_total: datosEnvio.valor_total,
            cliente_id: cliente.id,
            empleado_id: empleadoId,
            empleado_preparacion_id: preparacionId,
            sucursal_id: sucursalId,
            mesa_id: mesaId,
            hora_retiro: retiro,
            codigo_retiro: codigoRetiro,
            direccion_id: direccion ? direccion.id : null,
            direccion_entrega: datosEnvio.direccion_entrega,
            distancia_km: datosEnvio.distancia_km,
            costo_envio: datosEnvio.costo_envio
          },
          t
        );
        await pedidos.crearDetalles(pedido.id, lineas, t);
        if (deCliente) await carritos.vaciar(cliente.id, t);
        return { pedidoId: pedido.id, sucursalId };
      });
      // Ya confirmado: el stock bajó, el menú de la sucursal cambió.
      avisos.sucursal(sucursalDelPedido);
      return presentar(await pedidos.buscarCompleto(pedidoId, SIN_FILTRO), usuario);
    },

    /**
     * Avanza el estado, asigna responsables, cambia la modalidad o cancela
     * (RN-01 a RN-04). El pedido se bloquea: dos cancelaciones simultáneas
     * no devuelven el stock dos veces.
     */
    actualizar: async (id, usuario, { estado, empleado_id, empleado_preparacion_id, modalidad, codigo_retiro, entrega_sin_codigo }) => {
      const cambio = await transacciones.ejecutar(async (t) => {
        const pedido = await pedidos.bloquear(id, t, alcanceDe(usuario));
        if (!pedido) throw new ErrorNegocio('Pedido no encontrado', 404);
        if (!politicas.puede(usuario, 'pedido.modificar_sin_restricciones')) {
          validarCambioDeMesero(pedido, { estado, empleado_id, empleado_preparacion_id, modalidad });
        }

        const estadoAnterior = pedido.estado;
        if (entrega_sin_codigo !== undefined && typeof entrega_sin_codigo !== 'boolean') {
          throw new ErrorNegocio('entrega_sin_codigo debe ser true o false');
        }
        if (entrega_sin_codigo && estado !== 'entregado') {
          throw new ErrorNegocio('entrega_sin_codigo solo aplica al pasar el pedido a entregado');
        }
        const sinCodigo = entrega_sin_codigo === true;

        // M14 regla 3: PUT /pedidos/:id no cambia modalidad desde ni hacia domicilio.
        if (modalidad !== undefined) {
          validarModalidad(modalidad);
          if (modalidad !== pedido.modalidad && (pedido.modalidad === 'domicilio' || modalidad === 'domicilio')) {
            throw new ErrorNegocio('No se puede cambiar la modalidad desde ni hacia domicilio');
          }
        }

        // M14 regla 2: en camino y entregado de un pedido a domicilio solo por /entregas
        // (salvo entrega_sin_codigo del admin, desde en camino y con pago aprobado).
        if (pedido.modalidad === 'domicilio') {
          if (estado === 'en camino') {
            throw new ErrorNegocio('Los pedidos a domicilio pasan a "en camino" desde /entregas', 409);
          }
          if (estado === 'entregado' && !sinCodigo) {
            throw new ErrorNegocio('Los pedidos a domicilio se entregan desde /entregas', 409);
          }
        }

        if (estado) validarTransicion(pedido.estado, estado, usuario.rol?.toLowerCase(), pedido.modalidad);

        // Salida del bloqueo: un admin entrega sin código el pedido que agotó los intentos.
        if (sinCodigo) {
          const permiso = evaluarEntregaSinCodigo(pedido, { esAdmin: usuario.rol === ROL.ADMIN });
          if (permiso === 'sin_permiso') {
            throw new ErrorNegocio('Solo un administrador puede entregar sin código de retiro', 403);
          }
          if (permiso === 'no_bloqueado') {
            throw new ErrorNegocio('entrega_sin_codigo solo se permite si el pedido agotó los intentos del código');
          }
          if (pedido.modalidad === 'domicilio') {
            const pago = await pagos.bloquearDelPedido(pedido.id, t);
            if (!pago || pago.estado !== 'aprobado') {
              throw new ErrorNegocio('El pedido a domicilio debe estar pagado para entregarlo sin código', 409, {
                codigo: 'cobro_requerido'
              });
            }
          }
        }
        // Entregar un pedido en línea exige el código que tiene el cliente (RF-98).
        // Un código erróneo cuenta como intento y se guarda aunque se rechace
        // la entrega: el error se lanza ya confirmada la transacción.
        if (!sinCodigo && estado === 'entregado' && (modalidad ?? pedido.modalidad) === 'en línea') {
          const veredicto = evaluarCodigoDeEntrega(pedido, codigo_retiro);
          if (veredicto === 'bloqueado') {
            throw new ErrorNegocio('Demasiados intentos; verifica el pedido con el cliente', 429);
          }
          if (veredicto === 'falta') throw new ErrorNegocio('Pide al cliente su código de retiro');
          if (veredicto === 'incorrecto') {
            await pedidos.actualizar(pedido, { intentos_codigo: (pedido.intentos_codigo ?? 0) + 1 }, t);
            return { rechazo: new ErrorNegocio('El código de retiro no coincide') };
          }
        }

        const nuevoEstado = estado ?? pedido.estado;
        const nuevoEmpleado = empleado_id !== undefined ? empleado_id : pedido.empleado_id;
        if (ESTADOS_CON_RESPONSABLE.includes(nuevoEstado) && !nuevoEmpleado) {
          throw new ErrorNegocio('Debe asignar un empleado responsable para este estado del pedido');
        }
        if (empleado_id) await empleadoValido(empleado_id, 'empleado_id', pedido.sucursal_id, t);
        if (empleado_preparacion_id) {
          await empleadoValido(empleado_preparacion_id, 'empleado_preparacion_id', pedido.sucursal_id, t);
        }
        if (modalidad && modalidad !== 'presencial' && pedido.mesa_id) {
          throw new ErrorNegocio('Un pedido con mesa solo puede ser presencial');
        }

        if (estado === 'cancelado') {
          await devolverStock(await pedidos.detalles(pedido.id, t), t);
          const pago = await pagos.bloquearDelPedido(pedido.id, t);
          const nuevoEstadoPago = pago && estadoPagoAlCancelar(pago.estado);
          if (nuevoEstadoPago) await pagos.actualizar(pago, { estado: nuevoEstadoPago }, t);
        }

        await pedidos.actualizar(
          pedido,
          {
            estado: nuevoEstado,
            empleado_id: nuevoEmpleado,
            empleado_preparacion_id:
              empleado_preparacion_id !== undefined
                ? empleado_preparacion_id || null
                : pedido.empleado_preparacion_id,
            modalidad: modalidad ?? pedido.modalidad,
            // Una sola vez, la primera que llega a "listo".
            ...(nuevoEstado === 'listo' && !pedido.listo_en && { listo_en: ahora() })
          },
          t
        );
        return {
          clienteId: pedido.cliente_id,
          cambioDeEstado: nuevoEstado !== estadoAnterior,
          estado: nuevoEstado,
          stockDevuelto: estado === 'cancelado',
          sucursalId: pedido.sucursal_id
        };
      });
      if (cambio.rechazo) throw cambio.rechazo;
      if (cambio.stockDevuelto) avisos.sucursal(cambio.sucursalId);
      // Después del commit y sin esperar a Firebase (RN-29). El cliente no
      // cambia el estado de sus pedidos, así que siempre lo hizo el personal.
      if (cambio.cambioDeEstado) {
        void notificaciones.pedidoActualizado({ clienteId: cambio.clienteId, pedidoId: Number(id), estado: cambio.estado });
      }
      return presentar(await pedidos.buscarCompleto(id, SIN_FILTRO), usuario);
    },

    /** Solo solicitados o cancelados y sin pago; devuelve el stock (RN-05). */
    eliminar: async (id, usuario) => {
      const devuelto = await transacciones.ejecutar(async (t) => {
        const pedido = await pedidos.bloquear(id, t, alcanceDe(usuario));
        if (!pedido) throw new ErrorNegocio('Pedido no encontrado', 404);
        if (!ESTADOS_ELIMINABLES.includes(pedido.estado)) {
          throw new ErrorNegocio('Solo se pueden eliminar pedidos en estado solicitado o cancelado');
        }
        // El pago (rechazado o reembolsado) es parte del registro contable.
        if (await pagos.contarDelPedido(pedido.id, t)) {
          throw new ErrorNegocio('No se puede eliminar un pedido que tiene un pago registrado');
        }
        // Al cancelar ya se devolvió el stock.
        const devuelveStock = pedido.estado !== 'cancelado';
        if (devuelveStock) {
          await devolverStock(await pedidos.detalles(pedido.id, t), t);
        }
        await pedidos.eliminar(pedido, t);
        return devuelveStock ? pedido.sucursal_id : null;
      });
      if (devuelto) avisos.sucursal(devuelto);
    }
  };
};
