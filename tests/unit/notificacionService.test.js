import { describe, expect, it, vi } from 'vitest';
import { crearNotificacionService } from '../../src/services/notificacionService.js';
import { crearEnviadorFcm, leerCuentaServicio } from '../../src/services/push/enviadorFcm.js';
import { crearPagoTarjetaService } from '../../src/services/pagoTarjetaService.js';

const CUENTA = { project_id: 'saborhub-test', client_email: 'fcm@saborhub-test.iam', private_key: 'linea1\\nlinea2' };
const silencioso = { warn: vi.fn(), error: vi.fn() };

describe('Cuenta de servicio de Firebase (FIREBASE_SERVICE_ACCOUNT)', () => {
  it('acepta el JSON tal cual o en base64 y arregla los saltos de línea de la clave', () => {
    const json = JSON.stringify(CUENTA);
    expect(leerCuentaServicio(json, silencioso)).toMatchObject({ project_id: 'saborhub-test', private_key: 'linea1\nlinea2' });
    expect(leerCuentaServicio(Buffer.from(json).toString('base64'), silencioso)).toMatchObject({
      client_email: 'fcm@saborhub-test.iam'
    });
  });

  it('sin variable o con una inválida, las notificaciones quedan desactivadas', async () => {
    expect(leerCuentaServicio('', silencioso)).toBeNull();
    expect(leerCuentaServicio(undefined, silencioso)).toBeNull();
    expect(leerCuentaServicio('no-es-json', silencioso)).toBeNull();
    expect(leerCuentaServicio('{"project_id":"x"}', silencioso)).toBeNull();
    expect(silencioso.warn).toHaveBeenCalled();

    const enviador = crearEnviadorFcm({ cuentaServicio: '', registro: silencioso });
    expect(enviador.configurado()).toBe(false);
    expect(await enviador.enviar({ tokens: ['a'], titulo: 't', cuerpo: 'c', datos: {} })).toEqual({ enviados: 0, invalidos: [] });
  });
});

describe('Servicio de notificaciones (RN-29, RN-30)', () => {
  const armar = ({ tokens = ['a', 'b'], enviar } = {}) => {
    const dispositivos = { tokensDeCliente: vi.fn(async () => tokens), eliminarTokens: vi.fn() };
    const enviador = { configurado: () => true, enviar: vi.fn(enviar ?? (async () => ({ invalidos: [] }))) };
    const registro = { error: vi.fn() };
    return { servicio: crearNotificacionService({ dispositivos, enviador, registro }), dispositivos, enviador, registro };
  };

  it('no envía estados que no se notifican ni a clientes sin teléfonos', async () => {
    const { servicio, enviador } = armar();
    await servicio.pedidoActualizado({ clienteId: 1, pedidoId: 9, estado: 'solicitado' });
    await servicio.pagoActualizado({ clienteId: 1, pedidoId: 9, estado: 'pendiente' });
    expect(enviador.enviar).not.toHaveBeenCalled();

    const sinTelefonos = armar({ tokens: [] });
    await sinTelefonos.servicio.pedidoActualizado({ clienteId: 1, pedidoId: 9, estado: 'listo' });
    expect(sinTelefonos.enviador.enviar).not.toHaveBeenCalled();
  });

  it('borra los tokens inválidos y nunca lanza', async () => {
    const { servicio, dispositivos } = armar({ enviar: async () => ({ invalidos: ['b'] }) });
    await servicio.pedidoActualizado({ clienteId: 1, pedidoId: 9, estado: 'listo' });
    expect(dispositivos.eliminarTokens).toHaveBeenCalledWith(['b']);

    const caido = armar({
      enviar: async () => {
        throw new Error('sin red');
      }
    });
    await expect(caido.servicio.pagoActualizado({ clienteId: 1, pedidoId: 9, estado: 'rechazado' })).resolves.toBeUndefined();
    expect(caido.registro.error).toHaveBeenCalledWith(expect.stringContaining('pedido 9'), 'sin red');
  });
});

describe('Pago con tarjeta aprobado (retorno de la pasarela)', () => {
  it('avisa al cliente después de guardar el pago', async () => {
    const pedido = { id: 7, cliente_id: 3, estado: 'solicitado', valor_total: 6, pago: null };
    const intentos = [];
    const actualizar = async (fila, datos) => Object.assign(fila, datos);
    const notificaciones = { pagoActualizado: vi.fn(async () => {}) };
    const servicio = crearPagoTarjetaService({
      pasarela: {
        nombre: 'Falsa',
        configurada: () => true,
        esUrlPermitida: () => true,
        preparar: async ({ referencia }) => ({ urlPago: `https://p.test/${referencia}` }),
        confirmar: async ({ referencia }) => ({ aprobada: true, referencia, centavos: 600, transaccionId: 5 })
      },
      pedidos: { buscarConPago: async () => pedido, bloquear: async () => pedido },
      pagos: { bloquearDelPedido: async () => null, crear: async (d) => d, actualizar },
      intentos: {
        crear: async (d) => {
          const i = { id: intentos.length + 1, estado: 'iniciada', ...d };
          intentos.push(i);
          return i;
        },
        porReferencia: async (ref) => intentos.find((i) => i.client_tx_id === ref) ?? null,
        bloquear: async (id) => intentos.find((i) => i.id === id),
        actualizar,
        eliminar: async () => {}
      },
      transacciones: { ejecutar: (trabajo) => trabajo('t') },
      urlIntermedia: (u) => u,
      generarReferencia: (id) => `SP${id}-x`,
      notificaciones,
      registro: { error: () => {} }
    });

    const { client_transaction_id: referencia } = await servicio.preparar(7, 3);
    await servicio.procesarRetorno({ id: '5', referencia });
    expect(notificaciones.pagoActualizado).toHaveBeenCalledWith({ clienteId: 3, pedidoId: 7, estado: 'aprobado' });

    // Un segundo retorno del mismo pago no vuelve a avisar.
    await servicio.procesarRetorno({ id: '5', referencia });
    expect(notificaciones.pagoActualizado).toHaveBeenCalledTimes(1);
  });
});
