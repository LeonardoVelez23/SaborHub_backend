import { membresiaAutomaticaService, pedidoDemoradoService } from './dependencias.js';

const CADA_MINUTO = 60 * 1000;
const CADA_HORA = 60 * 60 * 1000;

/**
 * Disparos internos: revisión de pedidos demorados (RN-87) cada minuto y de
 * membresías vencidas al arrancar y cada hora, mientras el proceso esté
 * encendido. `unref` para no impedir que se cierre. El disparo externo cubre
 * cuando Railway está apagado.
 */
export const iniciarTareasProgramadas = ({
  servicio = pedidoDemoradoService,
  cada = CADA_MINUTO,
  membresias = membresiaAutomaticaService,
  cadaMembresias = CADA_HORA
} = {}) => {
  const temporizador = setInterval(() => {
    servicio.revisar();
  }, cada);
  temporizador.unref();
  membresias.revisar();
  const porHora = setInterval(() => {
    membresias.revisar();
  }, cadaMembresias);
  porHora.unref();
  return temporizador;
};
