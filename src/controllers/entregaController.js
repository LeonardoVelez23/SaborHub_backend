import { cobrosRepartoService, entregaService } from '../dependencias.js';

/** Cotización y entregas a domicilio (RF-104, RF-106 a RF-108): solo HTTP. */

export const cotizarEntrega = async (req, res, next) => {
  try {
    const data = await entregaService.cotizar(req.user.id, req.body ?? {});
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const listarEntregas = async (req, res, next) => {
  try {
    const data = await entregaService.listar(req.user);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

/** Cierre de caja: GET /entregas/cobros?desde=&hasta= (RF-108). */
export const listarCobros = async (req, res, next) => {
  try {
    const { desde, hasta } = req.query;
    const data = await cobrosRepartoService.resumen(req.user, { desde, hasta });
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const tomarEntrega = async (req, res, next) => {
  try {
    const data = await entregaService.tomar(req.params.id, req.user);
    res.status(200).json({ success: true, message: 'Entrega tomada correctamente', data });
  } catch (error) {
    next(error);
  }
};

export const marcarEnCamino = async (req, res, next) => {
  try {
    const data = await entregaService.marcarEnCamino(req.params.id, req.user);
    res.status(200).json({ success: true, message: 'Pedido marcado en camino', data });
  } catch (error) {
    next(error);
  }
};

export const entregarPedido = async (req, res, next) => {
  try {
    const data = await entregaService.entregar(req.params.id, req.user, req.body ?? {});
    res.status(200).json({ success: true, message: 'Pedido entregado correctamente', data });
  } catch (error) {
    next(error);
  }
};

export const asignarRepartidor = async (req, res, next) => {
  try {
    const data = await entregaService.asignarRepartidor(req.params.id, req.user, req.body ?? {});
    res.status(200).json({ success: true, message: 'Repartidor actualizado correctamente', data });
  } catch (error) {
    next(error);
  }
};
