import { SIN_AVISOS } from './avisoCatalogoService.js';
import { ahoraLocal } from '../utils/reloj.js';
import { limiteSuspension, MOTIVO_MEMBRESIA_VENCIDA } from './membresia.js';

/**
 * Suspensión automática por membresía vencida. Suspende los restaurantes
 * activos que llevan más de `gracia` días vencidos (UPDATE atómico, así dos
 * ejecuciones no se pisan) y avisa el cambio al catálogo. Nunca lanza.
 */
export const crearMembresiaAutomaticaService = ({
  restaurantes,
  avisos = SIN_AVISOS,
  gracia,
  reloj = () => new Date(),
  hoy = () => ahoraLocal().fecha,
  registro = console
}) => ({
  revisar: async () => {
    try {
      const ids = await restaurantes.suspenderVencidos({
        limite: limiteSuspension(hoy(), gracia),
        motivo: MOTIVO_MEMBRESIA_VENCIDA,
        ahora: reloj()
      });
      ids.forEach((id) => avisos.restaurante(id));
      return { suspendidos: ids.length };
    } catch (error) {
      registro.error('Revisión de membresías falló:', error.message);
      return { suspendidos: 0 };
    }
  }
});
