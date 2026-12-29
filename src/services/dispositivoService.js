import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { GRUPO, ROL } from '../utils/roles.js';

export const PLATAFORMAS = ['android', 'ios'];

/** Máximo de dispositivos por titular (cliente o empleado); se borra el menos renovado (RN-31). */
export const MAXIMO_DISPOSITIVOS = 10;

const validarToken = (token) => {
  if (typeof token !== 'string' || !token.trim()) throw new ErrorNegocio('token es obligatorio');
  if (token.trim().length > 255) throw new ErrorNegocio('token no puede tener más de 255 caracteres');
  return token.trim();
};

/**
 * Registro de los teléfonos que reciben notificaciones push (RF-47, RF-102,
 * RN-31, RN-87). Cada rol usa su repositorio (clientes o personal); el token
 * es único entre ambos: al registrarlo en uno se borra del otro (mismo
 * teléfono, otra cuenta).
 */
export const crearDispositivoService = ({ clientes, personal, ahora = () => new Date() }) => {
  const estrategias = Object.fromEntries([
    [ROL.CLIENTE, { propio: clientes, otro: personal }],
    ...[...GRUPO.PERSONAL, ...GRUPO.REPARTO].map((rol) => [rol, { propio: personal, otro: clientes }])
  ]);

  const estrategiaDe = (usuario) => {
    const estrategia = estrategias[usuario?.rol];
    if (!estrategia) throw new ErrorNegocio('Rol sin notificaciones push');
    return estrategia;
  };

  return {
    /**
     * Registra o renueva el token. Si era de otra cuenta (otra sesión en el
     * mismo teléfono), pasa a esta.
     */
    registrar: async (usuario, { token, plataforma } = {}) => {
      const { propio, otro } = estrategiaDe(usuario);
      const valor = validarToken(token);
      if (!PLATAFORMAS.includes(plataforma)) throw new ErrorNegocio('plataforma debe ser: android o ios');

      await otro.eliminarTokens([valor]);
      const dispositivo = await propio.registrar({ titularId: usuario.id, token: valor, plataforma, ahora: ahora() });
      await propio.conservarRecientes(usuario.id, MAXIMO_DISPOSITIVOS);
      return { plataforma: dispositivo.plataforma, ultimo_registro: dispositivo.ultimo_registro };
    },

    /**
     * Al cerrar sesión, desactivar las notificaciones o antes de eliminar la
     * cuenta. Borrar un token que no existe (o de otra cuenta) no es error:
     * el resultado es el mismo, esa cuenta no recibe más en ese teléfono.
     */
    eliminar: async (usuario, { token } = {}) => {
      await estrategiaDe(usuario).propio.eliminarDeTitularPorToken(usuario.id, validarToken(token));
    }
  };
};
