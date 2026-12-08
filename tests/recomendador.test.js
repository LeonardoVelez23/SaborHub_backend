import { beforeEach, describe, expect, it } from 'vitest';
import { CalificacionPedido, Cliente, Pedido, Restaurante, Sucursal } from '../src/models/index.js';
import {
  api,
  auth,
  crearCliente,
  crearEmpleado,
  crearPedido,
  crearProducto,
  crearSucursal,
  limpiarBase,
  login
} from './helpers.js';

const URL_RESTAURANTE = (id) => `/api/v1/restaurantes/${id}`;

describe('Etiquetas de cocina del restaurante', () => {
  let sucursal, restaurante, otraSucursal, tokenSuper, tokenAdminRest, tokenOtroAdmin, tokenAdminSuc;

  beforeEach(async () => {
    await limpiarBase();
    sucursal = await crearSucursal();
    restaurante = await Restaurante.findByPk(sucursal.restaurante_id);
    otraSucursal = await crearSucursal({ nueva: true });
    const dueno = await crearEmpleado('superadmin', { restaurante_id: null, sucursal_id: null });
    tokenSuper = await login(dueno);
    tokenAdminRest = await login(await crearEmpleado('admin_restaurante', { sucursal_id: null }));
    tokenOtroAdmin = await login(
      await crearEmpleado('admin_restaurante', {
        restaurante_id: otraSucursal.restaurante_id,
        sucursal_id: null
      })
    );
    tokenAdminSuc = await login(await crearEmpleado('admin'));
  });

  const poner = (token, etiquetas, id = restaurante.id) =>
    api().put(URL_RESTAURANTE(id)).set(auth(token)).send({ etiquetas_cocina: etiquetas });

  it('por defecto no tiene etiquetas y aparecen en las respuestas', async () => {
    const res = await api().get(URL_RESTAURANTE(restaurante.id)).set(auth(tokenSuper));
    expect(res.body.data.etiquetas_cocina).toEqual([]);
    const ok = await poner(tokenSuper, ['mariscos', 'postres']);
    expect(ok.status).toBe(200);
    expect(ok.body.data.etiquetas_cocina).toEqual(['mariscos', 'postres']);
    const lista = await api().get('/api/v1/restaurantes').set(auth(tokenSuper));
    expect(lista.body.data.find((r) => r.id === restaurante.id).etiquetas_cocina).toEqual(['mariscos', 'postres']);
  });

  it('la cambian el superadmin y el admin del propio restaurante; null las borra', async () => {
    expect((await poner(tokenAdminRest, ['pizza'])).body.data.etiquetas_cocina).toEqual(['pizza']);
    expect((await poner(tokenSuper, null)).body.data.etiquetas_cocina).toEqual([]);
  });

  it('no las cambian el admin de otro restaurante (404) ni el admin de sucursal (403)', async () => {
    expect((await poner(tokenOtroAdmin, ['pizza'])).status).toBe(404);
    expect((await poner(tokenAdminSuc, ['pizza'])).status).toBe(403);
    expect((await Restaurante.findByPk(restaurante.id)).etiquetas_cocina).toEqual([]);
  });

  it.each([
    ['fuera del catálogo', ['mariscos', 'sushi']],
    ['repetidas', ['pizza', 'pizza']],
    ['más de 5', ['pizza', 'pollo', 'postres', 'bebidas', 'parrilla', 'mariscos']],
    ['no es una lista', 'pizza'],
    ['valores que no son texto', [1]]
  ])('400 si hay etiquetas %s', async (_caso, valor) => {
    const res = await poner(tokenSuper, valor);
    expect(res.status).toBe(400);
  });

  it('se pueden dar al crear el restaurante', async () => {
    const res = await api()
      .post('/api/v1/restaurantes')
      .set(auth(tokenSuper))
      .send({ nombre: 'Nuevo', etiquetas_cocina: ['cafeteria'] });
    expect(res.status).toBe(201);
    expect(res.body.data.etiquetas_cocina).toEqual(['cafeteria']);
  });
});

