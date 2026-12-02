import { Router } from 'express';
import {
  getSucursalesPublicas,
  getSucursalPublica,
  getSucursalesGestion,
  createSucursal,
  updateSucursal
} from '../controllers/restauranteController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { revalidar } from '../middlewares/cache.js';

const router = Router();

router.get('/', revalidar, getSucursalesPublicas);
router.get('/gestion', verifyToken, restrictTo('admin'), getSucursalesGestion);
router.get('/:id', revalidar, getSucursalPublica);
router.post('/', verifyToken, restrictTo('admin'), createSucursal);
router.put('/:id', verifyToken, restrictTo('admin'), updateSucursal);

export default router;
