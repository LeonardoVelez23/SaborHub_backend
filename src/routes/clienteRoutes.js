import { Router } from 'express';
import {
  getAllClientes,
  getClienteById,
  createCliente,
  updateCliente,
  deleteCliente,
  buscarCliente,
  cambiarBloqueoCliente
} from '../controllers/clienteController.js';
import { verifyToken, restrictTo, tokenOpcional } from '../middlewares/authMiddleware.js';
import { exigirAppCheckSinPersonal } from '../middlewares/appCheck.js';
import { GRUPO } from '../utils/roles.js';

const router = Router();

// Registro público; el personal también crea clientes desde el panel.
router.post('/', tokenOpcional, exigirAppCheckSinPersonal, createCliente);
// El personal ve solo los clientes afiliados a su restaurante (RN-26).
router.get('/', verifyToken, restrictTo(GRUPO.ATENCION), getAllClientes);
router.get('/buscar', verifyToken, restrictTo(GRUPO.ATENCION), buscarCliente);
router.get('/:id', verifyToken, restrictTo(GRUPO.CLIENTE_O_ADMIN), getClienteById);
// La cuenta: el propio cliente o el superadmin (RN-28; el servicio lo comprueba).
router.put('/:id', verifyToken, restrictTo(GRUPO.CLIENTE_O_ADMIN), updateCliente);
router.put('/:id/bloqueo', verifyToken, restrictTo(GRUPO.ADMIN), cambiarBloqueoCliente);
router.delete('/:id', verifyToken, restrictTo(GRUPO.ADMIN), deleteCliente);

export default router;