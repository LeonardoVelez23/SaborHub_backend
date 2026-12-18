import { describe, expect, it, vi } from 'vitest';
import { estaDemorado, minutosEnEspera, referenciaDeDemora } from '../../src/services/reglasPedido.js';
import { crearPedidoDemoradoService } from '../../src/services/pedidoDemoradoService.js';
import { crearDispositivoService } from '../../src/services/dispositivoService.js';
import { nivelDeCargo, rolDeCargo, GRUPO } from '../../src/utils/roles.js';
import { exigirCronSecret } from '../../src/middlewares/cronSecret.js';

const ahora = new Date('2026-12-15T15:00:00Z');
const hace = (min) => new Date(ahora.getTime() - min * 60000);
const pedido = (extra = {}) => ({ id: 7, estado: 'solicitado', aviso_demora_en: null, createdAt: hace(6), hora_retiro: null, ...extra });

describe('regla de pedido demorado (RN-86)', () => {
  it('demorado al llegar al umbral, no antes', () => {
    expect(estaDemorado(pedido({ createdAt: hace(5) }), ahora, 5)).toBe(true);
    expect(estaDemorado(pedido({ createdAt: hace(4) }), ahora, 5)).toBe(false);
  });

  it('no si ya cambió de estado o ya se avisó', () => {
    expect(estaDemorado(pedido({ estado: 'confirmado' }), ahora, 5)).toBe(false);
    expect(estaDemorado(pedido({ aviso_demora_en: hace(1) }), ahora, 5)).toBe(false);
  });

  it('programado: cuenta desde 30 min antes del retiro', () => {
    const manana = new Date(ahora.getTime() + 24 * 3600000);
    expect(estaDemorado(pedido({ createdAt: hace(600), hora_retiro: manana }), ahora, 5)).toBe(false);
    // retiro en 33 min: la referencia es dentro de 3 min, aún no
    const en33 = new Date(ahora.getTime() + 33 * 60000);
    expect(estaDemorado(pedido({ createdAt: hace(60), hora_retiro: en33 }), ahora, 5)).toBe(false);
    // retiro en 20 min: referencia hace 10 min
    const en20 = new Date(ahora.getTime() + 20 * 60000);
    expect(minutosEnEspera(pedido({ createdAt: hace(60), hora_retiro: en20 }), ahora)).toBe(10);
    expect(estaDemorado(pedido({ createdAt: hace(60), hora_retiro: en20 }), ahora, 5)).toBe(true);
  });

  it('retiro anterior a la creación: manda la creación', () => {
    const p = pedido({ createdAt: hace(3), hora_retiro: hace(10) });
    expect(referenciaDeDemora(p)).toBe(hace(3).getTime());
  });
});

