import { dispositivoService } from '../dependencias.js';

/** Teléfonos del cliente para notificaciones push (RF-47): solo HTTP. */

export const putDispositivo = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await dispositivoService.registrar(req.user.id, req.body) });
  } catch (error) {
    next(error);
  }
};

export const deleteDispositivo = async (req, res, next) => {
  try {
    await dispositivoService.eliminar(req.user.id, req.body);
    res.status(200).json({ success: true, message: 'Dispositivo eliminado' });
  } catch (error) {
    next(error);
  }
};
