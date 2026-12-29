import { ErrorNegocio } from '../errors/ErrorNegocio.js';

const ESTADOS_FINALES = ['entregado', 'cancelado'];

const noEncontrado = () => new ErrorNegocio('Cliente no encontrado', 404);

/** Derechos del cliente sobre sus datos (LOPDP, RNF-21). */
export const crearPrivacidadService = ({
  clientes,
  fotos,
  privacidad,
  afiliaciones,
  dispositivos,
  identidades,
  calificaciones,
  direcciones = null,
  contrasenias,
  transacciones,
  confirmarSinContrasenia,
  ahora = () => new Date()
}) => ({
  /** Todos sus datos en un formato descargable (acceso y portabilidad). */
  misDatos: async (clienteId) => {
    const cliente = await clientes.buscar(clienteId);
    if (!cliente) throw noEncontrado();

    const foto = await fotos.buscar(cliente.id);
    const biometricos = await privacidad.dispositivosBiometricos(cliente.id);
    const carrito = await privacidad.carrito(cliente.id);
    const pedidos = await privacidad.pedidos(cliente.id);
    const restaurantes = await afiliaciones.delCliente(cliente.id);
    const telefonos = await dispositivos.delCliente(cliente.id);
    const proveedores = (await identidades?.delCliente(cliente.id)) ?? [];
    const estrellas = (await calificaciones?.delCliente(cliente.id)) ?? [];
    const direccionesGuardadas = (await direcciones?.listarDelCliente(cliente.id)) ?? [];

    return {
      generado_en: ahora().toISOString(),
      cliente: {
        identificacion: cliente.identificacion,
        nombres: cliente.nombres,
        apellidos: cliente.apellidos,
        correo_electronico: cliente.correo_electronico,
        telefono: cliente.telefono,
        // Obsoleto: solo si quedó guardado de antes del 18-11-2026.
        ...(cliente.tipo_cliente ? { tipo_cliente: cliente.tipo_cliente } : {}),
        registrado_en: cliente.createdAt,
        actualizado_en: cliente.updatedAt
      },
      // Portabilidad: la foto va completa (base64) si la subió.
      foto_perfil: foto
        ? { tipo: foto.tipo, actualizada_en: foto.updatedAt, imagen_base64: Buffer.from(foto.datos).toString('base64') }
        : null,
      // Sin la credencial: solo qué dispositivos tienen el ingreso con huella.
      ingreso_biometrico: biometricos.map((d) => ({
        dispositivo: d.dispositivo,
        activado_en: d.createdAt,
        ultimo_uso: d.ultimo_uso
      })),
      // Teléfonos que reciben notificaciones push (token de FCM, RF-47).
      notificaciones: telefonos.map((d) => ({
        plataforma: d.plataforma,
        token: d.token,
        ultimo_registro: d.ultimo_registro
      })),
      // Cuentas de Google o Apple con las que puede entrar (RF-51).
      proveedores_vinculados: proveedores.map((i) => ({
        proveedor: i.proveedor,
        correo: i.correo,
        vinculado_en: i.vinculado_en
      })),
      carrito: carrito.map((item) => ({
        producto: item.producto?.nombre ?? null,
        cantidad: item.cantidad,
        nota: item.nota ?? null,
        agregado_en: item.createdAt
      })),
      // Con qué restaurantes compartió sus datos (RF-43).
      restaurantes: restaurantes.map((a) => ({
        restaurante: a.restaurante?.nombre ?? null,
        estado: a.estado,
        origen: a.origen,
        version_legal: a.legal_version,
        afiliado_en: a.afiliado_en
      })),
      // Estrellas que dio a pedidos entregados.
      calificaciones: estrellas.map((c) => ({
        pedido_id: c.pedido_id,
        estrellas: c.estrellas,
        calificado_en: c.createdAt
      })),
      // Direcciones guardadas para entregas a domicilio (M14).
      direcciones: direccionesGuardadas.map((d) => ({
        alias: d.alias,
        calle: d.calle,
        referencia: d.referencia ?? null,
        latitud: d.latitud,
        longitud: d.longitud,
        creada_en: d.createdAt,
        actualizada_en: d.updatedAt
      })),
      aceptacion_legal: cliente.legal_version
        ? { version: cliente.legal_version, aceptado_en: cliente.legal_aceptado_en }
        : null,
      pedidos: pedidos.map((p) => ({
        id: p.id,
        fecha: p.fecha,
        hora: p.hora,
        modalidad: p.modalidad,
        estado: p.estado,
        valor_total: p.valor_total,
        costo_envio: p.costo_envio ?? 0,
        distancia_km: p.distancia_km ?? null,
        direccion_entrega: p.direccion_entrega ?? null,
        en_camino_en: p.en_camino_en ?? null,
        hora_retiro: p.hora_retiro ?? null,
        productos: p.detalles.map((d) => ({
          producto: d.producto?.nombre ?? null,
          cantidad: d.cantidad,
          precio_unitario: d.precio_unitario,
          subtotal: d.subtotal,
          nota: d.nota ?? null
        })),
        pago: p.pago
      }))
    };
  },

  /**
   * Elimina la cuenta confirmando con la contraseña o, si la cuenta se creó
   * con Google o Apple y no tiene contraseña propia, volviendo a entrar con
   * el proveedor (`idToken` de menos de 5 minutos, RN-33). Se reemplazan los
   * datos personales (la fila se conserva: los pedidos y pagos la
   * referencian y quedan anónimos por contabilidad). Cambiar la contraseña
   * revoca además el ingreso con huella (hook del modelo).
   */
  eliminarCuenta: async (clienteId, contrasenia, { idToken } = {}) => {
    const conContrasenia = typeof contrasenia === 'string' && contrasenia !== '';
    if (!conContrasenia && !idToken) {
      throw new ErrorNegocio('Ingresa tu contraseña para confirmar');
    }
    await transacciones.ejecutar(async (t) => {
      const cliente = await clientes.bloquear(clienteId, t);
      if (!cliente || cliente.eliminado_en) throw noEncontrado();
      if (cliente.clave_propia === false) {
        await confirmarSinContrasenia(cliente.id, idToken, t);
      } else if (!conContrasenia) {
        throw new ErrorNegocio('Ingresa tu contraseña para confirmar');
      } else if (!(await contrasenias.comparar(contrasenia, cliente.contrasenia))) {
        throw new ErrorNegocio('La contraseña no es correcta');
      }
      if ((await privacidad.contarPedidosAbiertos(cliente.id, ESTADOS_FINALES, t)) > 0) {
        throw new ErrorNegocio(
          'Tienes pedidos en curso. Podrás eliminar tu cuenta cuando se entreguen o se cancelen.'
        );
      }

      await fotos.eliminar(cliente.id, t);
      await privacidad.vaciarCarrito(cliente.id, t);
      await afiliaciones.eliminarDelCliente(cliente.id, t);
      // Ningún teléfono sigue recibiendo sus notificaciones (RF-47).
      await dispositivos.eliminarDelCliente(cliente.id, t);
      // Un ingreso posterior con el mismo Google o Apple empieza de cero (RN-34).
      await identidades?.eliminarDelCliente(cliente.id, t);
      // Las estrellas se conservan para el promedio de la sucursal, sin vínculo con el cliente.
      await calificaciones?.anonimizarDelCliente(cliente.id, t);
      // Direcciones guardadas y copia de dirección en pedidos se borran al eliminar la cuenta (M14).
      await direcciones?.eliminarDelCliente(cliente.id, t);
      await privacidad.limpiarDireccionesDePedidos?.(cliente.id, t);
      await clientes.actualizar(
        cliente,
        {
          identificacion: `ELIMINADO-${cliente.id}`,
          nombres: 'Cliente',
          apellidos: 'eliminado',
          correo_electronico: `eliminado-${cliente.id}@eliminado.invalid`,
          telefono: null,
          contrasenia: await contrasenias.inutilizable(),
          reset_password_token: null,
          reset_password_expires: null,
          reset_password_attempts: 0,
          legal_version: null,
          legal_aceptado_en: null,
          eliminado_en: ahora()
        },
        t
      );
    });
  }
});
