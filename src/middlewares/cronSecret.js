import { timingSafeEqual, createHash } from 'node:crypto';
import { config } from '../config/env.js';

const huella = (texto) => createHash('sha256').update(String(texto)).digest();

/**
 * Protege los endpoints de tareas programadas con la cabecera `x-cron-secret`
 * (comparación en tiempo constante). Sin CRON_SECRET configurado: 503.
 * `secreto` se lee al llamar para que los tests puedan cambiarlo.
 */
export const exigirCronSecret = (secreto = () => config.cronSecret) => (req, res, next) => {
  const esperado = secreto();
  if (!esperado) {
    return res.status(503).json({ success: false, codigo: 'cron_no_configurado', message: 'Tareas programadas no configuradas' });
  }
  const recibido = req.get('x-cron-secret');
  if (!recibido || !timingSafeEqual(huella(recibido), huella(esperado))) {
    return res.status(401).json({ success: false, message: 'Secreto inválido' });
  }
  next();
};
