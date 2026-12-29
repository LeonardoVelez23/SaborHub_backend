import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config/env.js';
import { VERSION_LEGAL } from '../src/legal/documentos.js';
import * as modelos from '../src/models/index.js';
import { crearPedidoRepository } from '../src/repositories/pedidoRepository.js';
import {
  Cliente,
  DireccionCliente,
  Dispositivo,
  Pago,
  Pedido,
  Producto,
  Sucursal
} from '../src/models/index.js';
import {
  afiliar,
  api,
  auth,
  crearCliente,
  crearEmpleado,
  crearProducto,
  crearSucursal,
  limpiarBase,
  login,
  PASSWORD
} from './helpers.js';

const fcm = vi.hoisted(() => ({
  configurado: true,
  enviados: []
}));

vi.mock('../src/services/push/enviadorFcm.js', () => ({
  crearEnviadorFcm: () => ({
    configurado: () => fcm.configurado,
    enviar: async (mensaje) => {
      fcm.enviados.push(mensaje);
      return { enviados: mensaje.tokens.length, invalidos: [] };
    },
    enviarATopic: async () => {}
  })
}));

const COORDS_SUCURSAL = { latitud: -0.180653, longitud: -78.467834 };
const DIR_CERCA = {
  alias: 'Casa',
  calle: 'Av. Amazonas 123',
  referencia: 'Portón azul',
  latitud: -0.171653, // ~1.00 km al norte
  longitud: -78.467834
};
const DIR_LEJOS = {
  alias: 'Valle',
  calle: 'Vía Interoceánica Km 12',
  referencia: null,
  latitud: -0.080653, // ~11.12 km al norte
  longitud: -78.467834
};

