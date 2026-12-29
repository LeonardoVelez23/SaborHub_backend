import { Router } from 'express';
import {
  cotizarEntrega,
  listarEntregas,
  tomarEntrega,
  marcarEnCamino,
  entregarPedido,
  asignarRepartidor
} from '../controllers/entregaController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';

const router = Router();

router.use(verifyToken);

router.post('/cotizar', restrictTo(GRUPO.CLIENTE), cotizarEntrega);
router.get('/', restrictTo(GRUPO.REPARTO), listarEntregas);
router.post('/:id/tomar', restrictTo(GRUPO.REPARTO), tomarEntrega);
router.post('/:id/en-camino', restrictTo(GRUPO.REPARTO), marcarEnCamino);
router.post('/:id/entregar', restrictTo(GRUPO.REPARTO), entregarPedido);
router.put('/:id/repartidor', restrictTo(GRUPO.ADMIN), asignarRepartidor);

export default router;
