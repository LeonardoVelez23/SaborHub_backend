import { pedidoDemoradoService } from './dependencias.js';

const CADA_MINUTO = 60 * 1000;

/**
 * Disparo interno de la revisión de pedidos demorados (RN-87): cada minuto
 * mientras el proceso esté encendido. `unref` para no impedir que se cierre.
 * El disparo externo cubre cuando Railway está apagado.
 */
export const iniciarTareasProgramadas = ({ servicio = pedidoDemoradoService, cada = CADA_MINUTO } = {}) => {
  const temporizador = setInterval(() => {
    servicio.revisar();
  }, cada);
  temporizador.unref();
  return temporizador;
};
