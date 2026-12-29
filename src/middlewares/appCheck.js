import { config } from '../config/env.js';
import { verificadorAppCheck } from '../dependencias.js';
import { esCliente } from '../utils/roles.js';

export const CABECERA_APP_CHECK = 'X-Firebase-AppCheck';

/**
 * Exige que la petición venga de la app original (RNF-24, RN-36), según
 * `APP_CHECK_MODO`:
 * - `off`: no hace nada.
 * - `monitor`: registra las peticiones sin token válido y las deja pasar.
 * - `exigir`: las rechaza con 401 y `codigo: app_check`.
 * Sin credenciales de Firebase no se puede verificar: se comporta como `off`
 * (index.js lo avisa al arrancar).
 *
 * `omitir(req)` deja fuera peticiones que no son de la app (el personal que
 * registra clientes). El registro no incluye el token ni datos personales.
 * `modo` se lee en cada petición para poder probarlo.
 */
export const crearExigirAppCheck = ({
  verificador,
  modo = () => config.appCheckModo,
  omitir = () => false,
  registro = console
}) => async (req, res, next) => {
  const actual = modo();
  if (actual === 'off' || !verificador.configurado() || omitir(req)) return next();

  const token = req.get(CABECERA_APP_CHECK);
  let motivo = 'sin token';
  if (token) {
    try {
      await verificador.verificar(token);
      return next();
    } catch (error) {
      motivo = `token no válido (${error?.code ?? 'error'})`;
    }
  }

  registro.warn(`[AppCheck] ${actual}: ${motivo} en ${req.method} ${req.baseUrl}${req.route?.path ?? ''}`);
  if (actual !== 'exigir') return next();
  return res.status(401).json({
    success: false,
    codigo: 'app_check',
    message: 'No pudimos comprobar que usas la app oficial de SaborHub. Actualízala desde Google Play e inténtalo de nuevo.'
  });
};

/** Rutas que solo usa la app. */
export const exigirAppCheck = crearExigirAppCheck({ verificador: verificadorAppCheck });

/** `POST /clientes`: el registro público lo exige; el del personal, no. */
export const exigirAppCheckSinPersonal = crearExigirAppCheck({
  verificador: verificadorAppCheck,
  omitir: (req) => Boolean(req.user) && !esCliente(req.user)
});
