import { direccionService } from '../dependencias.js';

/** Direcciones de entrega del cliente (RF-105): solo HTTP. */

export const listarDirecciones = async (req, res, next) => {
  try {
    const data = await direccionService.listar(req.user.id);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const crearDireccion = async (req, res, next) => {
  try {
    const data = await direccionService.crear(req.user.id, req.body ?? {});
    res.status(201).json({ success: true, message: 'Dirección creada correctamente', data });
  } catch (error) {
    next(error);
  }
};

export const actualizarDireccion = async (req, res, next) => {
  try {
    const data = await direccionService.actualizar(req.params.id, req.user.id, req.body ?? {});
    res.status(200).json({ success: true, message: 'Dirección actualizada correctamente', data });
  } catch (error) {
    next(error);
  }
};

export const eliminarDireccion = async (req, res, next) => {
  try {
    await direccionService.eliminar(req.params.id, req.user.id);
    res.status(200).json({ success: true, message: 'Dirección eliminada correctamente' });
  } catch (error) {
    next(error);
  }
};
