import { ROL, esCliente } from '../utils/roles.js';

/**
 * Políticas de permisos (abierto/cerrado): cada acción es una fila
 * `accion → (usuario, contexto) => boolean`. Un permiso nuevo o un rol nuevo
 * se agregan aquí, sin tocar los servicios. Las rutas filtran antes por rol
 * con los grupos de `utils/roles.js`; esto decide lo que depende del dato
 * (el dueño, el nivel o el cambio pedido).
 *
 * `contexto.id` es el del perfil afectado; `contexto.clienteId`, el dueño
 * del pedido o pago.
 */
const tiene = (...roles) => (usuario) => roles.includes(usuario?.rol);
const noEs = (...roles) => (usuario) => Boolean(usuario) && !roles.includes(usuario.rol);
const mismoId = (usuario, contexto) => String(usuario?.id) === String(contexto?.id);

export const POLITICAS = Object.freeze({
  /** Modifica un perfil el administrador o el propio usuario (RN-16). */
  'cuenta.modificar': (u, c) => tiene(ROL.ADMIN)(u) || mismoId(u, c),
  /** El administrador cambia la contraseña de otro sin OTP; la suya, con OTP. */
  'cuenta.contrasenia_sin_otp': (u, c) => tiene(ROL.ADMIN)(u) && !mismoId(u, c),

  /** El personal que no es admin solo ve su propio perfil. */
  'empleado.ver': (u, c) => tiene(ROL.ADMIN)(u) || mismoId(u, c),
  /** El cargo define el rol: solo el admin cambia cargo y turno. */
  'empleado.cambiar_cargo_o_turno': tiene(ROL.ADMIN),

  /** Un cliente solo ve su propio perfil; el personal, según su alcance. */
  'cliente.ver': (u, c) => !esCliente(u) || mismoId(u, c),
  /**
   * Solo el superadmin administra la cuenta de un cliente ajeno: la edita,
   * la elimina y le cambia la contraseña sin OTP (RN-28).
   */
  'cliente.administrar_cuenta': (u) => u?.nivel === 'plataforma',

  /** El mesero solo entrega pedidos listos (RN-40); el resto del personal, sin esa restricción. */
  'pedido.modificar_sin_restricciones': noEs(ROL.MESERO),
  /** El cocinero no cancela pedidos (RN-03). */
  'pedido.cancelar': (u) => u?.rol !== ROL.COCINERO,
  /** Un pedido a domicilio en camino solo lo cancela un admin (M14). */
  'pedido.cancelar_en_camino': tiene(ROL.ADMIN),
  /**
   * Privacidad de dirección y teléfono del cliente en pedidos (RN-93):
   * solo el propio cliente o el repartidor asignado mientras esté listo o en camino.
   */
  'pedido.ver_direccion': (u, c) =>
    (esCliente(u) && String(c?.clienteId) === String(u.id)) ||
    (u?.rol === ROL.REPARTIDOR &&
      c?.repartidorId != null &&
      String(c.repartidorId) === String(u.id) &&
      ['listo', 'en camino'].includes(c?.estado)),
  /** Solo el repartidor asignado marca en camino o entrega su pedido (RN-91). */
  'entrega.operar': (u, c) =>
    u?.rol === ROL.REPARTIDOR && c?.repartidorId != null && String(c.repartidorId) === String(u.id),

  /** El cliente solo ve y paga lo de sus pedidos. */
  'pago.del_pedido': (u, c) => !esCliente(u) || c?.clienteId === u.id,
  /** Un cliente no aprueba su propio pago: queda pendiente para el personal. */
  'pago.fijar_estado': (u) => !esCliente(u)
});

export const crearPoliticas = (tabla = POLITICAS) => ({
  /** ¿Puede `usuario` hacer `accion`? Una acción sin política es un error de programación. */
  puede: (usuario, accion, contexto) => {
    const regla = tabla[accion];
    if (!regla) throw new Error(`Acción sin política: ${accion}`);
    return Boolean(regla(usuario, contexto));
  }
});

/** Las de la app; los servicios las reciben inyectadas (src/dependencias.js). */
export const politicas = crearPoliticas();
