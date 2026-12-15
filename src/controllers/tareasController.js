import { pedidoDemoradoService } from '../dependencias.js';

/** Disparo externo de tareas programadas (RN-87): solo HTTP. */
export const postPedidosDemorados = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await pedidoDemoradoService.revisar() });
  } catch (error) {
    next(error);
  }
};
