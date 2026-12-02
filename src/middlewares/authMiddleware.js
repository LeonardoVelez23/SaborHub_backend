import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { sesionService } from '../dependencias.js';

const noAutorizado = (res, message) => res.status(401).json({ success: false, message });

/**
 * Verifica el JWT y carga el rol vigente desde la base: un cambio de cargo
 * aplica en la siguiente petición y un usuario eliminado pierde el acceso,
 * sin esperar a que venza el token.
 */
export const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return noAutorizado(res, 'Acceso no autorizado. Token no proporcionado.');
  }

  let decoded;
  try {
    decoded = jwt.verify(authHeader.split(' ')[1], config.jwtSecret);
  } catch {
    return noAutorizado(res, 'Token inválido o expirado');
  }

  try {
    const vigente = await sesionService.vigente(decoded);
    if (!vigente) {
      return noAutorizado(res, 'La sesión ya no es válida. Inicia sesión de nuevo.');
    }

    // id, identificacion, nombres, apellidos y correo_electronico del token;
    // rol, restaurante_id y sucursal_id vigentes (de la base).
    req.user = { ...decoded, ...vigente };
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Como verifyToken, pero sin token sigue como visitante (req.user vacío).
 * Para rutas públicas que se comportan distinto con el personal.
 */
export const tokenOpcional = (req, res, next) =>
  req.headers.authorization ? verifyToken(req, res, next) : next();

export const restrictTo = (...roles) => {
  const permitidos = roles.flat();
  const middleware = (req, res, next) => {
    if (!req.user || !permitidos.includes(req.user.rol)) {
      return res.status(403).json({
        success: false,
        message: 'No tiene permisos para realizar esta acción'
      });
    }
    next();
  };
  // Para revisar (en pruebas) qué roles entran en cada ruta.
  middleware.roles = Object.freeze([...permitidos]);
  return middleware;
};
