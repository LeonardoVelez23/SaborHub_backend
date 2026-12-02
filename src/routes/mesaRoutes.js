import { Router } from 'express';
import { getMesas, createMesa, updateMesa, deleteMesa } from '../controllers/mesaController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';

/** Mesas de la sucursal (DERCAS M9, RF-55). */
const router = Router();

router.use(verifyToken);

router.get('/', restrictTo(GRUPO.PERSONAL), getMesas);
router.post('/', restrictTo(GRUPO.GESTION), createMesa);
router.put('/:id', restrictTo(GRUPO.GESTION), updateMesa);
router.delete('/:id', restrictTo(GRUPO.ADMIN), deleteMesa);

export default router;
