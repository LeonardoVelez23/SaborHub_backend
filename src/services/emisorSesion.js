/**
 * Forma única de la respuesta de inicio de sesión `{token, user}` (RF-02),
 * compartida por el ingreso con contraseña y con Google o Apple.
 * `emitirToken(cuenta, rol)` firma el JWT (20 min clientes, 8 h personal).
 */
export const crearEmisorSesion = ({ emitirToken, rolDeCargo }) => {
  const armar = (cuenta, rol) => {
    const { contrasenia: _, ...datos } = cuenta.toJSON();
    return { token: emitirToken(cuenta, rol), user: { ...datos, rol } };
  };
  return {
    cliente: (cliente) => armar(cliente, 'cliente'),
    /** El rol sale del cargo; el alcance (restaurante, sucursal) va en `user`. */
    personal: (empleado) => armar(empleado, rolDeCargo(empleado.cargo))
  };
};
