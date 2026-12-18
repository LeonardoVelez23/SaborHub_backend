import { membresiaAutomaticaService, pedidoDemoradoService } from '../dependencias.js';

/** Disparo externo de tareas programadas (RN-87): solo HTTP. */
export const postPedidosDemorados = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await pedidoDemoradoService.revisar() });
  } catch (error) {
    next(error);
  }
};

/** Disparo externo de la suspensión por membresía vencida. */
export const postMembresias = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await membresiaAutomaticaService.revisar() });
  } catch (error) {
    next(error);
  }
};
