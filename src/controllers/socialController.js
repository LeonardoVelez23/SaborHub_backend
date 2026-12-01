import { socialService } from '../dependencias.js';

/** Ingreso con Google o Apple: solo HTTP (reglas en services/socialService.js). */

/** Entra con una identidad vinculada; si no, 409 `vincular_cuenta` o `completar_registro`. */
export const entrarSocial = async (req, res, next) => {
  try {
    const { token, user } = await socialService.entrar(req.body ?? {});
    res.status(200).json({ success: true, message: 'Inicio de sesión exitoso', token, user });
  } catch (error) {
    next(error);
  }
};

/** Crea la cuenta con los datos que faltan (RF-50). */
export const registrarSocial = async (req, res, next) => {
  try {
    const { token, user } = await socialService.registrar(req.body ?? {});
    res.status(201).json({ success: true, message: 'Cuenta creada', token, user });
  } catch (error) {
    next(error);
  }
};

/** Vincula la identidad a la cuenta del mismo correo con su contraseña (RF-51). */
export const vincularSocial = async (req, res, next) => {
  try {
    const { token, user } = await socialService.vincular(req.body ?? {});
    res.status(200).json({ success: true, message: 'Cuenta vinculada', token, user });
  } catch (error) {
    next(error);
  }
};

/** Quita un proveedor del cliente de la sesión (RN-33). */
export const desvincularSocial = async (req, res, next) => {
  try {
    const proveedores = await socialService.desvincular(req.user.id, req.params.proveedor, req.body ?? {});
    res.status(200).json({ success: true, message: 'Cuenta desvinculada', data: { proveedores } });
  } catch (error) {
    next(error);
  }
};
