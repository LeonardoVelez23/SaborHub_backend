import { beforeEach, describe, expect, it } from 'vitest';
import * as modelos from '../src/models/index.js';
import { crearPedidoRepository } from '../src/repositories/pedidoRepository.js';
import bcrypt from 'bcryptjs';
import { Cliente, Pedido, Producto, Sucursal } from '../src/models/index.js';
import {
  afiliar,
  api,
  auth,
  crearCliente,
  crearEmpleado,
  crearProducto,
  crearSucursal,
  limpiarBase,
  login
} from './helpers.js';

const enMin = (min) => new Date(Date.now() + min * 60_000).toISOString();

describe('Operación del local (RF-98, RF-99, RF-100)', () => {
  let ana, tokenAna, otraCliente, tokenOtra, admin, tokenAdmin, producto, sucursal;

  const pedirEnLinea = (extra = {}, token = tokenAna) =>
    api()
      .post('/api/v1/pedidos')
      .set(auth(token))
      .send({ modalidad: 'en línea', detalles: [{ producto_id: producto.id, cantidad: 1 }], ...extra });
  const poner = (id, cuerpo, token = tokenAdmin) => api().put(`/api/v1/pedidos/${id}`).set(auth(token)).send(cuerpo);
  const listo = (id) => Pedido.update({ estado: 'listo', empleado_id: admin.id }, { where: { id } });
  const codigoGuardado = async (id) => (await Pedido.findByPk(id)).codigo_retiro;

  beforeEach(async () => {
    await limpiarBase();
    sucursal = await crearSucursal();
    ana = await crearCliente();
    otraCliente = await crearCliente();
    await afiliar(ana);
    await afiliar(otraCliente);
    admin = await crearEmpleado('admin');
    [tokenAna, tokenOtra, tokenAdmin] = await Promise.all([login(ana), login(otraCliente), login(admin)]);
    producto = await crearProducto({ cantidad_disponible: 500 });
    await Cliente.create({
      identificacion: '9999999999999',
      nombres: 'Consumidor',
      apellidos: 'Final',
      correo_electronico: 'consumidor.final@saborhub.invalid',
      contrasenia: await bcrypt.hash('nadie-la-conoce', 4),
      es_consumidor_final: true
    });
  });

  describe('código de retiro (RF-98)', () => {
    it('un pedido en línea recibe 4 dígitos, visibles al cliente y no al personal', async () => {
      const res = await pedirEnLinea();
      expect(res.status).toBe(201);
      expect(res.body.data.codigo_retiro).toMatch(/^\d{4}$/);
      expect(res.body.data).not.toHaveProperty('intentos_codigo');
      const id = res.body.data.id;
      const codigo = await codigoGuardado(id);
      expect(res.body.data.codigo_retiro).toBe(codigo);

      const mios = (await api().get('/api/v1/pedidos/mios').set(auth(tokenAna))).body.data;
      expect(mios[0].codigo_retiro).toBe(codigo);
      expect(mios[0]).not.toHaveProperty('intentos_codigo');
      const propio = await api().get(`/api/v1/pedidos/${id}`).set(auth(tokenAna));
      expect(propio.body.data.codigo_retiro).toBe(codigo);

      const lista = await api().get('/api/v1/pedidos').set(auth(tokenAdmin));
      expect(lista.body.data[0]).not.toHaveProperty('codigo_retiro');
      expect(lista.body.data[0]).not.toHaveProperty('intentos_codigo');
      expect(lista.body.data[0]).toMatchObject({ requiere_codigo: true, codigo_bloqueado: false });
      expect((await api().get('/api/v1/pedidos/mios').set(auth(tokenAna))).body.data[0]).not.toHaveProperty('requiere_codigo');
      const uno = await api().get(`/api/v1/pedidos/${id}`).set(auth(tokenAdmin));
      expect(JSON.stringify(uno.body)).not.toContain('codigo_retiro');
      expect(JSON.stringify(uno.body)).not.toContain(`"${codigo}"`);
    });

    it('los códigos de los pedidos activos de una sucursal son distintos', async () => {
      const ids = [];
      for (let i = 0; i < 25; i += 1) ids.push((await pedirEnLinea()).body.data.id);
      const codigos = await Promise.all(ids.map(codigoGuardado));
      expect(new Set(codigos).size).toBe(codigos.length);
    });

    it('un pedido presencial del personal no lleva código y se entrega sin pedirlo', async () => {
      const res = await api()
        .post('/api/v1/pedidos')
        .set(auth(tokenAdmin))
        .send({ modalidad: 'presencial', detalles: [{ producto_id: producto.id, cantidad: 1 }] });
      expect(res.status).toBe(201);
      expect(await codigoGuardado(res.body.data.id)).toBeNull();
      await listo(res.body.data.id);
      expect((await poner(res.body.data.id, { estado: 'entregado' })).status).toBe(200);
    });

    it('un pedido en línea del personal para un cliente guarda el código pero no se lo muestra', async () => {
      const res = await api()
        .post('/api/v1/pedidos')
        .set(auth(tokenAdmin))
        .send({ modalidad: 'en línea', cliente_id: ana.id, detalles: [{ producto_id: producto.id, cantidad: 1 }] });
      expect(res.status).toBe(201);
      expect(res.body.data).not.toHaveProperty('codigo_retiro');
      expect(await codigoGuardado(res.body.data.id)).toMatch(/^\d{4}$/);
    });

    it('entregar sin código es 400; con código erróneo, 400; con el correcto, 200', async () => {
      const { id } = (await pedirEnLinea()).body.data;
      await listo(id);
      const codigo = await codigoGuardado(id);
      const malo = codigo === '0000' ? '1111' : '0000';

      const sin = await poner(id, { estado: 'entregado' });
      expect(sin.status).toBe(400);
      expect(sin.body.message).toBe('Pide al cliente su código de retiro');

      const erroneo = await poner(id, { estado: 'entregado', codigo_retiro: malo });
      expect(erroneo.status).toBe(400);
      expect(erroneo.body.message).toBe('El código de retiro no coincide');
      expect((await Pedido.findByPk(id)).estado).toBe('listo');

      const bien = await poner(id, { estado: 'entregado', codigo_retiro: codigo });
      expect(bien.status).toBe(200);
      expect(bien.body.data.estado).toBe('entregado');
      expect(bien.body.data).not.toHaveProperty('codigo_retiro');
    });

    it('el mesero entrega con el código del cliente', async () => {
      const mesero = await crearEmpleado('mesero');
      const tokenMesero = await login(mesero);
      const { id } = (await pedirEnLinea()).body.data;
      await listo(id);
      const codigo = await codigoGuardado(id);
      const res = await poner(id, { estado: 'entregado', codigo_retiro: codigo }, tokenMesero);
      expect(res.status).toBe(200);
    });

    it('cuenta los intentos fallidos aunque se rechace y bloquea al sexto (429)', async () => {
      const { id } = (await pedirEnLinea()).body.data;
      await listo(id);
      const codigo = await codigoGuardado(id);
      const malo = codigo === '0000' ? '1111' : '0000';
      for (let i = 1; i <= 5; i += 1) {
        const res = await poner(id, { estado: 'entregado', codigo_retiro: malo });
        expect(res.status, `intento ${i}`).toBe(400);
        expect((await Pedido.findByPk(id)).intentos_codigo).toBe(i);
      }
      // Ni siquiera el código correcto pasa ya.
      const bloqueado = await poner(id, { estado: 'entregado', codigo_retiro: codigo });
      expect(bloqueado.status).toBe(429);
      expect(bloqueado.body.message).toBe('Demasiados intentos; verifica el pedido con el cliente');
      expect((await Pedido.findByPk(id)).estado).toBe('listo');
    });

    it('entrega_sin_codigo: el admin entrega un pedido bloqueado; el cajero no; uno no bloqueado la rechaza', async () => {
      const tokenCajero = await login(await crearEmpleado('cajero'));
      const { id } = (await pedirEnLinea()).body.data;
      await listo(id);
      const sinCodigo = { estado: 'entregado', entrega_sin_codigo: true };

      // No bloqueado: 400, incluso para el admin.
      expect((await poner(id, sinCodigo)).status).toBe(400);
      // Con el flag fuera de entregado: 400.
      expect((await poner(id, { estado: 'cancelado', entrega_sin_codigo: true })).status).toBe(400);

      await Pedido.update({ intentos_codigo: 5 }, { where: { id } });
      expect((await poner(id, sinCodigo, tokenCajero)).status).toBe(403);
      expect((await poner(id, { estado: 'entregado' })).status).toBe(429);
      const res = await poner(id, sinCodigo);
      expect(res.status).toBe(200);
      expect(res.body.data.estado).toBe('entregado');
      expect(res.body.data.empleado_id).toBe(admin.id);
      await Pedido.update({ estado: 'listo' }, { where: { id } });
      const vista = await api().get(`/api/v1/pedidos/${id}`).set(auth(tokenAdmin));
      expect(vista.body.data).toMatchObject({ requiere_codigo: true, codigo_bloqueado: true });
    });

    it('un pedido anterior sin código se entrega como siempre', async () => {
      const { id } = (await pedirEnLinea()).body.data;
      await Pedido.update({ codigo_retiro: null, estado: 'listo', empleado_id: admin.id }, { where: { id } });
      expect((await poner(id, { estado: 'entregado' })).status).toBe(200);
    });

    it('un cliente no ve el código de pedidos ajenos', async () => {
      const { id } = (await pedirEnLinea()).body.data;
      const res = await api().get(`/api/v1/pedidos/${id}`).set(auth(tokenOtra));
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).not.toContain('codigo_retiro');
    });

    it('los códigos activos excluyen los pedidos entregados y cancelados', async () => {
      const ids = [(await pedirEnLinea()).body.data.id, (await pedirEnLinea()).body.data.id];
      await Pedido.update({ estado: 'cancelado' }, { where: { id: ids[0] } });
      const activos = await crearPedidoRepository(modelos).codigosActivos(sucursal.id);
      expect(activos.has(await codigoGuardado(ids[0]))).toBe(false);
      expect(activos.has(await codigoGuardado(ids[1]))).toBe(true);
    });
  });

  describe('agotar productos (RF-99)', () => {
    const estado = (id, cuerpo, token) =>
      api().patch(`/api/v1/productos/${id}/estado`).set(auth(token)).send(cuerpo);

    it('cajero, cocinero y admin de la sucursal cambian el estado y responde el producto', async () => {
      for (const cargo of ['cajero', 'cocinero', 'admin']) {
        const token = await login(await crearEmpleado(cargo));
        const agotado = await estado(producto.id, { estado: 'no disponible' }, token);
        expect(agotado.status, cargo).toBe(200);
        expect(agotado.body.data.estado).toBe('no disponible');
        expect(agotado.body.data.id).toBe(producto.id);
        const vuelto = await estado(producto.id, { estado: 'disponible' }, token);
        expect(vuelto.body.data.estado).toBe('disponible');
      }
    });

    it('un producto agotado no se puede pedir', async () => {
      await estado(producto.id, { estado: 'no disponible' }, tokenAdmin);
      expect((await pedirEnLinea()).status).toBe(400);
    });

    it('mesero y cliente: 403; sin sesión: 401', async () => {
      const tokenMesero = await login(await crearEmpleado('mesero'));
      expect((await estado(producto.id, { estado: 'no disponible' }, tokenMesero)).status).toBe(403);
      expect((await estado(producto.id, { estado: 'no disponible' }, tokenAna)).status).toBe(403);
      expect((await api().patch(`/api/v1/productos/${producto.id}/estado`).send({})).status).toBe(401);
      expect((await Producto.findByPk(producto.id)).estado).toBe('disponible');
    });

    it('otra sucursal o producto inexistente: 404; estado inválido: 400', async () => {
      const otra = await crearSucursal({ nueva: true });
      const ajeno = await crearProducto({ sucursal_id: otra.id });
      expect((await estado(ajeno.id, { estado: 'no disponible' }, tokenAdmin)).status).toBe(404);
      expect((await estado(99999, { estado: 'no disponible' }, tokenAdmin)).status).toBe(404);
      expect((await estado(producto.id, { estado: 'roto' }, tokenAdmin)).status).toBe(400);
      expect((await estado(producto.id, {}, tokenAdmin)).status).toBe(400);
    });

    it('el admin de restaurante alcanza las sucursales de su restaurante', async () => {
      const hermana = await Sucursal.create({ restaurante_id: sucursal.restaurante_id, nombre: 'Hermana', direccion: 'x' });
      const deHermana = await crearProducto({ sucursal_id: hermana.id });
      const adminRestaurante = await crearEmpleado('admin_restaurante');
      const res = await estado(deHermana.id, { estado: 'no disponible' }, await login(adminRestaurante));
      expect(res.status).toBe(200);
    });
  });

  describe('pausar pedidos (RF-100)', () => {
    const pausar = (id, cuerpo, token = tokenAdmin) =>
      api().put(`/api/v1/sucursales/${id}/pausa`).set(auth(token)).send(cuerpo);
    const reanudar = (id, token = tokenAdmin) => api().delete(`/api/v1/sucursales/${id}/pausa`).set(auth(token));

    it('admin, cajero y cocinero pausan; mesero y cliente reciben 403', async () => {
      for (const cargo of ['cajero', 'cocinero', 'admin']) {
        const token = await login(await crearEmpleado(cargo));
        const res = await pausar(sucursal.id, { minutos: 10, motivo: 'Sin gas' }, token);
        expect(res.status, cargo).toBe(200);
        expect(res.body.data.motivo_pausa).toBe('Sin gas');
      }
      const tokenMesero = await login(await crearEmpleado('mesero'));
      expect((await pausar(sucursal.id, { minutos: 10 }, tokenMesero)).status).toBe(403);
      expect((await pausar(sucursal.id, { minutos: 10 }, tokenAna)).status).toBe(403);
      expect((await reanudar(sucursal.id, tokenMesero)).status).toBe(403);
    });

    it('otra sucursal: 404; minutos inválidos o motivo largo: 400', async () => {
      const otra = await crearSucursal({ nueva: true });
      expect((await pausar(otra.id, { minutos: 10 })).status).toBe(404);
      expect((await reanudar(otra.id)).status).toBe(404);
      expect((await pausar(sucursal.id, { minutos: 15 })).status).toBe(400);
      expect((await pausar(sucursal.id, {})).status).toBe(400);
      expect((await pausar(sucursal.id, { minutos: 10, motivo: 'a'.repeat(81) })).status).toBe(400);
    });

    it('guarda el fin y el motivo (sin escapar) y se ve en /sucursales, /:id y /recomendadas', async () => {
      const antes = Date.now();
      const res = await pausar(sucursal.id, { minutos: 30, motivo: 'Mucho & <b>trabajo</b>' });
      expect(res.status).toBe(200);
      const fin = new Date(res.body.data.pausada_hasta).getTime();
      expect(fin).toBeGreaterThanOrEqual(antes + 30 * 60_000 - 1000);
      expect(fin).toBeLessThanOrEqual(Date.now() + 30 * 60_000 + 1000);

      const lista = await api().get('/api/v1/sucursales');
      const fila = lista.body.data.find((s) => s.id === sucursal.id);
      expect(fila.pausada_hasta).toBe(res.body.data.pausada_hasta);
      expect(fila.motivo_pausa).toBe('Mucho & <b>trabajo</b>');
      const una = await api().get(`/api/v1/sucursales/${sucursal.id}`);
      expect(una.body.data.pausada_hasta).toBe(res.body.data.pausada_hasta);
      const gestion = await api().get('/api/v1/sucursales/gestion').set(auth(tokenAdmin));
      expect(gestion.body.data.find((s) => s.id === sucursal.id).pausada_hasta).toBe(res.body.data.pausada_hasta);
      const recomendadas = await api().get('/api/v1/sucursales/recomendadas').query({ q: 'Sucursal' });
      for (const s of recomendadas.body.data) expect(s).toHaveProperty('pausada_hasta');
    });

    it('el ETag de /sucursales cambia al pausar y al reanudar', async () => {
      const a = await api().get('/api/v1/sucursales');
      await pausar(sucursal.id, { minutos: 10 });
      const b = await api().get('/api/v1/sucursales').set('If-None-Match', a.headers.etag);
      expect(b.status).toBe(200);
      expect(b.headers.etag).not.toBe(a.headers.etag);
      const igual = await api().get('/api/v1/sucursales').set('If-None-Match', b.headers.etag);
      expect(igual.status).toBe(304);
      await reanudar(sucursal.id);
      const c = await api().get('/api/v1/sucursales').set('If-None-Match', b.headers.etag);
      expect(c.status).toBe(200);
    });

    it('con la sucursal pausada el cliente recibe 409 sucursal_pausada y no se descuenta stock', async () => {
      await pausar(sucursal.id, { minutos: 20 });
      const res = await pedirEnLinea();
      expect(res.status).toBe(409);
      expect(res.body.codigo).toBe('sucursal_pausada');
      expect(res.body.message).toMatch(/^Sucursal\d+ no recibe pedidos hasta las \d{2}:\d{2}$/);
      expect((await Producto.findByPk(producto.id)).cantidad_disponible).toBe(500);
    });

    it('un pedido programado después de la pausa se acepta; uno programado dentro de la pausa, no', async () => {
      await pausar(sucursal.id, { minutos: 20 });
      expect((await pedirEnLinea({ hora_retiro: enMin(60) })).status).toBe(201);
      expect((await pedirEnLinea({ hora_retiro: enMin(18) })).status).toBe(409);
    });

    it('el personal sigue registrando pedidos presenciales con la pausa', async () => {
      await pausar(sucursal.id, { minutos: 60 });
      const res = await api()
        .post('/api/v1/pedidos')
        .set(auth(tokenAdmin))
        .send({ modalidad: 'presencial', detalles: [{ producto_id: producto.id, cantidad: 1 }] });
      expect(res.status).toBe(201);
    });

    it('reanudar (DELETE o minutos null) devuelve la recepción de pedidos', async () => {
      await pausar(sucursal.id, { minutos: 60 });
      const r = await reanudar(sucursal.id);
      expect(r.status).toBe(200);
      expect(r.body.data.pausada_hasta).toBeNull();
      expect((await pedirEnLinea()).status).toBe(201);

      await pausar(sucursal.id, { minutos: 60 });
      const n = await pausar(sucursal.id, { minutos: null });
      expect(n.body.data.pausada_hasta).toBeNull();
      expect((await pedirEnLinea()).status).toBe(201);
    });

    it('una pausa vencida se publica null y no bloquea', async () => {
      await Sucursal.update(
        { pausada_hasta: new Date(Date.now() - 60_000), motivo_pausa: 'viejo' },
        { where: { id: sucursal.id } }
      );
      const una = await api().get(`/api/v1/sucursales/${sucursal.id}`);
      expect(una.body.data.pausada_hasta).toBeNull();
      expect(una.body.data.motivo_pausa).toBeNull();
      expect((await pedirEnLinea()).status).toBe(201);
    });
  });
});
