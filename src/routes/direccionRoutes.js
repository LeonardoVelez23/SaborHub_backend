import { Router } from 'express';
import {
  listarDirecciones,
  crearDireccion,
  actualizarDireccion,
  eliminarDireccion
} from '../controllers/direccionController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';

const router = Router();

router.use(verifyToken, restrictTo(GRUPO.CLIENTE));

router.get('/', listarDirecciones);
router.post('/', crearDireccion);
router.put('/:id', actualizarDireccion);
router.delete('/:id', eliminarDireccion);

export default router;
