import { Router } from 'express';
import { afiliarme, getMisAfiliaciones, retirarAfiliacion } from '../controllers/afiliacionController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';

const router = Router();

// Mis restaurantes: el cliente acepta, consulta y retira su consentimiento (RF-43, RF-45).
router.get('/', verifyToken, restrictTo(GRUPO.CLIENTE), getMisAfiliaciones);
router.post('/', verifyToken, restrictTo(GRUPO.CLIENTE), afiliarme);
router.delete('/:restauranteId', verifyToken, restrictTo(GRUPO.CLIENTE), retirarAfiliacion);

export default router;
