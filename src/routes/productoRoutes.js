import { Router } from 'express';
import { getAllProductos, getProductoById, createProducto, updateProducto, deleteProducto } from '../controllers/productoController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { revalidar } from '../middlewares/cache.js';

const router = Router();

router.get('/', revalidar, getAllProductos);
router.get('/:id', revalidar, getProductoById);
router.post('/', verifyToken, restrictTo('admin', 'empleado', 'cajero'), createProducto);
router.put('/:id', verifyToken, restrictTo('admin', 'empleado', 'cajero'), updateProducto);
router.delete('/:id', verifyToken, restrictTo('admin'), deleteProducto);

export default router;
