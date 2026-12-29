import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { ahoraLocal } from '../utils/reloj.js';
import { alcanceDe } from './alcance.js';
import { esFechaValida } from './reglasPedido.js';

const aCentavos = (valor) => Math.round(Number(valor) * 100);

/**
 * Efectivo cobrado por cada repartidor para el cierre de caja (RF-108). Solo
 * lee; cada usuario ve lo de su alcance (RN-21).
 */
export const crearCobrosRepartoService = ({ pagos, ahora = () => new Date() }) => ({
  /** Fechas locales AAAA-MM-DD, ambas incluidas. Sin fechas: hoy. */
  resumen: async (usuario, { desde, hasta } = {}) => {
    const esTexto = (valor) => valor === undefined || typeof valor === 'string';
    if (!esTexto(desde) || !esTexto(hasta) || !esFechaValida(desde) || !esFechaValida(hasta)) {
      throw new ErrorNegocio('Parámetros de fecha inválidos. Formato esperado YYYY-MM-DD');
    }
    const hoy = ahoraLocal(ahora()).fecha;
    const inicio = desde || hasta || hoy;
    const fin = hasta || (inicio > hoy ? inicio : hoy);
    if (inicio > fin) throw new ErrorNegocio('La fecha desde no puede ser posterior a hasta');

    const filas = await pagos.cobrosDeRepartidores(alcanceDe(usuario), { desde: inicio, hasta: fin });
    return {
      desde: inicio,
      hasta: fin,
      total: filas.reduce((suma, fila) => suma + aCentavos(fila.total), 0) / 100,
      repartidores: filas
    };
  }
});
