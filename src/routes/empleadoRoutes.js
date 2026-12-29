import { Router } from 'express';
import { getAllEmpleados, getEmpleadoById, createEmpleado, updateEmpleado, deleteEmpleado } from '../controllers/empleadoController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';

const router = Router();

router.use(verifyToken);

router.get('/', restrictTo(GRUPO.ADMIN), getAllEmpleados);
router.get('/:id', restrictTo(GRUPO.ATENCION, GRUPO.REPARTO), getEmpleadoById);
router.post('/', restrictTo(GRUPO.ADMIN), createEmpleado);
router.put('/:id', restrictTo(GRUPO.PERSONAL, GRUPO.REPARTO), updateEmpleado);
router.delete('/:id', restrictTo(GRUPO.ADMIN), deleteEmpleado);

export default router;