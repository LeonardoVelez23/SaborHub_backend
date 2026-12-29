import { Router } from 'express';
import { getRestaurantes, getRestaurante, getEstadoPropio, createRestaurante, updateRestaurante, renovarMembresia } from '../controllers/restauranteController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';

const router = Router();

// Rol admin; el servicio limita por nivel (superadmin / admin de restaurante).
router.get('/', verifyToken, restrictTo(GRUPO.ADMIN), getRestaurantes);
// Antes de '/:id' para no chocar. Todo el personal con restaurante (cualquier cargo, incluido repartidor).
router.get('/mio/estado', verifyToken, restrictTo(GRUPO.PERSONAL, GRUPO.REPARTO), getEstadoPropio);
router.get('/:id', verifyToken, restrictTo(GRUPO.ADMIN), getRestaurante);
router.post('/', verifyToken, restrictTo(GRUPO.ADMIN), createRestaurante);
router.post('/:id/membresia/renovar', verifyToken, restrictTo(GRUPO.ADMIN), renovarMembresia);
router.put('/:id', verifyToken, restrictTo(GRUPO.ADMIN), updateRestaurante);

export default router;