describe('pedidoDemoradoService', () => {
  const armar = ({ marcados, personal, cliente, enviar, configurado = true } = {}) => {
    const candidatos = [pedido({ id: 1, sucursal_id: 3, cliente_id: 9 })];
    const pedidos = {
      candidatosADemora: vi.fn(async () => candidatos),
      marcarAvisoDemora: vi.fn(async () =>
        marcados ?? [{ id: 1, sucursal_id: 3, cliente_id: 9, createdAt: hace(6), hora_retiro: null }]
      )
    };
    const dispositivosPersonal = {
      tokensDeSucursal: vi.fn(async () =>
        personal ?? [
          { token: 'caja', cargo: 'cajero' },
          { token: 'adm', cargo: 'admin' },
          { token: 'coc', cargo: 'cocinero' },
          { token: 'mes', cargo: 'mesero' },
          { token: 'rest', cargo: 'admin_restaurante' },
          { token: 'sup', cargo: 'superadmin' }
        ]
      ),
      eliminarTokens: vi.fn()
    };
    const dispositivosCliente = { tokensDeCliente: vi.fn(async () => cliente ?? ['tel']), eliminarTokens: vi.fn() };
    const enviador = { configurado: () => configurado, enviar: vi.fn(enviar ?? (async () => ({ invalidos: [] }))) };
    const registro = { error: vi.fn() };
    const servicio = crearPedidoDemoradoService({
      pedidos, dispositivosPersonal, dispositivosCliente, enviador, minutos: 5,
      rolDeCargo, nivelDeCargo, rolesDeGestion: GRUPO.GESTION, ahora: () => ahora, registro
    });
    return { servicio, pedidos, dispositivosPersonal, dispositivosCliente, enviador, registro };
  };

  it('avisa solo al personal de gestión de sucursal y al cliente', async () => {
    const { servicio, enviador, pedidos } = armar();
    expect(await servicio.revisar()).toEqual({ avisados: 1 });
    expect(pedidos.marcarAvisoDemora).toHaveBeenCalledWith([1], ahora);
    const [personal, cliente] = enviador.enviar.mock.calls.map(([m]) => m);
    expect(personal.tokens.sort()).toEqual(['adm', 'caja']);
    expect(personal).toMatchObject({
      cuerpo: 'Pedido #1 lleva 6 min sin confirmar',
      canal: 'pedidos_nuevos',
      datos: { tipo: 'pedido_demorado', pedido_id: '1', sucursal_id: '3', ruta: '/personal/pedidos' }
    });
    expect(cliente).toMatchObject({
      tokens: ['tel'],
      cuerpo: 'Tu pedido #1 sigue en espera. Ya avisamos al local.',
      canal: 'pedidos',
      datos: { tipo: 'pedido', pedido_id: '1', estado: 'solicitado', ruta: '/pedidos/1' }
    });
  });

  it('no repite: si otra ejecución ya marcó, no envía nada', async () => {
    const { servicio, enviador } = armar({ marcados: [] });
    expect(await servicio.revisar()).toEqual({ avisados: 0 });
    expect(enviador.enviar).not.toHaveBeenCalled();
  });

  it('sin cliente no avisa al cliente', async () => {
    const { servicio, enviador, dispositivosCliente } = armar({
      marcados: [{ id: 1, sucursal_id: 3, cliente_id: null, createdAt: hace(6), hora_retiro: null }]
    });
    await servicio.revisar();
    expect(dispositivosCliente.tokensDeCliente).not.toHaveBeenCalled();
    expect(enviador.enviar).toHaveBeenCalledTimes(1);
  });

  it('borra los tokens inválidos de la tabla que corresponde', async () => {
    const { servicio, dispositivosPersonal, dispositivosCliente } = armar({
      enviar: async ({ tokens }) => ({ invalidos: tokens.includes('tel') ? ['tel'] : ['caja'] })
    });
    await servicio.revisar();
    expect(dispositivosPersonal.eliminarTokens).toHaveBeenCalledWith(['caja']);
    expect(dispositivosCliente.eliminarTokens).toHaveBeenCalledWith(['tel']);
  });

  it('sin Firebase no marca; un fallo se registra y no lanza', async () => {
    const sin = armar({ configurado: false });
    expect(await sin.servicio.revisar()).toEqual({ avisados: 0 });
    expect(sin.pedidos.marcarAvisoDemora).not.toHaveBeenCalled();

    const falla = armar({ enviar: async () => { throw new Error('fcm caído'); } });
    expect(await falla.servicio.revisar()).toEqual({ avisados: 1 });
    expect(falla.registro.error).toHaveBeenCalledTimes(2);
  });
});

describe('dispositivoService con personal', () => {
  const repo = () => ({
    registrar: vi.fn(async ({ token, plataforma }) => ({ plataforma, ultimo_registro: ahora, token })),
    conservarRecientes: vi.fn(),
    eliminarDeTitularPorToken: vi.fn(),
    eliminarTokens: vi.fn()
  });

  it('el personal usa su tabla y borra el token de la de clientes (y al revés)', async () => {
    const clientes = repo();
    const personal = repo();
    const servicio = crearDispositivoService({ clientes, personal, ahora: () => ahora });
    await servicio.registrar({ id: 4, rol: 'cajero' }, { token: ' t1 ', plataforma: 'android' });
    expect(personal.registrar).toHaveBeenCalledWith({ titularId: 4, token: 't1', plataforma: 'android', ahora });
    expect(clientes.eliminarTokens).toHaveBeenCalledWith(['t1']);
    expect(personal.conservarRecientes).toHaveBeenCalledWith(4, 10);

    await servicio.registrar({ id: 2, rol: 'cliente' }, { token: 't2', plataforma: 'ios' });
    expect(clientes.registrar).toHaveBeenCalled();
    expect(personal.eliminarTokens).toHaveBeenCalledWith(['t2']);

    await servicio.eliminar({ id: 4, rol: 'mesero' }, { token: 't1' });
    expect(personal.eliminarDeTitularPorToken).toHaveBeenCalledWith(4, 't1');
  });
});

describe('exigirCronSecret', () => {
  const res = () => {
    const r = { status: vi.fn(() => r), json: vi.fn(() => r) };
    return r;
  };
  const llamar = (esperado, recibido) => {
    const r = res();
    const next = vi.fn();
    exigirCronSecret(() => esperado)({ get: () => recibido }, r, next);
    return { r, next };
  };

  it('503 sin secreto, 401 si no coincide, sigue si coincide', () => {
    expect(llamar('', 'x').r.status).toHaveBeenCalledWith(503);
    expect(llamar('abc', undefined).r.status).toHaveBeenCalledWith(401);
    expect(llamar('abc', 'abd').r.status).toHaveBeenCalledWith(401);
    expect(llamar('abc', 'abc').next).toHaveBeenCalled();
  });
});
