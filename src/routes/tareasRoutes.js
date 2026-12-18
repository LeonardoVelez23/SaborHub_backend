import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { postMembresias, postPedidosDemorados } from '../controllers/tareasController.js';
import { exigirCronSecret } from '../middlewares/cronSecret.js';
import { config } from '../config/env.js';

/** Disparos externos de tareas programadas, sin JWT (RN-87). */
const router = Router();

const limite = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => !config.rateLimitEnabled,
  handler: (req, res) => res.status(429).json({ success: false, message: 'Demasiadas peticiones.' })
});

router.post('/pedidos-demorados', limite, exigirCronSecret(), postPedidosDemorados);
router.post('/membresias', limite, exigirCronSecret(), postMembresias);

export default router;
