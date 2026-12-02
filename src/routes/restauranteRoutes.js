import { Router } from 'express';
import { getRestaurantes, getRestaurante, createRestaurante, updateRestaurante } from '../controllers/restauranteController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';

const router = Router();

// Rol admin; el servicio limita por nivel (superadmin / admin de restaurante).
router.get('/', verifyToken, restrictTo(GRUPO.ADMIN), getRestaurantes);
router.get('/:id', verifyToken, restrictTo(GRUPO.ADMIN), getRestaurante);
router.post('/', verifyToken, restrictTo(GRUPO.ADMIN), createRestaurante);
router.put('/:id', verifyToken, restrictTo(GRUPO.ADMIN), updateRestaurante);

export default router;