describe('Calificaciones de pedidos', () => {
  let ana, tokenAna, pedido;

  beforeEach(async () => {
    await limpiarBase();
    ana = await crearCliente();
    tokenAna = await login(ana);
    pedido = await crearPedido(ana, { estado: 'entregado' });
  });

  const calificar = (token, id, cuerpo) =>
    api().post(`/api/v1/pedidos/${id}/calificacion`).set(auth(token)).send(cuerpo);

  it('el dueño califica un pedido entregado y aparece en Mis pedidos', async () => {
    const antes = await api().get('/api/v1/pedidos/mios').set(auth(tokenAna));
    expect(antes.body.data[0].calificacion).toBeNull();

    const res = await calificar(tokenAna, pedido.id, { estrellas: 4 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ pedido_id: pedido.id, estrellas: 4, sucursal_id: pedido.sucursal_id });
    expect(res.body.data.restaurante_id).toBeTypeOf('number');

    const despues = await api().get('/api/v1/pedidos/mios').set(auth(tokenAna));
    expect(despues.body.data[0].calificacion).toBe(4);
  });

  it('una sola vez por pedido (409)', async () => {
    expect((await calificar(tokenAna, pedido.id, { estrellas: 5 })).status).toBe(201);
    const otra = await calificar(tokenAna, pedido.id, { estrellas: 1 });
    expect(otra.status).toBe(409);
    expect(await CalificacionPedido.count()).toBe(1);
  });

  it.each([[0], [6], [3.5], ['abc'], [null], [undefined]])('estrellas %s es 400', async (estrellas) => {
    const res = await calificar(tokenAna, pedido.id, { estrellas });
    expect(res.status).toBe(400);
  });

  it('solo pedidos entregados', async () => {
    const abierto = await crearPedido(ana, { estado: 'listo' });
    const res = await calificar(tokenAna, abierto.id, { estrellas: 5 });
    expect(res.status).toBe(400);
  });

  it('solo el cliente dueño: otro cliente 403, personal 403, inexistente 404', async () => {
    const beto = await crearCliente();
    expect((await calificar(await login(beto), pedido.id, { estrellas: 5 })).status).toBe(403);
    const admin = await login(await crearEmpleado('admin'));
    expect((await calificar(admin, pedido.id, { estrellas: 5 })).status).toBe(403);
    expect((await calificar(tokenAna, 99999, { estrellas: 5 })).status).toBe(404);
  });

  it('la base rechaza estrellas fuera de 1 a 5', async () => {
    await expect(
      CalificacionPedido.sequelize.query(
        `INSERT INTO "CalificacionesPedido" (pedido_id, sucursal_id, restaurante_id, estrellas, "createdAt", "updatedAt")
         VALUES (${pedido.id}, ${pedido.sucursal_id}, 1, 9, now(), now())`
      )
    ).rejects.toThrow(/calificaciones_estrellas_rango|foreign key/);
  });

  describe('privacidad', () => {
    it('aparecen en mis-datos', async () => {
      await calificar(tokenAna, pedido.id, { estrellas: 3 });
      const res = await api().get('/api/v1/privacidad/mis-datos').set(auth(tokenAna));
      expect(res.body.data.calificaciones).toEqual([
        expect.objectContaining({ pedido_id: pedido.id, estrellas: 3 })
      ]);
    });

    it('al eliminar la cuenta se anonimiza el cliente y se conservan las estrellas', async () => {
      await calificar(tokenAna, pedido.id, { estrellas: 2 });
      const res = await api()
        .delete('/api/v1/privacidad/mi-cuenta')
        .set(auth(tokenAna))
        .send({ contrasenia: 'Clave#123' });
      expect(res.status).toBe(200);
      const fila = await CalificacionPedido.findOne({ where: { pedido_id: pedido.id } });
      expect(fila.cliente_id).toBeNull();
      expect(fila.estrellas).toBe(2);
      expect(await Cliente.findByPk(ana.id)).not.toBeNull();
    });
  });
});

