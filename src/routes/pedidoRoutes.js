import { Router } from 'express';
import { getAllPedidos, getPedidoById, createPedido, updatePedido, deletePedido, getMisPedidos, calificarPedido } from '../controllers/pedidoController.js';
import { getPedidoStats } from '../controllers/estadisticasController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';

const router = Router();

router.use(verifyToken);

router.get('/stats', restrictTo(GRUPO.GESTION), getPedidoStats);
router.get('/mios', restrictTo(GRUPO.CLIENTE), getMisPedidos);
router.get('/', restrictTo(GRUPO.CLIENTE, GRUPO.PERSONAL), getAllPedidos);
router.get('/:id', restrictTo(GRUPO.CLIENTE, GRUPO.PERSONAL), getPedidoById);
router.post('/', restrictTo(GRUPO.CLIENTE, GRUPO.ATENCION), createPedido);
router.post('/:id/calificacion', restrictTo(GRUPO.CLIENTE), calificarPedido);
// Una vez hecho el pedido, el cliente no puede cancelarlo ni modificarlo.
// El mesero solo entrega pedidos listos (RN-40, se valida en el servicio).
router.put('/:id', restrictTo(GRUPO.PERSONAL), updatePedido);
router.delete('/:id', restrictTo(GRUPO.ADMIN), deletePedido);

export default router;