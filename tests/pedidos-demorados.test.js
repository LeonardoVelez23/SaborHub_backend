import { beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config/env.js';
import { Dispositivo, DispositivoPersonal, Pedido } from '../src/models/index.js';
import { api, auth, crearCliente, crearEmpleado, crearPedido, limpiarBase, login } from './helpers.js';

const fcm = vi.hoisted(() => ({ enviados: [] }));

vi.mock('../src/services/push/enviadorFcm.js', () => ({
  crearEnviadorFcm: () => ({
    configurado: () => true,
    enviar: async (mensaje) => {
      fcm.enviados.push(mensaje);
      return { enviados: mensaje.tokens.length, invalidos: [] };
    }
  })
}));

const registrar = (token, cuerpo) => api().put('/api/v1/dispositivos').set(auth(token)).send(cuerpo);

describe('Dispositivos del personal (RF-102, RN-87)', () => {
  let cajero, cliente, tokenCajero, tokenCliente;

  beforeEach(async () => {
    await limpiarBase();
    cajero = await crearEmpleado('cajero');
    cliente = await crearCliente();
    tokenCajero = await login(cajero);
    tokenCliente = await login(cliente);
  });

  it('el personal registra su token en DispositivosPersonal', async () => {
    const res = await registrar(tokenCajero, { token: 'p-1', plataforma: 'android' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ plataforma: 'android' });
    expect((await DispositivoPersonal.findAll()).map((d) => [d.empleado_id, d.token])).toEqual([[cajero.id, 'p-1']]);
    expect(await Dispositivo.count()).toBe(0);
  });

  it('el token pasa de una tabla a la otra al cambiar de cuenta', async () => {
    await registrar(tokenCliente, { token: 'tel', plataforma: 'ios' });
    await registrar(tokenCajero, { token: 'tel', plataforma: 'ios' });
    expect(await Dispositivo.count()).toBe(0);
    expect(await DispositivoPersonal.count()).toBe(1);
    await registrar(tokenCliente, { token: 'tel', plataforma: 'ios' });
    expect(await Dispositivo.count()).toBe(1);
    expect(await DispositivoPersonal.count()).toBe(0);
  });

  it('máximo 10 por empleado y DELETE borra el suyo', async () => {
    for (let i = 0; i < 12; i++) await registrar(tokenCajero, { token: `t${i}`, plataforma: 'android' });
    expect(await DispositivoPersonal.count({ where: { empleado_id: cajero.id } })).toBe(10);
    const res = await api().delete('/api/v1/dispositivos').set(auth(tokenCajero)).send({ token: 't11' });
    expect(res.status).toBe(200);
    expect(await DispositivoPersonal.count({ where: { token: 't11' } })).toBe(0);
  });
});

describe('POST /tareas/pedidos-demorados (RN-87)', () => {
  const llamar = (secreto) => {
    const r = api().post('/api/v1/tareas/pedidos-demorados');
    return secreto ? r.set('x-cron-secret', secreto) : r;
  };

  beforeEach(async () => {
    await limpiarBase();
    fcm.enviados.length = 0;
    config.cronSecret = 'secreto-de-prueba';
  });

  it('503 sin CRON_SECRET, 401 sin o con secreto incorrecto', async () => {
    config.cronSecret = '';
    const sin = await llamar('x');
    expect(sin.status).toBe(503);
    expect(sin.body).toMatchObject({ success: false, codigo: 'cron_no_configurado' });
    config.cronSecret = 'secreto-de-prueba';
    expect((await llamar()).status).toBe(401);
    expect((await llamar('otro')).status).toBe(401);
  });

  it('avisa una sola vez al personal y al cliente de un pedido demorado', async () => {
    const cajero = await crearEmpleado('cajero');
    const cocinero = await crearEmpleado('cocinero');
    const cliente = await crearCliente();
    const pedido = await crearPedido(cliente);
    await DispositivoPersonal.create({ empleado_id: cajero.id, token: 'caja', plataforma: 'android' });
    await DispositivoPersonal.create({ empleado_id: cocinero.id, token: 'coc', plataforma: 'android' });
    await Dispositivo.create({ cliente_id: cliente.id, token: 'tel', plataforma: 'android' });
    await Pedido.update({ sucursal_id: cajero.sucursal_id }, { where: { id: pedido.id } });
    await Pedido.sequelize.query(`UPDATE "Pedidos" SET "createdAt" = NOW() - interval '10 minutes' WHERE id = ${pedido.id}`);

    const res = await llamar('secreto-de-prueba');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { avisados: 1 } });
    expect(fcm.enviados.map((m) => m.tokens)).toEqual([['caja'], ['tel']]);
    expect((await Pedido.findByPk(pedido.id)).aviso_demora_en).not.toBeNull();

    const otra = await llamar('secreto-de-prueba');
    expect(otra.body.data).toEqual({ avisados: 0 });
    expect(fcm.enviados).toHaveLength(2);
  });

  it('un pedido reciente no se avisa', async () => {
    await crearPedido(await crearCliente());
    expect((await llamar('secreto-de-prueba')).body.data).toEqual({ avisados: 0 });
  });
});