describe('Envíos a domicilio (M14, CA-120 a CA-124)', () => {
  let sucursal, otraSucursal, ana, beto, admin, adminRest, superadmin, cajero, cocinero, mesero, rep1, rep2, repOtra;
  let tokenAna, tokenBeto, tokenAdmin, tokenAdminRest, tokenSuperadmin, tokenCajero, tokenCocinero, tokenMesero;
  let tokenRep1, tokenRep2, tokenRepOtra;
  let producto, productoOtra;

  const activarEnvio = (suc = sucursal, extra = {}) =>
    suc.update({
      ...COORDS_SUCURSAL,
      envio_activo: true,
      envio_radio_km: 5,
      envio_costo: 2.5,
      envio_minimo: 5,
      envio_minutos_extra: 15,
      ...extra
    });

  const crearDir = (datos = DIR_CERCA, token = tokenAna) =>
    api().post('/api/v1/direcciones').set(auth(token)).send(datos);

  const pedirDomicilio = (direccionId, { cantidad = 2, token = tokenAna, extra = {} } = {}) =>
    api()
      .post('/api/v1/pedidos')
      .set(auth(token))
      .send({
        modalidad: 'domicilio',
        direccion_id: direccionId,
        detalles: [{ producto_id: producto.id, cantidad }],
        ...extra
      });

  const pasarAListo = async (pedidoId) => {
    await Pedido.update(
      { estado: 'listo', empleado_id: admin.id, listo_en: new Date() },
      { where: { id: pedidoId } }
    );
  };

  beforeEach(async () => {
    await limpiarBase();
    Object.assign(fcm, { configurado: true, enviados: [] });

    sucursal = await crearSucursal();
    otraSucursal = await crearSucursal({ nueva: true });

    ana = await crearCliente({ telefono: '0991112223' });
    beto = await crearCliente({ telefono: '0987654321' });
    await afiliar(ana, { sucursal });
    await afiliar(beto, { sucursal });

    admin = await crearEmpleado('admin', { restaurante_id: sucursal.restaurante_id, sucursal_id: sucursal.id });
    adminRest = await crearEmpleado('admin_restaurante', { restaurante_id: sucursal.restaurante_id, sucursal_id: null });
    superadmin = await crearEmpleado('superadmin', { restaurante_id: null, sucursal_id: null });
    cajero = await crearEmpleado('cajero', { restaurante_id: sucursal.restaurante_id, sucursal_id: sucursal.id });
    cocinero = await crearEmpleado('cocinero', { restaurante_id: sucursal.restaurante_id, sucursal_id: sucursal.id });
    mesero = await crearEmpleado('mesero', { restaurante_id: sucursal.restaurante_id, sucursal_id: sucursal.id });
    rep1 = await crearEmpleado('repartidor', { restaurante_id: sucursal.restaurante_id, sucursal_id: sucursal.id });
    rep2 = await crearEmpleado('repartidor', { restaurante_id: sucursal.restaurante_id, sucursal_id: sucursal.id });
    repOtra = await crearEmpleado('repartidor', {
      restaurante_id: otraSucursal.restaurante_id,
      sucursal_id: otraSucursal.id
    });

    [
      tokenAna,
      tokenBeto,
      tokenAdmin,
      tokenAdminRest,
      tokenSuperadmin,
      tokenCajero,
      tokenCocinero,
      tokenMesero,
      tokenRep1,
      tokenRep2,
      tokenRepOtra
    ] = await Promise.all([
      login(ana),
      login(beto),
      login(admin),
      login(adminRest),
      login(superadmin),
      login(cajero),
      login(cocinero),
      login(mesero),
      login(rep1),
      login(rep2),
      login(repOtra)
    ]);

    producto = await crearProducto({ sucursal_id: sucursal.id, precio: 3, cantidad_disponible: 50 });
    productoOtra = await crearProducto({ sucursal_id: otraSucursal.id, precio: 3, cantidad_disponible: 50 });
  });

  afterEach(() => vi.restoreAllMocks());

  describe('CA-120: configuración de envío en sucursales', () => {
    it('expone envio null si está desactivado y su objeto si está activo en GET /sucursales y /:id', async () => {
      const antes = await api().get(`/api/v1/sucursales/${sucursal.id}`);
      expect(antes.status).toBe(200);
      expect(antes.body.data.envio).toBeNull();
      expect(antes.body.data).not.toHaveProperty('envio_activo');

      // Sin coordenadas no se puede activar.
      const sinCoords = await api()
        .put(`/api/v1/sucursales/${sucursal.id}`)
        .set(auth(tokenAdminRest))
        .send({ envio_activo: true, envio_radio_km: 5 });
      expect(sinCoords.status).toBe(400);

      // Con coordenadas, admin de restaurante fija ubicación y admin de sucursal edita envio_*.
      await api()
        .put(`/api/v1/sucursales/${sucursal.id}`)
        .set(auth(tokenAdminRest))
        .send(COORDS_SUCURSAL);

      const editSucursal = await api()
        .put(`/api/v1/sucursales/${sucursal.id}`)
        .set(auth(tokenAdmin))
        .send({
          envio_activo: true,
          envio_radio_km: 4.5,
          envio_costo: 1.75,
          envio_minimo: 8,
          envio_minutos_extra: 25
        });
      expect(editSucursal.status).toBe(200);
      expect(editSucursal.body.data).toMatchObject({
        envio_activo: true,
        envio_radio_km: 4.5,
        envio_costo: 1.75,
        envio_minimo: 8,
        envio_minutos_extra: 25
      });

      // El admin de sucursal sigue sin poder editar otros campos ni otras sucursales.
      expect(
        (await api().put(`/api/v1/sucursales/${sucursal.id}`).set(auth(tokenAdmin)).send({ activa: false })).status
      ).toBe(403);
      expect(
        (await api().put(`/api/v1/sucursales/${otraSucursal.id}`).set(auth(tokenAdmin)).send({ envio_costo: 1 })).status
      ).toBe(404);

      // Vista pública vs gestión.
      const una = await api().get(`/api/v1/sucursales/${sucursal.id}`);
      expect(una.body.data.envio).toEqual({ radio_km: 4.5, costo: 1.75, minimo: 8, minutos_extra: 25 });
      const lista = await api().get('/api/v1/sucursales');
      expect(lista.body.data.find((s) => s.id === sucursal.id).envio).toEqual({
        radio_km: 4.5,
        costo: 1.75,
        minimo: 8,
        minutos_extra: 25
      });
      const gestion = await api().get('/api/v1/sucursales/gestion').set(auth(tokenAdmin));
      expect(gestion.body.data.find((s) => s.id === sucursal.id)).toMatchObject({
        envio_activo: true,
        envio_radio_km: 4.5,
        envio_costo: 1.75,
        envio_minimo: 8,
        envio_minutos_extra: 25
      });
    });

    it('valida rangos de radio, costo, mínimo y minutos extra', async () => {
      await sucursal.update(COORDS_SUCURSAL);
      for (const cuerpo of [
        { envio_activo: true },
        { envio_radio_km: 0.05 },
        { envio_radio_km: 51 },
        { envio_costo: -1 },
        { envio_costo: 1001 },
        { envio_minimo: -1 },
        { envio_minimo: 1001 },
        { envio_minutos_extra: -1 },
        { envio_minutos_extra: 181 },
        { envio_minutos_extra: 10.5 }
      ]) {
        const res = await api().put(`/api/v1/sucursales/${sucursal.id}`).set(auth(tokenAdmin)).send(cuerpo);
        expect(res.status, JSON.stringify(cuerpo)).toBe(400);
      }
    });
  });

  describe('Direcciones del cliente y límite de 5', () => {
    it('CRUD propio, ajena 404, la sexta responde 409 limite_direcciones y borrar conserva copia en pedidos', async () => {
      await activarEnvio();
      const ids = [];
      for (let i = 1; i <= 5; i += 1) {
        const res = await crearDir({ ...DIR_CERCA, alias: `Dir ${i}` });
        expect(res.status, `dir ${i}`).toBe(201);
        ids.push(res.body.data.id);
      }

      // La sexta dirección es 409 limite_direcciones.
      const sexta = await crearDir({ ...DIR_CERCA, alias: 'Dir 6' });
      expect(sexta.status).toBe(409);
      expect(sexta.body.codigo).toBe('limite_direcciones');

      // Listar propias.
      const lista = await api().get('/api/v1/direcciones').set(auth(tokenAna));
      expect(lista.status).toBe(200);
      expect(lista.body.data).toHaveLength(5);

      // Editar propia parcialmente; ajena → 404.
      const edit = await api()
        .put(`/api/v1/direcciones/${ids[0]}`)
        .set(auth(tokenAna))
        .send({ alias: 'Casa Principal', referencia: 'Frente al parque' });
      expect(edit.status).toBe(200);
      expect(edit.body.data).toMatchObject({ alias: 'Casa Principal', referencia: 'Frente al parque', calle: DIR_CERCA.calle });

      expect((await api().put(`/api/v1/direcciones/${ids[0]}`).set(auth(tokenBeto)).send({ alias: 'Robada' })).status).toBe(404);
      expect((await api().delete(`/api/v1/direcciones/${ids[0]}`).set(auth(tokenBeto))).status).toBe(404);

      // Crear pedido con esa dirección y luego eliminar la dirección: el pedido conserva su copia.
      const ped = await pedirDomicilio(ids[0]);
      expect(ped.status).toBe(201);

      const del = await api().delete(`/api/v1/direcciones/${ids[0]}`).set(auth(tokenAna));
      expect(del.status).toBe(200);

      const pedEnBase = await Pedido.findByPk(ped.body.data.id);
      expect(pedEnBase.direccion_id).toBeNull();
      expect(pedEnBase.direccion_entrega).toMatchObject({ alias: 'Casa Principal', calle: DIR_CERCA.calle });

      // Personal y repartidor reciben 403 en /direcciones.
      expect((await api().get('/api/v1/direcciones').set(auth(tokenAdmin))).status).toBe(403);
      expect((await api().get('/api/v1/direcciones').set(auth(tokenRep1))).status).toBe(403);
    });
  });

  describe('CA-121 y CA-122: cotizar y crear pedido a domicilio', () => {
    it('cotiza disponible, envio_no_disponible, fuera_de_cobertura y minimo_no_alcanzado', async () => {
      const cerca = (await crearDir(DIR_CERCA)).body.data;
      const lejos = (await crearDir(DIR_LEJOS)).body.data;

      // Envío desactivado.
      const noDisp = await api()
        .post('/api/v1/entregas/cotizar')
        .set(auth(tokenAna))
        .send({ sucursal_id: sucursal.id, direccion_id: cerca.id, subtotal: 10 });
      expect(noDisp.status).toBe(200);
      expect(noDisp.body.data).toMatchObject({ disponible: false, motivo: 'envio_no_disponible' });

      await activarEnvio();

      // Disponible.
      const ok = await api()
        .post('/api/v1/entregas/cotizar')
        .set(auth(tokenAna))
        .send({ sucursal_id: sucursal.id, direccion_id: cerca.id, subtotal: 6 });
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({
        disponible: true,
        motivo: null,
        costo_envio: 2.5,
        minimo: 5,
        minutos_extra: 15
      });
      expect(ok.body.data.distancia_km).toBeCloseTo(1, 1);

      // Fuera de cobertura.
      const fuera = await api()
        .post('/api/v1/entregas/cotizar')
        .set(auth(tokenAna))
        .send({ sucursal_id: sucursal.id, direccion_id: lejos.id, subtotal: 20 });
      expect(fuera.body.data).toMatchObject({ disponible: false, motivo: 'fuera_de_cobertura' });

      // Mínimo no alcanzado.
      const bajoMin = await api()
        .post('/api/v1/entregas/cotizar')
        .set(auth(tokenAna))
        .send({ sucursal_id: sucursal.id, direccion_id: cerca.id, subtotal: 3 });
      expect(bajoMin.body.data).toMatchObject({ disponible: false, motivo: 'minimo_no_alcanzado' });

      // Dirección ajena → 404.
      expect(
        (
          await api()
            .post('/api/v1/entregas/cotizar')
            .set(auth(tokenBeto))
            .send({ sucursal_id: sucursal.id, direccion_id: cerca.id, subtotal: 10 })
        ).status
      ).toBe(404);
    });

    it('crea pedido a domicilio congelando costo y dirección, con código y llegada_estimada_en en /pedidos/mios', async () => {
      await activarEnvio();
      const dir = (await crearDir(DIR_CERCA)).body.data;

      const res = await pedirDomicilio(dir.id, { cantidad: 2 }); // subtotal 6 + envio 2.5 = 8.5
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        modalidad: 'domicilio',
        estado: 'solicitado',
        costo_envio: 2.5,
        valor_total: 8.5,
        direccion_id: dir.id,
        direccion_entrega: { alias: DIR_CERCA.alias, calle: DIR_CERCA.calle }
      });
      expect(res.body.data.codigo_retiro).toMatch(/^\d{4}$/);

      // Cambiar el costo de envío de la sucursal NO cambia el pedido ya creado (RN-90).
      await sucursal.update({ envio_costo: 9.99 });
      const propio = await api().get(`/api/v1/pedidos/${res.body.data.id}`).set(auth(tokenAna));
      expect(propio.body.data).toMatchObject({ costo_envio: 2.5, valor_total: 8.5 });

      // GET /pedidos/mios incluye llegada_estimada_en = listo_estimado_en + envio_minutos_extra.
      const mios = (await api().get('/api/v1/pedidos/mios').set(auth(tokenAna))).body.data;
      expect(mios[0]).toMatchObject({
        costo_envio: 2.5,
        en_camino_en: null,
        direccion_entrega: { alias: DIR_CERCA.alias }
      });
      const diffMin =
        (new Date(mios[0].llegada_estimada_en).getTime() - new Date(mios[0].listo_estimado_en).getTime()) / 60_000;
      expect(diffMin).toBe(15);

      // Al pasar a listo, listo_estimado_en y llegada_estimada_en pasan a null.
      await pasarAListo(res.body.data.id);
      const miosListo = (await api().get('/api/v1/pedidos/mios').set(auth(tokenAna))).body.data;
      expect(miosListo[0].listo_estimado_en).toBeNull();
      expect(miosListo[0].llegada_estimada_en).toBeNull();
    });

    it('rechaza reglas de creación sin descontar stock (personal, sin envío, cobertura, mínimo, pausa, hora_retiro, ajena)', async () => {
      const cerca = (await crearDir(DIR_CERCA)).body.data;
      const lejos = (await crearDir(DIR_LEJOS)).body.data;

      // Personal no crea pedidos a domicilio.
      const porPersonal = await api()
        .post('/api/v1/pedidos')
        .set(auth(tokenCajero))
        .send({ modalidad: 'domicilio', cliente_id: ana.id, direccion_id: cerca.id, detalles: [{ producto_id: producto.id, cantidad: 2 }] });
      expect(porPersonal.status).toBe(400);

      // direccion_id con otra modalidad → 400.
      const dirEnLinea = await api()
        .post('/api/v1/pedidos')
        .set(auth(tokenAna))
        .send({ modalidad: 'en línea', direccion_id: cerca.id, detalles: [{ producto_id: producto.id, cantidad: 2 }] });
      expect(dirEnLinea.status).toBe(400);

      // Dirección ajena o inexistente → 404.
      expect((await pedirDomicilio(cerca.id, { token: tokenBeto })).status).toBe(404);
      expect((await pedirDomicilio(99999)).status).toBe(404);

      // hora_retiro con domicilio → 400.
      const conHora = await pedirDomicilio(cerca.id, {
        extra: { hora_retiro: new Date(Date.now() + 60 * 60_000).toISOString() }
      });
      expect(conHora.status).toBe(400);

      // Envío inactivo → 400 envio_no_disponible.
      const sinEnvio = await pedirDomicilio(cerca.id);
      expect(sinEnvio.status).toBe(400);
      expect(sinEnvio.body.codigo).toBe('envio_no_disponible');

      await activarEnvio();

      // Fuera de cobertura → 400 fuera_de_cobertura.
      const fuera = await pedirDomicilio(lejos.id);
      expect(fuera.status).toBe(400);
      expect(fuera.body.codigo).toBe('fuera_de_cobertura');

      // Mínimo no alcanzado (1 * 3 = 3 < 5) → 400 minimo_no_alcanzado.
      const bajoMin = await pedirDomicilio(cerca.id, { cantidad: 1 });
      expect(bajoMin.status).toBe(400);
      expect(bajoMin.body.codigo).toBe('minimo_no_alcanzado');

      // Sucursal pausada → 409 sucursal_pausada.
      await sucursal.update({ pausada_hasta: new Date(Date.now() + 30 * 60_000) });
      const pausada = await pedirDomicilio(cerca.id);
      expect(pausada.status).toBe(409);
      expect(pausada.body.codigo).toBe('sucursal_pausada');

      // Ningún rechazo descontó stock.
      await producto.reload();
      expect(producto.cantidad_disponible).toBe(50);
    });
  });

  describe('CA-123 y CA-124: reparto, concurrencia, código, cobro en efectivo y Payphone', () => {
    let dir, pedido, codigo;

    beforeEach(async () => {
      await activarEnvio();
      dir = (await crearDir(DIR_CERCA)).body.data;
      pedido = (await pedirDomicilio(dir.id, { cantidad: 2 })).body.data; // $8.50
      codigo = pedido.codigo_retiro;
      await pasarAListo(pedido.id);
    });

    it('dos repartidores toman el mismo pedido a la vez: uno 200 y el otro 409; el mismo repartidor es idempotente', async () => {
      const [r1, r2] = await Promise.all([
        api().post(`/api/v1/entregas/${pedido.id}/tomar`).set(auth(tokenRep1)),
        api().post(`/api/v1/entregas/${pedido.id}/tomar`).set(auth(tokenRep2))
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);

      const ganadorToken = r1.status === 200 ? tokenRep1 : tokenRep2;
      const ganadorId = r1.status === 200 ? rep1.id : rep2.id;
      const perdedorToken = r1.status === 200 ? tokenRep2 : tokenRep1;

      // Idempotente para el mismo repartidor.
      const otraVez = await api().post(`/api/v1/entregas/${pedido.id}/tomar`).set(auth(ganadorToken));
      expect(otraVez.status).toBe(200);
      expect(otraVez.body.data.repartidor_id).toBe(ganadorId);

      // Otro repartidor no puede marcarlo en camino ni entregarlo (403).
      expect((await api().post(`/api/v1/entregas/${pedido.id}/en-camino`).set(auth(perdedorToken))).status).toBe(403);
      expect(
        (await api().post(`/api/v1/entregas/${pedido.id}/entregar`).set(auth(perdedorToken)).send({ codigo_retiro: codigo })).status
      ).toBe(403);
    });

    it('un pedido que aún se prepara no se puede tomar: 409 (CA-122)', async () => {
      await Pedido.update({ estado: 'en preparación' }, { where: { id: pedido.id } });
      expect((await api().post(`/api/v1/entregas/${pedido.id}/tomar`).set(auth(tokenRep1))).status).toBe(409);
      expect((await Pedido.findByPk(pedido.id)).repartidor_id).toBeNull();
    });

    it('al tomar fija repartidor_id y empleado_id si faltaba (RN-02)', async () => {
      await Pedido.update({ empleado_id: null }, { where: { id: pedido.id } });
      const res = await api().post(`/api/v1/entregas/${pedido.id}/tomar`).set(auth(tokenRep1));
      expect(res.status).toBe(200);
      const fila = await Pedido.findByPk(pedido.id);
      expect(fila.repartidor_id).toBe(rep1.id);
      expect(fila.empleado_id).toBe(rep1.id);
    });

    it('en camino fija en_camino_en, envía push al cliente y bloquea Payphone con 409', async () => {
      const originalPayphone = { ...config.payphone };
      Object.assign(config.payphone, { token: 'tok', storeId: 'store', responseUrl: 'https://prueba.test/retorno' });
      await Dispositivo.create({ cliente_id: ana.id, token: 'fcm-ana', plataforma: 'android' });

      try {
        await api().post(`/api/v1/entregas/${pedido.id}/tomar`).set(auth(tokenRep1));

        // No se puede entregar directamente desde listo (listo → entregado prohibido).
        const salto = await api()
          .post(`/api/v1/entregas/${pedido.id}/entregar`)
          .set(auth(tokenRep1))
          .send({ codigo_retiro: codigo, cobro_efectivo: true });
        expect(salto.status).toBe(400);

        const enCamino = await api().post(`/api/v1/entregas/${pedido.id}/en-camino`).set(auth(tokenRep1));
        expect(enCamino.status).toBe(200);
        expect(enCamino.body.data.estado).toBe('en camino');
        expect(enCamino.body.data.en_camino_en).toBeTruthy();

        await vi.waitFor(() => expect(fcm.enviados.length).toBeGreaterThan(0));
        expect(fcm.enviados[0]).toMatchObject({
          tokens: ['fcm-ana'],
          cuerpo: `Tu pedido #${pedido.id} va en camino`,
          datos: { tipo: 'pedido', pedido_id: String(pedido.id), estado: 'en camino' }
        });

        // Payphone rechaza con 409 cuando ya está en camino.
        const pay = await api()
          .post('/api/v1/pagos/payphone/preparar')
          .set(auth(tokenAna))
          .send({ pedido_id: pedido.id });
        expect(pay.status).toBe(409);

        // Un pedido en camino cuenta como activo al generar códigos de retiro (regla 6).
        const activos = await crearPedidoRepository(modelos).codigosActivos(sucursal.id);
        expect(activos.has(codigo)).toBe(true);
      } finally {
        Object.assign(config.payphone, originalPayphone);
      }
    });

    it('código incorrecto no cobra nada, guarda el intento y al sexto responde 429', async () => {
      await api().post(`/api/v1/entregas/${pedido.id}/tomar`).set(auth(tokenRep1));
      await api().post(`/api/v1/entregas/${pedido.id}/en-camino`).set(auth(tokenRep1));

      const malo = codigo === '0000' ? '1111' : '0000';
      // Falta código → 400.
      const sin = await api()
        .post(`/api/v1/entregas/${pedido.id}/entregar`)
        .set(auth(tokenRep1))
        .send({ cobro_efectivo: true });
      expect(sin.status).toBe(400);
      expect(sin.body.message).toBe('Pide al cliente su código de retiro');

      for (let i = 1; i <= 5; i += 1) {
        const res = await api()
          .post(`/api/v1/entregas/${pedido.id}/entregar`)
          .set(auth(tokenRep1))
          .send({ codigo_retiro: malo, cobro_efectivo: true });
        expect(res.status, `intento ${i}`).toBe(400);
        expect(res.body.message).toBe('El código de retiro no coincide');
        expect(await Pago.count({ where: { pedido_id: pedido.id } })).toBe(0);
        expect((await Pedido.findByPk(pedido.id)).intentos_codigo).toBe(i);
      }

      // Al sexto intento responde 429 incluso con el código correcto y sin cobrar.
      const bloqueado = await api()
        .post(`/api/v1/entregas/${pedido.id}/entregar`)
        .set(auth(tokenRep1))
        .send({ codigo_retiro: codigo, cobro_efectivo: true });
      expect(bloqueado.status).toBe(429);
      expect(bloqueado.body.message).toBe('Demasiados intentos; verifica el pedido con el cliente');
      expect(await Pago.count({ where: { pedido_id: pedido.id } })).toBe(0);
    });

    it('cobro en efectivo en la misma transacción: cobro_requerido (409), cobro exitoso y ya_pagado (409)', async () => {
      await api().post(`/api/v1/entregas/${pedido.id}/tomar`).set(auth(tokenRep1));
      await api().post(`/api/v1/entregas/${pedido.id}/en-camino`).set(auth(tokenRep1));

      // Sin pago y sin cobro_efectivo → 409 cobro_requerido.
      const sinCobro = await api()
        .post(`/api/v1/entregas/${pedido.id}/entregar`)
        .set(auth(tokenRep1))
        .send({ codigo_retiro: codigo });
      expect(sinCobro.status).toBe(409);
      expect(sinCobro.body.codigo).toBe('cobro_requerido');
      expect((await Pedido.findByPk(pedido.id)).estado).toBe('en camino');

      // Con cobro_efectivo: true → 200, entrega y crea pago aprobado por valor_total (incluye envío).
      const ok = await api()
        .post(`/api/v1/entregas/${pedido.id}/entregar`)
        .set(auth(tokenRep1))
        .send({ codigo_retiro: codigo, cobro_efectivo: true });
      expect(ok.status).toBe(200);
      expect(ok.body.data.estado).toBe('entregado');
      expect(ok.body.data.pagado).toBe(true);
      // Al quedar entregado, el repartidor deja de ver dirección y teléfono (RN-93).
      expect(ok.body.data).not.toHaveProperty('direccion_entrega');
      expect(ok.body.data).not.toHaveProperty('direccion_id');
      expect(ok.body.data.cliente).not.toHaveProperty('telefono');

      const pago = await Pago.findOne({ where: { pedido_id: pedido.id } });
      expect(pago).toMatchObject({ estado: 'aprobado', metodo_pago: 'efectivo', valor: 8.5 });

      // Segundo pedido con pago ya aprobado: cobro_efectivo: true → 409 ya_pagado; sin él → 200.
      const ped2 = (await pedirDomicilio(dir.id, { cantidad: 2 })).body.data;
      await pasarAListo(ped2.id);
      await Pago.create({
        pedido_id: ped2.id,
        fecha: new Date(),
        valor: 8.5,
        metodo_pago: 'tarjeta',
        estado: 'aprobado'
      });
      await api().post(`/api/v1/entregas/${ped2.id}/tomar`).set(auth(tokenRep1));
      await api().post(`/api/v1/entregas/${ped2.id}/en-camino`).set(auth(tokenRep1));

      const duplicado = await api()
        .post(`/api/v1/entregas/${ped2.id}/entregar`)
        .set(auth(tokenRep1))
        .send({ codigo_retiro: ped2.codigo_retiro, cobro_efectivo: true });
      expect(duplicado.status).toBe(409);
      expect(duplicado.body.codigo).toBe('ya_pagado');

      const entregaPagado = await api()
        .post(`/api/v1/entregas/${ped2.id}/entregar`)
        .set(auth(tokenRep1))
        .send({ codigo_retiro: ped2.codigo_retiro });
      expect(entregaPagado.status).toBe(200);
      expect(entregaPagado.body.data.estado).toBe('entregado');

      // Tercer pedido con pago pendiente: cobro_efectivo: true aprueba el pendiente.
      const ped3 = (await pedirDomicilio(dir.id, { cantidad: 2 })).body.data;
      await pasarAListo(ped3.id);
      await Pago.create({
        pedido_id: ped3.id,
        fecha: new Date(),
        valor: 8.5,
        metodo_pago: 'transferencia',
        numero_referencia: 'TRF-1',
        estado: 'pendiente'
      });
      await api().post(`/api/v1/entregas/${ped3.id}/tomar`).set(auth(tokenRep1));
      await api().post(`/api/v1/entregas/${ped3.id}/en-camino`).set(auth(tokenRep1));
      const apruebaPend = await api()
        .post(`/api/v1/entregas/${ped3.id}/entregar`)
        .set(auth(tokenRep1))
        .send({ codigo_retiro: ped3.codigo_retiro, cobro_efectivo: true });
      expect(apruebaPend.status).toBe(200);
      expect(await Pago.findOne({ where: { pedido_id: ped3.id } })).toMatchObject({
        estado: 'aprobado',
        metodo_pago: 'efectivo',
        numero_referencia: null
      });
    });

    it('GET /entregas/cobros: suma por repartidor solo el efectivo que cobró al entregar (RF-108)', async () => {
      const entregar = async (ped, token, cuerpo) => {
        await pasarAListo(ped.id);
        await api().post(`/api/v1/entregas/${ped.id}/tomar`).set(auth(token));
        await api().post(`/api/v1/entregas/${ped.id}/en-camino`).set(auth(token));
        const res = await api()
          .post(`/api/v1/entregas/${ped.id}/entregar`)
          .set(auth(token))
          .send({ codigo_retiro: ped.codigo_retiro, ...cuerpo });
        expect(res.status).toBe(200);
      };
      const cobros = (token, query = {}) => api().get('/api/v1/entregas/cobros').query(query).set(auth(token));
      const nuevo = async () => (await pedirDomicilio(dir.id, { cantidad: 2 })).body.data;
      const deCaja = await nuevo();
      const deRep2 = await nuevo();
      const ayer = await nuevo();

      await entregar(pedido, tokenRep1, { cobro_efectivo: true });
      await entregar(deRep2, tokenRep2, { cobro_efectivo: true });
      // Cobrado en caja en efectivo y llevado por rep1: no es dinero de rep1.
      await Pago.create({ pedido_id: deCaja.id, fecha: new Date(), valor: 8.5, metodo_pago: 'efectivo', estado: 'aprobado' });
      await entregar(deCaja, tokenRep1, {});
      // 23:30 en Ecuador del 10-12 = 04:30 UTC del 11-12: cuenta el día local.
      await entregar(ayer, tokenRep1, { cobro_efectivo: true });
      await Pago.update({ fecha: new Date('2026-12-11T04:30:00Z') }, { where: { pedido_id: ayer.id } });

      const hoy = await cobros(tokenCajero);
      expect(hoy.status).toBe(200);
      expect(hoy.body.data.total).toBe(17);
      expect(hoy.body.data.repartidores).toHaveLength(2);
      expect(hoy.body.data.repartidores).toEqual(
        expect.arrayContaining([
          {
            repartidor: { id: rep1.id, nombres: rep1.nombres, apellidos: rep1.apellidos },
            sucursal_id: sucursal.id,
            cobros: 1,
            total: 8.5
          },
          expect.objectContaining({ repartidor: expect.objectContaining({ id: rep2.id }), cobros: 1, total: 8.5 })
        ])
      );

      expect((await cobros(tokenAdminRest, { hasta: '2026-12-10' })).body.data).toMatchObject({
        desde: '2026-12-10',
        hasta: '2026-12-10',
        total: 8.5
      });
      expect((await cobros(tokenAdmin, { desde: '2026-12-11', hasta: '2026-12-11' })).body.data).toMatchObject({
        total: 0,
        repartidores: []
      });

      expect((await cobros(tokenAdmin, { desde: '10/12/2026' })).status).toBe(400);
      expect((await cobros(tokenAdmin, { desde: '2026-12-11', hasta: '2026-12-10' })).status).toBe(400);
      for (const token of [tokenRep1, tokenMesero, tokenCocinero, tokenAna]) {
        expect((await cobros(token)).status).toBe(403);
      }

      // Otra sucursal no ve estos cobros (RN-21).
      const cajeroOtra = await crearEmpleado('cajero', {
        restaurante_id: otraSucursal.restaurante_id,
        sucursal_id: otraSucursal.id
      });
      expect((await cobros(await login(cajeroOtra))).body.data.repartidores).toEqual([]);
    });

    it('PUT /pedidos/:id: rechaza cambio de modalidad, en camino y entregado (409), permite entrega_sin_codigo solo pagado desde en camino, y solo admin cancela en camino', async () => {
      // No cambia modalidad desde ni hacia domicilio (400).
      expect(
        (await api().put(`/api/v1/pedidos/${pedido.id}`).set(auth(tokenAdmin)).send({ modalidad: 'en línea' })).status
      ).toBe(400);
      const enLinea = (
        await api()
          .post('/api/v1/pedidos')
          .set(auth(tokenAna))
          .send({ modalidad: 'en línea', detalles: [{ producto_id: producto.id, cantidad: 1 }] })
      ).body.data;
      expect(
        (await api().put(`/api/v1/pedidos/${enLinea.id}`).set(auth(tokenAdmin)).send({ modalidad: 'domicilio' })).status
      ).toBe(400);

      // PUT /pedidos/:id rechaza en camino y entregado con 409.
      expect(
        (await api().put(`/api/v1/pedidos/${pedido.id}`).set(auth(tokenAdmin)).send({ estado: 'en camino' })).status
      ).toBe(409);
      expect(
        (
          await api()
            .put(`/api/v1/pedidos/${pedido.id}`)
            .set(auth(tokenAdmin))
            .send({ estado: 'entregado', codigo_retiro: codigo })
        ).status
      ).toBe(409);

      // Tomar y marcar en camino.
      await api().post(`/api/v1/entregas/${pedido.id}/tomar`).set(auth(tokenRep1));
      await api().post(`/api/v1/entregas/${pedido.id}/en-camino`).set(auth(tokenRep1));

      // Cancelar en camino: cajero 403; admin sí puede (probaremos en otro pedido para no cerrar este).
      expect(
        (await api().put(`/api/v1/pedidos/${pedido.id}`).set(auth(tokenCajero)).send({ estado: 'cancelado' })).status
      ).toBe(403);

      // entrega_sin_codigo en domicilio: exige bloqueado y pagado.
      await Pedido.update({ intentos_codigo: 5 }, { where: { id: pedido.id } });
      const sinPago = await api()
        .put(`/api/v1/pedidos/${pedido.id}`)
        .set(auth(tokenAdmin))
        .send({ estado: 'entregado', entrega_sin_codigo: true });
      expect(sinPago.status).toBe(409);
      expect(sinPago.body.codigo).toBe('cobro_requerido');

      await Pago.create({
        pedido_id: pedido.id,
        fecha: new Date(),
        valor: 8.5,
        metodo_pago: 'tarjeta',
        estado: 'aprobado'
      });
      const conPago = await api()
        .put(`/api/v1/pedidos/${pedido.id}`)
        .set(auth(tokenAdmin))
        .send({ estado: 'entregado', entrega_sin_codigo: true });
      expect(conPago.status).toBe(200);
      expect(conPago.body.data.estado).toBe('entregado');

      // Admin cancela un pedido en camino: devuelve stock y reembolsa pago (incluyendo envío).
      const pedCancel = (await pedirDomicilio(dir.id, { cantidad: 2 })).body.data;
      await pasarAListo(pedCancel.id);
      await Pago.create({
        pedido_id: pedCancel.id,
        fecha: new Date(),
        valor: 8.5,
        metodo_pago: 'tarjeta',
        estado: 'aprobado'
      });
      await api().post(`/api/v1/entregas/${pedCancel.id}/tomar`).set(auth(tokenRep1));
      await api().post(`/api/v1/entregas/${pedCancel.id}/en-camino`).set(auth(tokenRep1));
      const stockAntes = (await Producto.findByPk(producto.id)).cantidad_disponible;

      const cancelado = await api()
        .put(`/api/v1/pedidos/${pedCancel.id}`)
        .set(auth(tokenAdmin))
        .send({ estado: 'cancelado' });
      expect(cancelado.status).toBe(200);
      expect((await Producto.findByPk(producto.id)).cantidad_disponible).toBe(stockAntes + 2);
      expect((await Pago.findOne({ where: { pedido_id: pedCancel.id } })).estado).toBe('reembolsado');
    });

    it('PUT /entregas/:id/repartidor: admin reasigna en listo/en camino y libera solo en listo', async () => {
      await api().post(`/api/v1/entregas/${pedido.id}/tomar`).set(auth(tokenRep1));

      // Liberar en listo → 200.
      const liberar = await api()
        .put(`/api/v1/entregas/${pedido.id}/repartidor`)
        .set(auth(tokenAdmin))
        .send({ repartidor_id: null });
      expect(liberar.status).toBe(200);
      expect(liberar.body.data.repartidor_id).toBeNull();

      // No acepta no-repartidor ni repartidor de otra sucursal.
      expect(
        (await api().put(`/api/v1/entregas/${pedido.id}/repartidor`).set(auth(tokenAdmin)).send({ repartidor_id: mesero.id })).status
      ).toBe(400);
      expect(
        (await api().put(`/api/v1/entregas/${pedido.id}/repartidor`).set(auth(tokenAdmin)).send({ repartidor_id: repOtra.id })).status
      ).toBe(400);

      // Asignar a rep1 en listo, pasar a en camino, intentar liberar (400), reasignar a rep2 (200).
      const asignar = await api()
        .put(`/api/v1/entregas/${pedido.id}/repartidor`)
        .set(auth(tokenAdmin))
        .send({ repartidor_id: rep1.id });
      expect(asignar.status).toBe(200);
      expect(asignar.body.data).not.toHaveProperty('direccion_entrega');

      await api().post(`/api/v1/entregas/${pedido.id}/en-camino`).set(auth(tokenRep1));
      expect(
        (await api().put(`/api/v1/entregas/${pedido.id}/repartidor`).set(auth(tokenAdmin)).send({ repartidor_id: null })).status
      ).toBe(400);

      const reasignar = await api()
        .put(`/api/v1/entregas/${pedido.id}/repartidor`)
        .set(auth(tokenAdmin))
        .send({ repartidor_id: rep2.id });
      expect(reasignar.status).toBe(200);
      expect(reasignar.body.data.repartidor_id).toBe(rep2.id);
    });
  });

  describe('RN-93: privacidad de la dirección y teléfono para cada rol', () => {
    it('solo el cliente dueño y el repartidor asignado (en listo/en camino) ven la dirección y teléfono', async () => {
      await activarEnvio();
      const dir = (await crearDir(DIR_CERCA)).body.data;
      const ped = (await pedirDomicilio(dir.id, { cantidad: 2 })).body.data;
      await pasarAListo(ped.id);
      const pago = await Pago.create({
        pedido_id: ped.id,
        fecha: new Date(),
        valor: 8.5,
        metodo_pago: 'tarjeta',
        estado: 'aprobado'
      });

      // 1. Cliente dueño SÍ ve dirección y dirección_id.
      const vistaAna = await api().get(`/api/v1/pedidos/${ped.id}`).set(auth(tokenAna));
      expect(vistaAna.body.data.direccion_entrega).toMatchObject({ calle: DIR_CERCA.calle });
      expect(vistaAna.body.data.direccion_id).toBe(dir.id);
      expect(vistaAna.body.data.cliente.telefono).toBe('0991112223');

      // 2. Repartidor no asignado ve disponibles SIN dirección ni teléfono, pero CON distancia y costo.
      const disp = await api().get('/api/v1/entregas').set(auth(tokenRep2));
      expect(disp.status).toBe(200);
      expect(disp.body.data.disponibles).toHaveLength(1);
      expect(disp.body.data.disponibles[0]).toMatchObject({ costo_envio: 2.5, pagado: true });
      expect(disp.body.data.disponibles[0].distancia_km).toBeGreaterThan(0);
      expect(JSON.stringify(disp.body.data.disponibles)).not.toMatch(/Amazonas|0991112223|direccion_entrega|direccion_id/);

      // 3. Repartidor asignado SÍ ve dirección, nombre y teléfono en `mias` mientras listo o en camino.
      await api().post(`/api/v1/entregas/${ped.id}/tomar`).set(auth(tokenRep1));
      const mias = await api().get('/api/v1/entregas').set(auth(tokenRep1));
      expect(mias.body.data.mias).toHaveLength(1);
      expect(mias.body.data.mias[0].direccion_entrega).toMatchObject({ calle: DIR_CERCA.calle });
      expect(mias.body.data.mias[0].cliente).toMatchObject({ nombres: ana.nombres, telefono: '0991112223' });

      // 4. Ningún otro rol del personal ni admin ve dirección, direccion_id ni teléfono en /pedidos ni /pagos.
      for (const [nombre, tk] of [
        ['admin', tokenAdmin],
        ['admin_restaurante', tokenAdminRest],
        ['superadmin', tokenSuperadmin],
        ['cajero', tokenCajero],
        ['cocinero', tokenCocinero],
        ['mesero', tokenMesero]
      ]) {
        const listaPed = await api().get('/api/v1/pedidos').set(auth(tk));
        expect(listaPed.status, nombre).toBe(200);
        const fila = listaPed.body.data.find((p) => p.id === ped.id);
        expect(fila, nombre).toMatchObject({ costo_envio: 2.5 });
        expect(fila.distancia_km, nombre).toBeGreaterThan(0);
        expect(JSON.stringify(listaPed.body), nombre).not.toMatch(/Amazonas|0991112223|direccion_entrega|direccion_id/);

        const unoPed = await api().get(`/api/v1/pedidos/${ped.id}`).set(auth(tk));
        expect(unoPed.status, nombre).toBe(200);
        expect(JSON.stringify(unoPed.body), nombre).not.toMatch(/Amazonas|0991112223|direccion_entrega|direccion_id/);
      }

      for (const [nombre, tk] of [
        ['admin', tokenAdmin],
        ['cajero', tokenCajero]
      ]) {
        const pagosRes = await api().get('/api/v1/pagos').set(auth(tk));
        expect(JSON.stringify(pagosRes.body), nombre).not.toMatch(/Amazonas|0991112223|direccion_entrega|direccion_id/);
        const pagoUno = await api().get(`/api/v1/pagos/${pago.id}`).set(auth(tk));
        expect(JSON.stringify(pagoUno.body), nombre).not.toMatch(/Amazonas|0991112223|direccion_entrega|direccion_id/);
      }

      const stats = await api().get('/api/v1/pedidos/stats').set(auth(tokenAdmin));
      expect(stats.status).toBe(200);
      expect(stats.body.data.modalityDistribution.domicilio).toBe(1);
      expect(JSON.stringify(stats.body)).not.toMatch(/Amazonas|0991112223|direccion_entrega/);
    });
  });

  describe('Permisos del repartidor y aislamiento entre sucursales', () => {
    it('repartidor no ve /pedidos ni /pagos, sí su perfil, /restaurantes/mio/estado y /dispositivos', async () => {
      await activarEnvio();
      const dir = (await crearDir(DIR_CERCA)).body.data;
      const ped = (await pedirDomicilio(dir.id)).body.data;
      const pago = await Pago.create({
        pedido_id: ped.id,
        fecha: new Date(),
        valor: 8.5,
        metodo_pago: 'efectivo',
        estado: 'aprobado'
      });

      // Prohibidos (403).
      for (const req of [
        api().get('/api/v1/pedidos').set(auth(tokenRep1)),
        api().get(`/api/v1/pedidos/${ped.id}`).set(auth(tokenRep1)),
        api().post('/api/v1/pedidos').set(auth(tokenRep1)).send({}),
        api().put(`/api/v1/pedidos/${ped.id}`).set(auth(tokenRep1)).send({}),
        api().get('/api/v1/pedidos/stats').set(auth(tokenRep1)),
        api().get('/api/v1/pagos').set(auth(tokenRep1)),
        api().get(`/api/v1/pagos/${pago.id}`).set(auth(tokenRep1)),
        api().get(`/api/v1/pagos/pedido/${ped.id}`).set(auth(tokenRep1)),
        api().get(`/api/v1/empleados/${rep2.id}`).set(auth(tokenRep1))
      ]) {
        expect((await req).status).toBe(403);
      }

      // Permitidos (200).
      expect((await api().get(`/api/v1/empleados/${rep1.id}`).set(auth(tokenRep1))).status).toBe(200);
      expect(
        (await api().put(`/api/v1/empleados/${rep1.id}`).set(auth(tokenRep1)).send({ telefono: '0990001112' })).status
      ).toBe(200);
      expect((await api().get('/api/v1/restaurantes/mio/estado').set(auth(tokenRep1))).status).toBe(200);
      expect(
        (
          await api()
            .put('/api/v1/dispositivos')
            .set(auth(tokenRep1))
            .send({ token: 'fcm-rep1', plataforma: 'android' })
        ).status
      ).toBe(200);
      expect(
        (await api().delete('/api/v1/dispositivos').set(auth(tokenRep1)).send({ token: 'fcm-rep1' })).status
      ).toBe(200);

      // Admin puede crear un repartidor con las reglas actuales (RN-24).
      const creado = await api().post('/api/v1/empleados').set(auth(tokenAdmin)).send({
        identificacion: '0955555555',
        nombres: 'Carlos',
        apellidos: 'Rutas',
        correo_electronico: 'carlos.rutas@prueba.test',
        cargo: 'repartidor',
        contrasenia: PASSWORD
      });
      expect(creado.status).toBe(201);
      expect(creado.body.data.sucursal_id).toBe(sucursal.id);
    });

    it('aislamiento entre sucursales: repartidor y admin de otra sucursal reciben 404', async () => {
      await activarEnvio(sucursal);
      const dir = (await crearDir(DIR_CERCA)).body.data;
      const ped = (await pedirDomicilio(dir.id)).body.data;
      await pasarAListo(ped.id);

      // Repartidor de otra sucursal no lo ve ni puede operarlo (404).
      const listaOtra = await api().get('/api/v1/entregas').set(auth(tokenRepOtra));
      expect(listaOtra.body.data).toEqual({ disponibles: [], mias: [] });
      expect((await api().post(`/api/v1/entregas/${ped.id}/tomar`).set(auth(tokenRepOtra))).status).toBe(404);
      expect((await api().post(`/api/v1/entregas/${ped.id}/en-camino`).set(auth(tokenRepOtra))).status).toBe(404);
      expect(
        (await api().post(`/api/v1/entregas/${ped.id}/entregar`).set(auth(tokenRepOtra)).send({ codigo_retiro: ped.codigo_retiro })).status
      ).toBe(404);

      // Admin de otra sucursal no puede reasignarlo (404).
      const adminOtra = await crearEmpleado('admin', {
        restaurante_id: otraSucursal.restaurante_id,
        sucursal_id: otraSucursal.id
      });
      const tokenAdminOtra = await login(adminOtra);
      expect(
        (
          await api()
            .put(`/api/v1/entregas/${ped.id}/repartidor`)
            .set(auth(tokenAdminOtra))
            .send({ repartidor_id: repOtra.id })
        ).status
      ).toBe(404);
    });
  });

  describe('Cuenta (LOPDP) y textos legales', () => {
    it('mis-datos incluye direcciones, en camino bloquea eliminar cuenta y eliminar borra direcciones y direccion_entrega', async () => {
      await activarEnvio();
      const dir = (await crearDir(DIR_CERCA)).body.data;
      const ped = (await pedirDomicilio(dir.id)).body.data;
      await pasarAListo(ped.id);
      await api().post(`/api/v1/entregas/${ped.id}/tomar`).set(auth(tokenRep1));
      await api().post(`/api/v1/entregas/${ped.id}/en-camino`).set(auth(tokenRep1));

      // mis-datos incluye las direcciones guardadas.
      const misDatos = await api().get('/api/v1/privacidad/mis-datos').set(auth(tokenAna));
      expect(misDatos.status).toBe(200);
      expect(misDatos.body.data.direcciones).toHaveLength(1);
      expect(misDatos.body.data.direcciones[0]).toMatchObject({ alias: DIR_CERCA.alias, calle: DIR_CERCA.calle });

      // Con pedido en camino no se puede eliminar la cuenta.
      const bloqueada = await api()
        .delete('/api/v1/privacidad/mi-cuenta')
        .set(auth(tokenAna))
        .send({ contrasenia: PASSWORD });
      expect(bloqueada.status).toBe(400);
      expect(bloqueada.body.message).toContain('pedidos en curso');

      // Al entregarse, ya puede eliminar: borra DireccionesCliente y pone en null direccion_entrega del pedido.
      await api()
        .post(`/api/v1/entregas/${ped.id}/entregar`)
        .set(auth(tokenRep1))
        .send({ codigo_retiro: ped.codigo_retiro, cobro_efectivo: true });

      const eliminada = await api()
        .delete('/api/v1/privacidad/mi-cuenta')
        .set(auth(tokenAna))
        .send({ contrasenia: PASSWORD });
      expect(eliminada.status).toBe(200);
      expect(await DireccionCliente.count({ where: { cliente_id: ana.id } })).toBe(0);
      const pedFinal = await Pedido.findByPk(ped.id);
      expect(pedFinal.direccion_entrega).toBeNull();
      expect(pedFinal.direccion_id).toBeNull();
      expect((await Cliente.findByPk(ana.id)).eliminado_en).toBeInstanceOf(Date);
    });

    it('los documentos legales tienen VERSION_LEGAL 2026-12-29 y documentan direcciones y traslado del restaurante', async () => {
      expect(VERSION_LEGAL).toBe('2026-12-29');
      const legal = await api().get('/api/v1/legal');
      expect(legal.body.data.version).toBe('2026-12-29');

      const terminos = (await api().get('/api/v1/legal/terminos')).body.data.secciones
        .flatMap((s) => s.parrafos)
        .join('\n');
      expect(terminos).toContain('propios repartidores');
      expect(terminos).toContain('traslado');

      const privacidad = (await api().get('/api/v1/legal/privacidad')).body.data.secciones
        .flatMap((s) => s.parrafos)
        .join('\n');
      expect(privacidad).toContain('Direcciones de entrega');
      expect(privacidad).toContain('art. 7');
      expect(privacidad).toContain('repartidor asignado');
    });
  });
});
