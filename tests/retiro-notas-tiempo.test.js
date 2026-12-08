import { beforeEach, describe, expect, it } from 'vitest';
import { DetallePedido, Pedido, Sucursal } from '../src/models/index.js';
import { ahoraLocal } from '../src/utils/reloj.js';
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

const en = (minutos) => new Date(Date.now() + minutos * 60_000).toISOString();

describe('Hora de retiro, notas por producto y tiempo estimado', () => {
  let ana, tokenAna, admin, tokenAdmin, producto, otro;

  const pedir = (detalles, extra = {}, token = tokenAna) =>
    api().post('/api/v1/pedidos').set(auth(token)).send({ modalidad: 'en línea', detalles, ...extra });
  const mios = (token = tokenAna) => api().get('/api/v1/pedidos/mios').set(auth(token));
  const avanzar = (id, estado) =>
    api().put(`/api/v1/pedidos/${id}`).set(auth(tokenAdmin)).send({ estado, empleado_id: admin.id });

  beforeEach(async () => {
    await limpiarBase();
    ana = await crearCliente();
    await afiliar(ana);
    admin = await crearEmpleado('admin');
    [tokenAna, tokenAdmin] = await Promise.all([login(ana), login(admin)]);
    producto = await crearProducto({ cantidad_disponible: 100 });
    otro = await crearProducto({ cantidad_disponible: 100, sucursal_id: producto.sucursal_id });
  });

  describe('hora de retiro', () => {
    it('sin hora_retiro queda en null (lo antes posible)', async () => {
      const res = await pedir([{ producto_id: producto.id, cantidad: 1 }]);
      expect(res.status).toBe(201);
      expect(res.body.data.hora_retiro).toBeNull();
    });

    it('con hora válida la guarda y la devuelve en pedido, listado y mios', async () => {
      const hora = en(60);
      const res = await pedir([{ producto_id: producto.id, cantidad: 1 }], { hora_retiro: hora });
      expect(res.status).toBe(201);
      expect(new Date(res.body.data.hora_retiro).toISOString()).toBe(new Date(hora).toISOString());

      const lista = await api().get('/api/v1/pedidos').set(auth(tokenAdmin));
      expect(new Date(lista.body.data[0].hora_retiro).toISOString()).toBe(new Date(hora).toISOString());
      const propio = (await mios()).body.data[0];
      expect(new Date(propio.hora_retiro).toISOString()).toBe(new Date(hora).toISOString());
    });

    it('rechaza menos de 15 minutos, más de 24 horas y formato inválido; no descuenta stock', async () => {
      for (const hora of [en(5), en(25 * 60), 'pronto']) {
        const res = await pedir([{ producto_id: producto.id, cantidad: 1 }], { hora_retiro: hora });
        expect(res.status, hora).toBe(400);
      }
      await producto.reload();
      expect(producto.cantidad_disponible).toBe(100);
    });

    it('en presencial: null se ignora y con valor es 400', async () => {
      const ok = await pedir([{ producto_id: producto.id, cantidad: 1 }], { modalidad: 'presencial', cliente_id: ana.id, hora_retiro: null }, tokenAdmin);
      expect(ok.status).toBe(201);
      expect(ok.body.data.hora_retiro).toBeNull();
      const mal = await pedir([{ producto_id: producto.id, cantidad: 1 }], { modalidad: 'presencial', cliente_id: ana.id, hora_retiro: en(60) }, tokenAdmin);
      expect(mal.status).toBe(400);
      expect(mal.body.message).toMatch(/en línea/);
    });

    it('con horario: dentro de un tramo abierto pasa; fuera, 400', async () => {
      const retiro = new Date(Date.now() + 2 * 3600_000);
      const { fecha, hora } = ahoraLocal(retiro);
      const dia = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'][
        new Date(`${fecha}T12:00:00Z`).getUTCDay()
      ];
      const hhmm = hora.slice(0, 5);
      // Tramo de 1 hora que contiene el retiro (si cae en la última hora del día, se corre antes).
      const inicio = hhmm >= '23:00' ? '22:00' : hhmm;
      const fin = hhmm >= '23:00' ? '23:59' : `${String(Number(hhmm.slice(0, 2)) + 1).padStart(2, '0')}:${hhmm.slice(3)}`;
      await Sucursal.update({ horario: { [dia]: [[inicio, fin]] } }, { where: { id: producto.sucursal_id } });

      // Ahora (2 h antes) está cerrada; programado para dentro del tramo, se acepta.
      const dentro = await pedir([{ producto_id: producto.id, cantidad: 1 }], { hora_retiro: retiro.toISOString() });
      expect(dentro.status).toBe(201);

      const fuera = await pedir([{ producto_id: producto.id, cantidad: 1 }], { hora_retiro: en(3 * 60 + 30) });
      expect(fuera.status).toBe(400);
      expect(fuera.body.message).toMatch(/no atiende a la hora de retiro/);
    });

    it('«lo antes posible» sigue rechazándose con la sucursal cerrada', async () => {
      await Sucursal.update({ horario: { domingo: [], lunes: [], martes: [], miercoles: [], jueves: [], viernes: [], sabado: [] } }, { where: { id: producto.sucursal_id } });
      const res = await pedir([{ producto_id: producto.id, cantidad: 1 }]);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/fuera de su horario/);
    });
  });

  describe('cola del personal', () => {
    it('GET /pedidos del personal va por hora de retiro (o creación) ascendente', async () => {
      const tarde = await pedir([{ producto_id: producto.id, cantidad: 1 }], { hora_retiro: en(120) });
      const ya = await pedir([{ producto_id: producto.id, cantidad: 1 }]);
      const pronto = await pedir([{ producto_id: producto.id, cantidad: 1 }], { hora_retiro: en(30) });

      const ids = (await api().get('/api/v1/pedidos').set(auth(tokenAdmin))).body.data.map((p) => p.id);
      expect(ids).toEqual([ya.body.data.id, pronto.body.data.id, tarde.body.data.id]);
    });
  });

  describe('notas por producto', () => {
    it('guarda la nota recortada, vacía → null, sin escapar HTML', async () => {
      const res = await pedir([
        { producto_id: producto.id, cantidad: 1, nota: '  sin <cebolla> & ají  ' },
        { producto_id: otro.id, cantidad: 1, nota: '   ' }
      ]);
      expect(res.status).toBe(201);
      const porProducto = Object.fromEntries(res.body.data.detalles.map((d) => [d.producto_id, d.nota]));
      expect(porProducto).toEqual({ [producto.id]: 'sin <cebolla> & ají', [otro.id]: null });
      expect((await mios()).body.data[0].detalles.map((d) => d.nota).sort()).toEqual([null, 'sin <cebolla> & ají']);
    });

    it('más de 140 caracteres es 400', async () => {
      const res = await pedir([{ producto_id: producto.id, cantidad: 1, nota: 'x'.repeat(141) }]);
      expect(res.status).toBe(400);
    });

    it('agrupa solo con la misma nota; notas distintas son detalles separados y el stock va por producto', async () => {
      const res = await pedir([
        { producto_id: producto.id, cantidad: 1, nota: 'sin sal' },
        { producto_id: producto.id, cantidad: 2, nota: 'sin sal' },
        { producto_id: producto.id, cantidad: 1, nota: 'bien cocido' },
        { producto_id: producto.id, cantidad: 1 }
      ]);
      expect(res.status).toBe(201);
      const filas = res.body.data.detalles
        .map((d) => [d.nota, d.cantidad, d.subtotal])
        .sort((a, b) => String(a[0] ?? '').localeCompare(String(b[0] ?? '')));
      expect(filas).toEqual([
        [null, 1, 2.5],
        ['bien cocido', 1, 2.5],
        ['sin sal', 3, 7.5]
      ]);
      expect(res.body.data.valor_total).toBe(12.5);
      await producto.reload();
      expect(producto.cantidad_disponible).toBe(95);
    });

    it('el tope de 50 por producto cuenta el total aunque las notas difieran', async () => {
      const res = await pedir([
        { producto_id: producto.id, cantidad: 30, nota: 'a' },
        { producto_id: producto.id, cantidad: 30, nota: 'b' }
      ]);
      expect(res.status).toBe(400);
    });

    it('cancelar devuelve el stock de todas las líneas', async () => {
      const res = await pedir([
        { producto_id: producto.id, cantidad: 2, nota: 'a' },
        { producto_id: producto.id, cantidad: 3, nota: 'b' }
      ]);
      await avanzar(res.body.data.id, 'cancelado');
      await producto.reload();
      expect(producto.cantidad_disponible).toBe(100);
    });

    it('carrito: guarda y devuelve la nota (un renglón por producto)', async () => {
      const put = await api()
        .put('/api/v1/carrito')
        .set(auth(tokenAna))
        .send({ items: [{ producto_id: producto.id, cantidad: 2, nota: ' sin hielo ' }, { producto_id: otro.id, cantidad: 1 }] });
      expect(put.status).toBe(200);
      const items = (await api().get('/api/v1/carrito').set(auth(tokenAna))).body.data.items;
      expect(items.map((i) => i.nota)).toEqual(['sin hielo', null]);

      const larga = await api()
        .put('/api/v1/carrito')
        .set(auth(tokenAna))
        .send({ items: [{ producto_id: producto.id, cantidad: 1, nota: 'x'.repeat(141) }] });
      expect(larga.status).toBe(400);
      const repetido = await api()
        .put('/api/v1/carrito')
        .set(auth(tokenAna))
        .send({ items: [{ producto_id: producto.id, cantidad: 1, nota: 'a' }, { producto_id: producto.id, cantidad: 1, nota: 'b' }] });
      expect(repetido.status).toBe(400);
    });

    it('crear el pedido vacía el carrito con nota; mis-datos incluye notas y hora de retiro', async () => {
      await api().put('/api/v1/carrito').set(auth(tokenAna)).send({ items: [{ producto_id: producto.id, cantidad: 1, nota: 'para llevar' }] });
      const datosAntes = (await api().get('/api/v1/privacidad/mis-datos').set(auth(tokenAna))).body.data;
      expect(datosAntes.carrito[0].nota).toBe('para llevar');

      await pedir([{ producto_id: producto.id, cantidad: 1, nota: 'sin sal' }], { hora_retiro: en(45) });
      expect((await api().get('/api/v1/carrito').set(auth(tokenAna))).body.data.items).toEqual([]);

      const datos = (await api().get('/api/v1/privacidad/mis-datos').set(auth(tokenAna))).body.data;
      expect(datos.pedidos[0].productos[0].nota).toBe('sin sal');
      expect(datos.pedidos[0].hora_retiro).toBeTruthy();
    });
  });

  describe('listo_en y tiempo estimado', () => {
    it('listo_en se rellena una sola vez al pasar a listo', async () => {
      const { body } = await pedir([{ producto_id: producto.id, cantidad: 1 }]);
      expect((await Pedido.findByPk(body.data.id)).listo_en).toBeNull();
      await avanzar(body.data.id, 'confirmado');
      await avanzar(body.data.id, 'en preparación');
      expect((await Pedido.findByPk(body.data.id)).listo_en).toBeNull();
      await avanzar(body.data.id, 'listo');
      const primera = (await Pedido.findByPk(body.data.id)).listo_en;
      expect(primera).toBeInstanceOf(Date);
      await avanzar(body.data.id, 'entregado');
      expect((await Pedido.findByPk(body.data.id)).listo_en.getTime()).toBe(primera.getTime());
    });

    const sucursalPublica = async (id) =>
      (await api().get('/api/v1/sucursales')).body.data.find((s) => s.id === id);

    it('con menos de 3 muestras la base es 15 más 2 por pedido en cola', async () => {
      expect((await sucursalPublica(producto.sucursal_id)).tiempo_estimado_min).toBe(15);
      await pedir([{ producto_id: producto.id, cantidad: 1 }]);
      await pedir([{ producto_id: producto.id, cantidad: 1 }]);
      expect((await sucursalPublica(producto.sucursal_id)).tiempo_estimado_min).toBe(19);
      const uno = await api().get(`/api/v1/sucursales/${producto.sucursal_id}`);
      expect(uno.body.data.tiempo_estimado_min).toBe(19);
    });

    it('con 3 o más pedidos listos usa la mediana (últimos 14 días) y acota 5–90', async () => {
      const sucursalId = producto.sucursal_id;
      const crearListo = async (minutos, diasAtras = 1) => {
        const creado = new Date(Date.now() - diasAtras * 86_400_000);
        const p = await Pedido.create({
          fecha: '2026-12-01', hora: '12:00', modalidad: 'en línea', estado: 'entregado', valor_total: 1,
          cliente_id: ana.id, sucursal_id: sucursalId, listo_en: new Date(creado.getTime() + minutos * 60_000),
          createdAt: creado
        });
        await DetallePedido.create({ pedido_id: p.id, producto_id: producto.id, cantidad: 1, precio_unitario: 1, subtotal: 1 });
      };
      await crearListo(10);
      await crearListo(30);
      await crearListo(50);
      await crearListo(500, 20); // fuera de la ventana de 14 días
      expect((await sucursalPublica(sucursalId)).tiempo_estimado_min).toBe(30);

      await Pedido.update({ listo_en: null }, { where: {} });
      await crearListo(300);
      await crearListo(300);
      await crearListo(300);
      expect((await sucursalPublica(sucursalId)).tiempo_estimado_min).toBe(90);
    });

    it('lo calcula para todas las sucursales y /recomendadas lo incluye', async () => {
      const otra = await crearSucursal({ nueva: true });
      const lista = (await api().get('/api/v1/sucursales')).body.data;
      expect(lista.find((s) => s.id === otra.id).tiempo_estimado_min).toBe(15);
      expect(lista.every((s) => Number.isInteger(s.tiempo_estimado_min))).toBe(true);
      const rec = await api().get('/api/v1/sucursales/recomendadas').query({ q: 'sucursal' });
      expect(rec.status).toBe(200);
      for (const s of rec.body.data) expect(Number.isInteger(s.tiempo_estimado_min)).toBe(true);
    });

    it('el ETag de /sucursales sigue estable y cambia cuando cambia la cola', async () => {
      const antes = await api().get('/api/v1/sucursales');
      const igual = await api().get('/api/v1/sucursales').set('If-None-Match', antes.headers.etag);
      expect(igual.status).toBe(304);

      await pedir([{ producto_id: producto.id, cantidad: 1 }]);
      const despues = await api().get('/api/v1/sucursales').set('If-None-Match', antes.headers.etag);
      expect(despues.status).toBe(200);
      expect(despues.headers.etag).not.toBe(antes.headers.etag);
    });

    it('mios: listo_estimado_en antes de listo (max entre retiro y creación + estimado) y null después', async () => {
      const inmediato = (await pedir([{ producto_id: producto.id, cantidad: 1 }])).body.data;
      const programado = (await pedir([{ producto_id: producto.id, cantidad: 1 }], { hora_retiro: en(120) })).body.data;

      const lista = (await mios()).body.data;
      const a = lista.find((p) => p.id === inmediato.id);
      const b = lista.find((p) => p.id === programado.id);
      // Dos pedidos en cola: 15 + 2 × 2 = 19 minutos desde la creación.
      expect(new Date(a.listo_estimado_en).getTime() - new Date(a.createdAt).getTime()).toBe(19 * 60_000);
      expect(new Date(b.listo_estimado_en).toISOString()).toBe(new Date(b.hora_retiro).toISOString());

      await avanzar(inmediato.id, 'confirmado');
      await avanzar(inmediato.id, 'en preparación');
      await avanzar(inmediato.id, 'listo');
      const despues = (await mios()).body.data.find((p) => p.id === inmediato.id);
      expect(despues.listo_estimado_en).toBeNull();
    });
  });
});
