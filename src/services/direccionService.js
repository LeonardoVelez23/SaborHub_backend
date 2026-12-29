import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { MAX_DIRECCIONES } from './reglasEnvio.js';
import { textoObligatorio, textoOpcional } from './restauranteService.js';

const noEncontrada = () => new ErrorNegocio('Dirección no encontrada', 404);

const idValido = (id) => {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw noEncontrada();
  return n;
};

const coordenadaObligatoria = (valor, campo, limite) => {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || Math.abs(valor) > limite) {
    throw new ErrorNegocio(`${campo} debe ser un número entre -${limite} y ${limite}`);
  }
  return valor;
};

const sinIndefinidos = (datos) =>
  Object.fromEntries(Object.entries(datos).filter(([, v]) => v !== undefined));

/**
 * Direcciones de entrega del cliente (RF-104, RN-93).
 * Cada cliente puede guardar hasta 5 direcciones; solo ve y modifica las suyas.
 */
export const crearDireccionService = ({ direcciones, clientes, transacciones }) => {
  const datosDe = (entrada, { nueva }) =>
    sinIndefinidos({
      alias: nueva || entrada.alias !== undefined ? textoObligatorio(entrada.alias, 'alias', 40) : undefined,
      calle: nueva || entrada.calle !== undefined ? textoObligatorio(entrada.calle, 'calle', 200) : undefined,
      referencia: textoOpcional(entrada.referencia, 'referencia', 200),
      latitud:
        nueva || entrada.latitud !== undefined ? coordenadaObligatoria(entrada.latitud, 'latitud', 90) : undefined,
      longitud:
        nueva || entrada.longitud !== undefined ? coordenadaObligatoria(entrada.longitud, 'longitud', 180) : undefined
    });

  return {
    listar: (clienteId) => direcciones.listarDelCliente(clienteId),

    crear: async (clienteId, entrada = {}) => {
      const datos = datosDe(entrada, { nueva: true });
      return transacciones.ejecutar(async (t) => {
        // Bloquear al cliente evita que dos peticiones simultáneas superen el límite de 5.
        await clientes.bloquear(clienteId, t);
        const total = await direcciones.contarDelCliente(clienteId, t);
        if (total >= MAX_DIRECCIONES) {
          throw new ErrorNegocio(`Puedes guardar como máximo ${MAX_DIRECCIONES} direcciones`, 409, {
            codigo: 'limite_direcciones'
          });
        }
        return direcciones.crear({ ...datos, cliente_id: clienteId }, t);
      });
    },

    actualizar: async (id, clienteId, entrada = {}) => {
      const direccion = await direcciones.buscarDelCliente(idValido(id), clienteId);
      if (!direccion) throw noEncontrada();
      const datos = datosDe(entrada, { nueva: false });
      return direcciones.actualizar(direccion, datos);
    },

    eliminar: async (id, clienteId) => {
      const direccion = await direcciones.buscarDelCliente(idValido(id), clienteId);
      if (!direccion) throw noEncontrada();
      await direcciones.eliminar(direccion);
    }
  };
};
