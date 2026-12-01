import { ErrorNegocio } from '../errors/ErrorNegocio.js';

export const PLATAFORMAS = ['android', 'ios'];

/** Máximo de dispositivos por cliente; se borra el menos renovado (RN-31). */
export const MAXIMO_DISPOSITIVOS = 10;

const validarToken = (token) => {
  if (typeof token !== 'string' || !token.trim()) throw new ErrorNegocio('token es obligatorio');
  if (token.trim().length > 255) throw new ErrorNegocio('token no puede tener más de 255 caracteres');
  return token.trim();
};

/** Registro de los teléfonos que reciben notificaciones push (RF-47, RN-31). */
export const crearDispositivoService = ({ dispositivos, ahora = () => new Date() }) => ({
  /**
   * Registra o renueva el token. Si era de otro cliente (otra sesión en el
   * mismo teléfono), pasa a este.
   */
  registrar: async (clienteId, { token, plataforma } = {}) => {
    const valor = validarToken(token);
    if (!PLATAFORMAS.includes(plataforma)) throw new ErrorNegocio('plataforma debe ser: android o ios');

    const dispositivo = await dispositivos.registrar({ clienteId, token: valor, plataforma, ahora: ahora() });
    await dispositivos.conservarRecientes(clienteId, MAXIMO_DISPOSITIVOS);
    return { plataforma: dispositivo.plataforma, ultimo_registro: dispositivo.ultimo_registro };
  },

  /**
   * Al cerrar sesión, desactivar las notificaciones o antes de eliminar la
   * cuenta. Borrar un token que no existe (o de otro cliente) no es error:
   * el resultado es el mismo, ese cliente no recibe más en ese teléfono.
   */
  eliminar: async (clienteId, { token } = {}) => {
    await dispositivos.eliminarDeClientePorToken(clienteId, validarToken(token));
  }
});
