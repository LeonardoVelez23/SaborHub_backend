import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dispositivo, Pedido } from '../src/models/index.js';
import { api, auth, crearCliente, crearEmpleado, crearPedido, limpiarBase, login, PASSWORD } from './helpers.js';

/**
 * Notificaciones push (RF-46, RF-47, RN-29 a RN-31, CA-43, CA-44, CA-46).
 * Firebase se reemplaza por un enviador falso: los tests nunca lo llaman.
 */
const fcm = vi.hoisted(() => ({
  configurado: true,
  enviados: [],
  invalidos: [],
  falla: null
}));

vi.mock('../src/services/push/enviadorFcm.js', () => ({
  crearEnviadorFcm: () => ({
    configurado: () => fcm.configurado,
    enviar: async (mensaje) => {
      if (fcm.falla) throw fcm.falla;
      fcm.enviados.push(mensaje);
      return { enviados: mensaje.tokens.length, invalidos: fcm.invalidos.filter((t) => mensaje.tokens.includes(t)) };
    }
  })
}));

const registrar = (token, cuerpo) => api().put('/api/v1/dispositivos').set(auth(token)).send(cuerpo);
const tokensDe = async (cliente) =>
  (await Dispositivo.findAll({ where: { cliente_id: cliente.id }, order: [['id', 'ASC']] })).map((d) => d.token);

describe('Dispositivos (RF-47, RN-31)', () => {
  let ana, beto, tokenAna, tokenBeto;

  beforeEach(async () => {
    await limpiarBase();
    ana = await crearCliente();
    beto = await crearCliente();
    tokenAna = await login(ana);
    tokenBeto = await login(beto);
  });

  it('registra el token y lo renueva sin duplicarlo', async () => {
    const res = await registrar(tokenAna, { token: 'fcm-1', plataforma: 'android' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ plataforma: 'android' });
    const antes = (await Dispositivo.findOne({ where: { token: 'fcm-1' } })).ultimo_registro;

    await new Promise((r) => setTimeout(r, 5));
    expect((await registrar(tokenAna, { token: 'fcm-1', plataforma: 'android' })).status).toBe(200);
    expect(await tokensDe(ana)).toEqual(['fcm-1']);
    const despues = (await Dispositivo.findOne({ where: { token: 'fcm-1' } })).ultimo_registro;
    expect(despues.getTime()).toBeGreaterThan(antes.getTime());
  });

  it('si otro cliente inicia sesión en el mismo teléfono, el token pasa a él (CA-44)', async () => {
    await registrar(tokenAna, { token: 'compartido', plataforma: 'android' });
    await registrar(tokenBeto, { token: 'compartido', plataforma: 'android' });
    expect(await tokensDe(ana)).toEqual([]);
    expect(await tokensDe(beto)).toEqual(['compartido']);
  });

  it('valida el token y la plataforma, y solo lo usa el cliente', async () => {
    expect((await registrar(tokenAna, { plataforma: 'android' })).status).toBe(400);
    expect((await registrar(tokenAna, { token: '  ', plataforma: 'android' })).status).toBe(400);
    expect((await registrar(tokenAna, { token: 'x'.repeat(256), plataforma: 'android' })).status).toBe(400);
    expect((await registrar(tokenAna, { token: 'fcm', plataforma: 'windows' })).status).toBe(400);
    expect((await api().put('/api/v1/dispositivos').send({ token: 'fcm', plataforma: 'ios' })).status).toBe(401);

    const cajero = await crearEmpleado('cajero');
    const res = await registrar(await login(cajero), { token: 'fcm', plataforma: 'android' });
    expect(res.status).toBe(403);
  });

  it('conserva como máximo 10 por cliente y borra el menos renovado', async () => {
    for (let i = 1; i <= 11; i++) {
      await Dispositivo.create({
        cliente_id: ana.id,
        token: `t${i}`,
        plataforma: 'android',
        ultimo_registro: new Date(Date.UTC(2026, 10, i))
      });
    }
    await registrar(tokenAna, { token: 't12', plataforma: 'ios' });
    const tokens = await tokensDe(ana);
    expect(tokens).toHaveLength(10);
    expect(tokens).not.toContain('t1');
    expect(tokens).not.toContain('t2');
    expect(tokens).toContain('t12');
  });

  it('al cerrar sesión borra su token, pero no el de otro cliente (CA-44)', async () => {
    await registrar(tokenAna, { token: 'de-ana', plataforma: 'android' });
    await registrar(tokenBeto, { token: 'de-beto', plataforma: 'android' });

    const otro = await api().delete('/api/v1/dispositivos').set(auth(tokenAna)).send({ token: 'de-beto' });
    expect(otro.status).toBe(200);
    expect(await tokensDe(beto)).toEqual(['de-beto']);

    const propio = await api().delete('/api/v1/dispositivos').set(auth(tokenAna)).send({ token: 'de-ana' });
    expect(propio.status).toBe(200);
    expect(await tokensDe(ana)).toEqual([]);
    expect((await api().delete('/api/v1/dispositivos').set(auth(tokenAna)).send({})).status).toBe(400);
  });

  it('se incluyen en "Descargar mis datos" y se borran con la cuenta', async () => {
    await registrar(tokenAna, { token: 'fcm-ana', plataforma: 'android' });
    const datos = await api().get('/api/v1/privacidad/mis-datos').set(auth(tokenAna));
    expect(datos.body.data.notificaciones).toEqual([
      expect.objectContaining({ plataforma: 'android', token: 'fcm-ana' })
    ]);

    const res = await api().delete('/api/v1/privacidad/mi-cuenta').set(auth(tokenAna)).send({ contrasenia: PASSWORD });
    expect(res.status).toBe(200);
    expect(await tokensDe(ana)).toEqual([]);
  });
});

