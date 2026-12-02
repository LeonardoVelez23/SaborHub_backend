import { estadisticasService } from '../dependencias.js';

/** Dashboard (RF-29 a RF-33): GET /pedidos/stats?desde=&hasta= */
export const getPedidoStats = async (req, res, next) => {
  try {
    const { desde, hasta } = req.query;
    const data = await estadisticasService.resumen(req.user, { desde, hasta });
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};
