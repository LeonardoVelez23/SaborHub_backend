import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { alcanceDe } from './alcance.js';
import { ESTADOS, esFechaValida } from './reglasPedido.js';

/**
 * Estadísticas del dashboard (RF-29 a RF-33), separadas de los casos de uso
 * de los pedidos (responsabilidad única): solo leen. Cada usuario ve las de
 * su alcance (RF-41).
 */
export const crearEstadisticasService = ({ pedidos, clientes }) => ({
  /** Fechas opcionales AAAA-MM-DD. */
  resumen: async (usuario, { desde, hasta } = {}) => {
    if (!esFechaValida(desde) || !esFechaValida(hasta)) {
      throw new ErrorNegocio('Parámetros de fecha inválidos. Formato esperado YYYY-MM-DD');
    }
    const rango = { desde, hasta, alcance: alcanceDe(usuario) };

    const totalOrders = await pedidos.contar(rango);
    const totalRevenue = await pedidos.ingresos(rango);
    // Sin rango de fechas. El superadmin ve los clientes de la plataforma;
    // el resto, los que pidieron en su alcance (RN-21).
    const totalClients =
      rango.alcance.nivel === 'plataforma'
        ? await clientes.contarRegistrados()
        : await pedidos.contarClientes(rango.alcance);

    const orderStatusDistribution = Object.fromEntries(ESTADOS.map((e) => [e, 0]));
    for (const { valor, cantidad } of await pedidos.contarPorColumna('estado', rango)) {
      orderStatusDistribution[valor] = cantidad;
    }

    const modalityDistribution = { presencial: 0, 'en línea': 0, domicilio: 0, desconocida: 0 };
    for (const { valor, cantidad } of await pedidos.contarPorColumna('modalidad', rango)) {
      if (valor === 'presencial' || valor === 'en línea' || valor === 'domicilio') {
        modalityDistribution[valor] = cantidad;
      } else {
        modalityDistribution.desconocida += cantidad;
      }
    }

    const popularProducts = await pedidos.masVendidos(rango, 5);

    return {
      totalOrders,
      totalRevenue,
      totalClients,
      orderStatusDistribution,
      modalityDistribution,
      popularProducts
    };
  }
});
