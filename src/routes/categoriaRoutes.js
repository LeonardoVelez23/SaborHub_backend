import { Router } from 'express';
import { getAllCategorias, getCategoriaById, createCategoria, updateCategoria, deleteCategoria
} from '../controllers/categoriaController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { GRUPO } from '../utils/roles.js';
import { revalidar } from '../middlewares/cache.js';

const router = Router();

router.get('/', revalidar, getAllCategorias);
router.get('/:id', revalidar, getCategoriaById);
router.post('/', verifyToken, restrictTo(GRUPO.GESTION), createCategoria);
router.put('/:id', verifyToken, restrictTo(GRUPO.GESTION), updateCategoria);
router.delete('/:id', verifyToken, restrictTo(GRUPO.ADMIN), deleteCategoria);

export default router;