import { estaDemorado, minutosEnEspera, MINUTOS_ANTES_DE_RETIRO } from './reglasPedido.js';

/**
 * Aviso de pedidos demorados (RF-102, RN-86): un pedido que sigue
 * `solicitado` pasados N minutos genera UNA push al personal de la sucursal y
 * UNA al cliente. El pedido se marca de forma atómica antes de enviar, así
 * dos ejecuciones simultáneas no avisan dos veces. Nunca lanza (RN-29); los
 * mensajes no llevan datos personales ni montos (RN-30).
 */

export const CANAL_PERSONAL = 'pedidos_nuevos';
export const CANAL_CLIENTE = 'pedidos';

export const crearPedidoDemoradoService = ({
  pedidos,
  dispositivosPersonal,
  dispositivosCliente,
  enviador,
  minutos,
  rolDeCargo,
  nivelDeCargo,
  rolesDeGestion,
  ahora = () => new Date(),
  registro = console
}) => {
  /** Quita los tokens que FCM declaró inválidos de la tabla que los guarda. */
  const limpiar = async (repositorio, invalidos) => {
    if (invalidos?.length > 0) await repositorio.eliminarTokens(invalidos);
  };

  const esDeGestionDeSucursal = (cargo) =>
    rolesDeGestion.includes(rolDeCargo(cargo)) && nivelDeCargo(cargo) === 'sucursal';

  const avisarPersonal = async (pedido, esperaMin) => {
    const destinos = await dispositivosPersonal.tokensDeSucursal(pedido.sucursal_id);
    const tokens = destinos.filter((d) => esDeGestionDeSucursal(d.cargo)).map((d) => d.token);
    if (tokens.length === 0) return;
    const { invalidos } = await enviador.enviar({
      tokens,
      titulo: 'SaborHub',
      cuerpo: `Pedido #${pedido.id} lleva ${esperaMin} min sin confirmar`,
      datos: {
        tipo: 'pedido_demorado',
        pedido_id: String(pedido.id),
        sucursal_id: String(pedido.sucursal_id),
        ruta: '/personal/pedidos'
      },
      canal: CANAL_PERSONAL
    });
    await limpiar(dispositivosPersonal, invalidos);
  };

  const avisarCliente = async (pedido) => {
    if (!pedido.cliente_id) return;
    const tokens = await dispositivosCliente.tokensDeCliente(pedido.cliente_id);
    if (tokens.length === 0) return;
    const { invalidos } = await enviador.enviar({
      tokens,
      titulo: 'SaborHub',
      cuerpo: `Tu pedido #${pedido.id} sigue en espera. Ya avisamos al local.`,
      datos: { tipo: 'pedido', pedido_id: String(pedido.id), estado: 'solicitado', ruta: `/pedidos/${pedido.id}` },
      canal: CANAL_CLIENTE
    });
    await limpiar(dispositivosCliente, invalidos);
  };

  const avisar = async (pedido, instante) => {
    const esperaMin = minutosEnEspera(pedido, instante);
    for (const [destino, enviar] of [
      ['personal', () => avisarPersonal(pedido, esperaMin)],
      ['cliente', () => avisarCliente(pedido)]
    ]) {
      try {
        await enviar();
      } catch (error) {
        registro.error(`[FCM] No se pudo avisar al ${destino} la demora del pedido ${pedido.id}:`, error.message);
      }
    }
  };

  return {
    /** Busca los pedidos demorados, los marca y avisa. Devuelve `{ avisados }`. */
    revisar: async () => {
      try {
        // Sin Firebase no se marca nada: al configurarlo se avisa lo pendiente.
        if (!enviador.configurado()) return { avisados: 0 };
        const instante = ahora();
        const limite = new Date(instante.getTime() - minutos * 60000);
        // Programados: su referencia (hora_retiro − 30 min) debe haber llegado al límite.
        const retiroAntes = new Date(limite.getTime() + MINUTOS_ANTES_DE_RETIRO * 60000);
        const candidatos = await pedidos.candidatosADemora(limite, retiroAntes);
        const demorados = candidatos.filter((p) => estaDemorado(p, instante, minutos));
        const marcados = await pedidos.marcarAvisoDemora(
          demorados.map((p) => p.id),
          instante
        );
        if (marcados.length > 0) {
          for (const pedido of marcados) await avisar(pedido, instante);
        }
        return { avisados: marcados.length };
      } catch (error) {
        registro.error('[Demoras] No se pudo revisar los pedidos demorados:', error.message);
        return { avisados: 0 };
      }
    }
  };
};
