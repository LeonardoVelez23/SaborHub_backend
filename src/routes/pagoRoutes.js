import { Router } from 'express';
import { getAllPagos, getMisPagos, getPagoById, getPagoByPedido, createPago, updatePago, deletePago } from '../controllers/pagoController.js';
import { prepararPagoPayphone } from '../controllers/payphoneController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { exigirAppCheck } from '../middlewares/appCheck.js';
import { GRUPO } from '../utils/roles.js';

const router = Router();

router.use(verifyToken);

router.get('/', restrictTo(GRUPO.GESTION), getAllPagos);
// Pago con tarjeta por Payphone (RF-22): devuelve el enlace de pago.
router.post('/payphone/preparar', restrictTo(GRUPO.CLIENTE), exigirAppCheck, prepararPagoPayphone);
// Antes de '/:id' para que "mios" no se lea como un id.
router.get('/mios', restrictTo(GRUPO.CLIENTE), getMisPagos);
router.get('/pedido/:pedidoId', restrictTo(GRUPO.CLIENTE, GRUPO.PERSONAL), getPagoByPedido);
router.get('/:id', restrictTo(GRUPO.CLIENTE, GRUPO.PERSONAL), getPagoById);
router.post('/', restrictTo(GRUPO.CLIENTE, GRUPO.GESTION), createPago);
router.put('/:id', restrictTo(GRUPO.GESTION), updatePago);
router.delete('/:id', restrictTo(GRUPO.ADMIN), deletePago);

export default router;