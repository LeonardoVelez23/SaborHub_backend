import { Router } from 'express';
import { getAllProductos, getProductoById, createProducto, updateProducto, deleteProducto } from '../controllers/productoController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';
import { revalidar } from '../middlewares/cache.js';

const router = Router();

router.get('/', revalidar, getAllProductos);
router.get('/:id', revalidar, getProductoById);
router.post('/', verifyToken, restrictTo(GRUPO.GESTION), createProducto);
router.put('/:id', verifyToken, restrictTo(GRUPO.GESTION), updateProducto);
router.delete('/:id', verifyToken, restrictTo(GRUPO.ADMIN), deleteProducto);

export default router;