describe('GET /sucursales: calificación y etiquetas', () => {
  let sucursal;

  beforeEach(async () => {
    await limpiarBase();
    sucursal = await crearSucursal();
  });

  const publicas = async () => (await api().get('/api/v1/sucursales')).body.data;

  it('sin calificaciones: promedio null, total 0 y etiquetas del restaurante', async () => {
    await Restaurante.update({ etiquetas_cocina: ['mariscos'] }, { where: { id: sucursal.restaurante_id } });
    const [s] = await publicas();
    expect(s).toMatchObject({
      id: sucursal.id,
      etiquetas_cocina: ['mariscos'],
      calificacion_promedio: null,
      calificaciones_total: 0
    });
    expect(s.restaurante).toEqual({ id: sucursal.restaurante_id, nombre: expect.any(String) });
  });

  it('promedio de 1 decimal por sucursal y cambia el ETag', async () => {
    const cliente = await crearCliente();
    const pedidos = [await crearPedido(cliente, { estado: 'entregado', sucursal }), await crearPedido(cliente, { estado: 'entregado', sucursal }), await crearPedido(cliente, { estado: 'entregado', sucursal })];
    const token = await login(cliente);
    const primero = await api().get('/api/v1/sucursales');
    for (const [i, estrellas] of [5, 4, 4].entries()) {
      await api().post(`/api/v1/pedidos/${pedidos[i].id}/calificacion`).set(auth(token)).send({ estrellas });
    }
    const [s] = await publicas();
    expect(s).toMatchObject({ calificacion_promedio: 4.3, calificaciones_total: 3 });
    const segundo = await api().get('/api/v1/sucursales');
    expect(segundo.headers.etag).not.toBe(primero.headers.etag);
    // Revalida con If-None-Match y responde 304 si no cambió.
    const revalidado = await api().get('/api/v1/sucursales').set('If-None-Match', segundo.headers.etag);
    expect(revalidado.status).toBe(304);
  });

  it('también en GET /sucursales/:id', async () => {
    const res = await api().get(`/api/v1/sucursales/${sucursal.id}`);
    expect(res.body.data).toMatchObject({ calificaciones_total: 0, etiquetas_cocina: [] });
  });
});

