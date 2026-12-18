import { Router } from 'express';
import {
  getAllProductos,
  getProductoById,
  createProducto,
  updateProducto,
  cambiarEstadoProducto,
  deleteProducto,
  subirImagenProducto,
  eliminarImagenProducto
} from '../controllers/productoController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';
import { revalidar } from '../middlewares/cache.js';

const router = Router();

router.get('/', revalidar, getAllProductos);
router.get('/:id', revalidar, getProductoById);
router.post('/', verifyToken, restrictTo(GRUPO.GESTION), createProducto);
router.put('/:id', verifyToken, restrictTo(GRUPO.GESTION), updateProducto);
router.patch('/:id/estado', verifyToken, restrictTo(GRUPO.OPERACION), cambiarEstadoProducto);
router.put('/:id/imagen', verifyToken, restrictTo(GRUPO.GESTION), subirImagenProducto);
router.delete('/:id/imagen', verifyToken, restrictTo(GRUPO.GESTION), eliminarImagenProducto);
router.delete('/:id', verifyToken, restrictTo(GRUPO.ADMIN), deleteProducto);

export default router;
