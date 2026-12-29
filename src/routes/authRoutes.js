import { Router } from 'express';
import { login, forgotPassword, resetPassword } from '../controllers/authController.js';
import {
  activarBiometrico,
  desactivarBiometrico,
  loginBiometrico
} from '../controllers/biometricoController.js';
import {
  desvincularSocial,
  entrarSocial,
  registrarSocial,
  vincularSocial
} from '../controllers/socialController.js';
import { verifyToken, restrictTo } from '../middlewares/authMiddleware.js';
import { exigirAppCheck } from '../middlewares/appCheck.js';
import { GRUPO } from '../utils/roles.js';
import {
  loginLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
  biometricoLimiter,
  socialLimiter
} from '../middlewares/rateLimiter.js';

const router = Router();

router.post('/login', loginLimiter, login);
router.post('/forgot-password', forgotPasswordLimiter, forgotPassword);
router.post('/reset-password', resetPasswordLimiter, resetPassword);

// Ingreso con huella o rostro (app móvil, solo clientes).
router.post('/biometrico', biometricoLimiter, exigirAppCheck, loginBiometrico);
router.post('/biometrico/activar', verifyToken, restrictTo(GRUPO.CLIENTE), exigirAppCheck, activarBiometrico);
router.delete('/biometrico', verifyToken, restrictTo(GRUPO.CLIENTE), exigirAppCheck, desactivarBiometrico);

// Ingreso con Google o Apple (app móvil, solo clientes; RF-49 a RF-51).
router.post('/social', socialLimiter, exigirAppCheck, entrarSocial);
router.post('/social/registro', socialLimiter, exigirAppCheck, registrarSocial);
router.post('/social/vincular', socialLimiter, exigirAppCheck, vincularSocial);
router.delete('/social/:proveedor', verifyToken, restrictTo(GRUPO.CLIENTE), exigirAppCheck, desvincularSocial);

export default router;
