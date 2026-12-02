import { Router } from 'express';
import { getMisDatos, eliminarMiCuenta } from '../controllers/privacidadController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';

const router = Router();

router.use(verifyToken, restrictTo(GRUPO.CLIENTE));

router.get('/mis-datos', getMisDatos);
router.delete('/mi-cuenta', eliminarMiCuenta);

export default router;
