import { Router } from 'express';
import {
  getSucursalesPublicas,
  getSucursalPublica,
  getSucursalesRecomendadas,
  getSucursalesGestion,
  createSucursal,
  updateSucursal
} from '../controllers/restauranteController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';
import { revalidar } from '../middlewares/cache.js';

const router = Router();

router.get('/', revalidar, getSucursalesPublicas);
// Antes de '/:id' para que "recomendadas" no se lea como un id.
router.get('/recomendadas', getSucursalesRecomendadas);
router.get('/gestion', verifyToken, restrictTo(GRUPO.ADMIN), getSucursalesGestion);
router.get('/:id', revalidar, getSucursalPublica);
router.post('/', verifyToken, restrictTo(GRUPO.ADMIN), createSucursal);
router.put('/:id', verifyToken, restrictTo(GRUPO.ADMIN), updateSucursal);

export default router;