describe('GET /sucursales/recomendadas', () => {
  let marisqueria, pizzeria, cerrada;
  const buscar = (consulta) => api().get('/api/v1/sucursales/recomendadas').query(consulta);

  beforeEach(async () => {
    await limpiarBase();
    marisqueria = await crearSucursal();
    await Restaurante.update({ nombre: 'El Puerto', etiquetas_cocina: ['mariscos'] }, { where: { id: marisqueria.restaurante_id } });
    await marisqueria.update({ latitud: -0.18, longitud: -78.47 });
    pizzeria = await crearSucursal({ nueva: true });
    await Restaurante.update({ nombre: 'Don Luigi', etiquetas_cocina: ['pizza'] }, { where: { id: pizzeria.restaurante_id } });
    await pizzeria.update({ latitud: -0.5, longitud: -78.9 });
    cerrada = await crearSucursal({ nueva: true });
    await crearProducto({ sucursal_id: marisqueria.id, nombre: 'Ceviche de camarón', descripcion: 'Con limón' });
    await crearProducto({ sucursal_id: pizzeria.id, nombre: 'Pizza Margarita' });
    await crearProducto({ sucursal_id: cerrada.id, nombre: 'Encebollado de pescado' });
  });

  it.each([
    [{}],
    [{ q: '' }],
    [{ q: 'a' }],
    [{ q: 'x'.repeat(61) }],
    [{ q: 'pizza', lat: '1' }],
    [{ q: 'pizza', lat: 'abc', lng: '1' }],
    [{ q: 'pizza', lat: '91', lng: '1' }]
  ])('400 con parámetros inválidos %j', async (consulta) => {
    expect((await buscar(consulta)).status).toBe(400);
  });

  it('es pública y devuelve solo las que coinciden, sin tildes', async () => {
    const res = await buscar({ q: 'MARISCOS' });
    expect(res.status).toBe(200);
    const ids = res.body.data.map((s) => s.id);
    expect(ids).toContain(marisqueria.id);
    expect(ids).not.toContain(pizzeria.id);
    const por = await buscar({ q: 'camarón' });
    // El plato alude a la cocina de mariscos: otro local con un plato de mariscos también aparece, detrás.
    expect(por.body.data.map((s) => s.id)).toEqual([marisqueria.id, cerrada.id]);
    expect(por.body.data[0].coincidencias).toEqual(['Etiqueta: Mariscos', 'Producto: Ceviche de camarón']);
  });

  it('un sinónimo encuentra el local y un plato sin etiqueta también', async () => {
    const res = await buscar({ q: 'encebollado' });
    // La etiqueta de la marisquería reconoce el sinónimo; el otro local lo vende.
    expect(res.body.data.map((s) => s.id).sort()).toEqual([marisqueria.id, cerrada.id].sort());
    const plato = res.body.data.find((s) => s.id === cerrada.id);
    expect(plato.coincidencias).toEqual(['Producto: Encebollado de pescado']);
  });

  it('sin coincidencias: lista vacía', async () => {
    const res = await buscar({ q: 'sushi premium' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('campos: los públicos más puntaje, distancia_km y coincidencias; nada de clientes', async () => {
    const res = await buscar({ q: 'mariscos', lat: '-0.18', lng: '-78.47' });
    const [s] = res.body.data;
    expect(s).toMatchObject({
      id: marisqueria.id,
      etiquetas_cocina: ['mariscos'],
      calificacion_promedio: null,
      calificaciones_total: 0,
      abierta: true,
      distancia_km: 0
    });
    expect(s.puntaje).toBeGreaterThan(0);
    expect(s.puntaje).toBeLessThanOrEqual(1);
    expect(s).not.toHaveProperty('payphone_store_id');
    expect(JSON.stringify(res.body)).not.toMatch(/cliente_id|correo|contrasenia/);
  });

  it('ordena por puntaje: la mejor calificada primero', async () => {
    const otro = await crearSucursal({ nueva: true });
    await Restaurante.update({ etiquetas_cocina: ['mariscos'] }, { where: { id: otro.restaurante_id } });
    const cliente = await crearCliente();
    const token = await login(cliente);
    const pedido = await crearPedido(cliente, { estado: 'entregado', sucursal: otro });
    await api().post(`/api/v1/pedidos/${pedido.id}/calificacion`).set(auth(token)).send({ estrellas: 5 });
    const malo = await crearPedido(cliente, { estado: 'entregado', sucursal: marisqueria });
    await api().post(`/api/v1/pedidos/${malo.id}/calificacion`).set(auth(token)).send({ estrellas: 1 });

    const res = await buscar({ q: 'mariscos' });
    const ids = res.body.data.map((s) => s.id);
    expect(ids.indexOf(otro.id)).toBeLessThan(ids.indexOf(marisqueria.id));
    const puntajes = res.body.data.map((s) => s.puntaje);
    expect([...puntajes].sort((a, b) => b - a)).toEqual(puntajes);
  });

  it('no devuelve sucursales inactivas ni de restaurantes suspendidos', async () => {
    await pizzeria.update({ activa: false });
    await Restaurante.update({ estado: 'suspendido' }, { where: { id: cerrada.restaurante_id } });
    expect((await buscar({ q: 'pizza' })).body.data).toEqual([]);
    expect((await buscar({ q: 'encebollado' })).body.data.map((s) => s.id)).toEqual([marisqueria.id]);
  });
});
