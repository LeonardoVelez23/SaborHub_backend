import { Router } from 'express';
import { getLegal, getDocumentoLegal } from '../controllers/legalController.js';
import { revalidar } from '../middlewares/cache.js';

const router = Router();

// Públicas: se leen antes de registrarse.
router.get('/', revalidar, getLegal);
router.get('/:tipo', revalidar, getDocumentoLegal);

export default router;
