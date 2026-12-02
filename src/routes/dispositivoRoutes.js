import { Router } from 'express';
import { putDispositivo, deleteDispositivo } from '../controllers/dispositivoController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';

/** Token de notificaciones push del teléfono del cliente (RF-47, RN-31). */
const router = Router();

router.use(verifyToken, restrictTo(GRUPO.CLIENTE));

router.put('/', putDispositivo);
router.delete('/', deleteDispositivo);

export default router;