describe('Envío de notificaciones (RF-46, RN-29, RN-30)', () => {
  let ana, cajero, tokenCajero;

  const esperarEnvio = () => vi.waitFor(() => expect(fcm.enviados.length).toBeGreaterThan(0));

  beforeEach(async () => {
    await limpiarBase();
    Object.assign(fcm, { configurado: true, enviados: [], invalidos: [], falla: null });
    ana = await crearCliente();
    cajero = await crearEmpleado('cajero');
    tokenCajero = await login(cajero);
    await Dispositivo.create({ cliente_id: ana.id, token: 'fcm-ana', plataforma: 'android' });
  });

  afterEach(() => vi.restoreAllMocks());

  const confirmar = (pedido) =>
    api()
      .put(`/api/v1/pedidos/${pedido.id}`)
      .set(auth(tokenCajero))
      .send({ estado: 'confirmado', empleado_id: cajero.id });

  it('avisa al cliente cuando el personal cambia el estado, sin datos personales (CA-43)', async () => {
    const pedido = await crearPedido(ana);
    expect((await confirmar(pedido)).status).toBe(200);
    await esperarEnvio();

    expect(fcm.enviados).toEqual([
      {
        tokens: ['fcm-ana'],
        titulo: 'SaborHub',
        cuerpo: `Tu pedido #${pedido.id} fue confirmado`,
        datos: { tipo: 'pedido', pedido_id: String(pedido.id), estado: 'confirmado', ruta: `/pedidos/${pedido.id}` }
      }
    ]);
    expect(JSON.stringify(fcm.enviados)).not.toContain(ana.nombres);
  });

  it('no avisa si el estado no cambia', async () => {
    const pedido = await crearPedido(ana, { estado: 'confirmado', empleado: cajero });
    const res = await api()
      .put(`/api/v1/pedidos/${pedido.id}`)
      .set(auth(tokenCajero))
      .send({ empleado_preparacion_id: cajero.id });
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(fcm.enviados).toEqual([]);
  });

  it('avisa cuando el personal aprueba el pago', async () => {
    const pedido = await crearPedido(ana, { estado: 'confirmado', empleado: cajero });
    const res = await api()
      .post('/api/v1/pagos')
      .set(auth(tokenCajero))
      .send({ pedido_id: pedido.id, fecha: '2026-12-01', valor: 5, metodo_pago: 'efectivo', estado: 'aprobado' });
    expect(res.status).toBe(201);
    await esperarEnvio();
    expect(fcm.enviados[0]).toMatchObject({
      cuerpo: `El pago de tu pedido #${pedido.id} fue aprobado`,
      datos: { tipo: 'pago', estado: 'aprobado' }
    });
  });

  it('con Firebase caído el cambio se guarda, responde 200 y queda en el log (CA-46)', async () => {
    fcm.falla = new Error('FCM no disponible');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pedido = await crearPedido(ana);

    const res = await confirmar(pedido);
    expect(res.status).toBe(200);
    expect((await Pedido.findByPk(pedido.id)).estado).toBe('confirmado');
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith(expect.stringContaining('[FCM]'), 'FCM no disponible'));
  });

  it('sin Firebase configurado no intenta enviar', async () => {
    fcm.configurado = false;
    const pedido = await crearPedido(ana);
    expect((await confirmar(pedido)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(fcm.enviados).toEqual([]);
  });

  it('borra los tokens que FCM declara inválidos (RN-29)', async () => {
    await Dispositivo.create({ cliente_id: ana.id, token: 'viejo', plataforma: 'android' });
    fcm.invalidos = ['viejo'];
    const pedido = await crearPedido(ana);

    expect((await confirmar(pedido)).status).toBe(200);
    await vi.waitFor(async () => expect(await tokensDe(ana)).toEqual(['fcm-ana']));
    expect(fcm.enviados[0].tokens.sort()).toEqual(['fcm-ana', 'viejo']);
  });
});
