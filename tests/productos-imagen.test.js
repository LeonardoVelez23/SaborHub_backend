import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config/env.js';
import { Categoria, Sucursal } from '../src/models/index.js';
import { api, auth, crearCliente, crearEmpleado, crearProducto, crearSucursal, limpiarBase, login } from './helpers.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(8)]);

const SUPABASE_TEST_URL = 'https://prueba.supabase.test';

/** Simula la API REST de Supabase Storage (sin red real). */
const simularStorage = () => {
  const peticiones = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opciones) => {
    peticiones.push({ url, method: opciones?.method, headers: opciones?.headers, body: opciones?.body });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  return { spy, peticiones };
};

describe('Productos: imagen_codigo e imagen_url', () => {
  let token, sucursal, categoria;
  const storageOriginal = { ...config.supabaseStorage };

  beforeEach(async () => {
    await limpiarBase();
    Object.assign(config.supabaseStorage, {
      url: SUPABASE_TEST_URL,
      serviceRoleKey: 'srk_prueba',
      bucketProductos: 'productos'
    });
    sucursal = await crearSucursal();
    token = await login(await crearEmpleado('admin'));
    categoria = await Categoria.create({ nombre: 'Platos Fuertes', sucursal_id: sucursal.id });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(config.supabaseStorage, storageOriginal);
  });

  const nuevo = (datos = {}) => ({
    codigo: 'P100',
    nombre: 'Bandeja Paisa',
    precio: 14.9,
    categoria_id: categoria.id,
    ...datos
  });

  describe('compatibilidad con imagen_codigo', () => {
    it('crea un producto con imagen_codigo y devuelve imagen_url en null', async () => {
      const res = await api()
        .post('/api/v1/productos')
        .set(auth(token))
        .send(nuevo({ imagen_codigo: 'bandeja_paisa' }));

      expect(res.status).toBe(201);
      expect(res.body.data.imagen_codigo).toBe('bandeja_paisa');
      expect(res.body.data.imagen_url).toBeNull();
    });

    it('sin imagen_codigo el producto queda con null', async () => {
      const res = await api().post('/api/v1/productos').set(auth(token)).send(nuevo());

      expect(res.status).toBe(201);
      expect(res.body.data.imagen_codigo).toBeNull();
      expect(res.body.data.imagen_url).toBeNull();
    });

    it.each(['../secreto', 'Con Espacios', 'Mayusculas', 'img.png', 'a'.repeat(61)])(
      'rechaza el código inválido %s',
      async (codigo) => {
        const res = await api()
          .post('/api/v1/productos')
          .set(auth(token))
          .send(nuevo({ imagen_codigo: codigo }));

        expect(res.status).toBe(400);
      }
    );

    it('actualiza y borra el imagen_codigo', async () => {
      const producto = await crearProducto();

      const cambio = await api()
        .put(`/api/v1/productos/${producto.id}`)
        .set(auth(token))
        .send({ imagen_codigo: 'flan_caramelo' });
      expect(cambio.status).toBe(200);
      expect(cambio.body.data.imagen_codigo).toBe('flan_caramelo');

      const borrado = await api()
        .put(`/api/v1/productos/${producto.id}`)
        .set(auth(token))
        .send({ imagen_codigo: '' });
      expect(borrado.status).toBe(200);
      expect(borrado.body.data.imagen_codigo).toBeNull();
    });

    it('el catálogo público envía imagen_codigo e imagen_url', async () => {
      await crearProducto({ imagen_codigo: 'nachos' });

      const res = await api().get('/api/v1/productos');

      expect(res.status).toBe(200);
      expect(res.body.data[0].imagen_codigo).toBe('nachos');
      expect(res.body.data[0]).toHaveProperty('imagen_url', null);
    });
  });

  describe('PUT y DELETE /api/v1/productos/:id/imagen', () => {
    it('sube una imagen, actualiza imagen_url, la expone en los GET y borra la anterior al reemplazar', async () => {
      const { peticiones } = simularStorage();
      const producto = await crearProducto({ imagen_codigo: 'bandeja_paisa' });

      const primera = await api()
        .put(`/api/v1/productos/${producto.id}/imagen`)
        .set(auth(token))
        .send({ imagen: JPEG.toString('base64'), tipo: 'image/jpeg' });

      expect(primera.status).toBe(200);
      const patronPrimera = new RegExp(
        `^${SUPABASE_TEST_URL}/storage/v1/object/public/productos/restaurante_${sucursal.restaurante_id}/sucursal_${sucursal.id}/producto_${producto.id}-\\d+\\.jpg$`
      );
      expect(primera.body.data.imagen_url).toMatch(patronPrimera);
      expect(primera.body.data.imagen_codigo).toBe('bandeja_paisa');

      const listado = await api().get('/api/v1/productos');
      expect(listado.status).toBe(200);
      expect(listado.body.data[0].imagen_url).toBe(primera.body.data.imagen_url);

      const detalle = await api().get(`/api/v1/productos/${producto.id}`);
      expect(detalle.status).toBe(200);
      expect(detalle.body.data.imagen_url).toBe(primera.body.data.imagen_url);

      // Reemplaza por una WebP: sube la nueva y borra la anterior en Storage.
      const segunda = await api()
        .put(`/api/v1/productos/${producto.id}/imagen`)
        .set(auth(token))
        .send({ imagen: WEBP.toString('base64'), tipo: 'image/webp' });

      expect(segunda.status).toBe(200);
      expect(segunda.body.data.imagen_url).toMatch(/\.webp$/);
      expect(peticiones).toHaveLength(3);
      expect(peticiones[0].method).toBe('POST');
      expect(peticiones[1].method).toBe('POST');
      expect(peticiones[2].method).toBe('DELETE');
      expect(peticiones[2].url).toBe(
        primera.body.data.imagen_url.replace('/storage/v1/object/public/', '/storage/v1/object/')
      );
    });

    it('DELETE quita la imagen del producto y la borra del almacén', async () => {
      const { peticiones } = simularStorage();
      const producto = await crearProducto();

      const subida = await api()
        .put(`/api/v1/productos/${producto.id}/imagen`)
        .set(auth(token))
        .send({ imagen: PNG.toString('base64') });
      expect(subida.status).toBe(200);

      const borrado = await api()
        .delete(`/api/v1/productos/${producto.id}/imagen`)
        .set(auth(token));

      expect(borrado.status).toBe(200);
      expect(borrado.body.data.imagen_url).toBeNull();
      expect(peticiones.at(-1).method).toBe('DELETE');

      const detalle = await api().get(`/api/v1/productos/${producto.id}`);
      expect(detalle.body.data.imagen_url).toBeNull();
    });

    it('responde 400 si el archivo no es JPEG, PNG o WebP o no coincide con tipo', async () => {
      const { spy } = simularStorage();
      const producto = await crearProducto();

      const svg = await api()
        .put(`/api/v1/productos/${producto.id}/imagen`)
        .set(auth(token))
        .send({ imagen: Buffer.from('<svg onload=alert(1)>').toString('base64') });
      expect(svg.status).toBe(400);

      const distinto = await api()
        .put(`/api/v1/productos/${producto.id}/imagen`)
        .set(auth(token))
        .send({ imagen: JPEG.toString('base64'), tipo: 'image/png' });
      expect(distinto.status).toBe(400);

      expect(spy).not.toHaveBeenCalled();
    });

    it('responde 413 si la imagen supera 1 MB tras decodificar', async () => {
      const { spy } = simularStorage();
      const producto = await crearProducto();
      const grande = Buffer.concat([JPEG, Buffer.alloc(1024 * 1024 + 10)]);

      const res = await api()
        .put(`/api/v1/productos/${producto.id}/imagen`)
        .set(auth(token))
        .send({ imagen: grande.toString('base64') });

      expect(res.status).toBe(413);
      expect(spy).not.toHaveBeenCalled();
    });

    it('responde 503 si Supabase Storage no está configurado', async () => {
      config.supabaseStorage.url = '';
      config.supabaseStorage.serviceRoleKey = '';
      const producto = await crearProducto();

      const res = await api()
        .put(`/api/v1/productos/${producto.id}/imagen`)
        .set(auth(token))
        .send({ imagen: JPEG.toString('base64') });

      expect(res.status).toBe(503);
      expect(res.body.message).toMatch(/no está configurado/i);
    });

    it('verifica roles y aislamiento por sucursal', async () => {
      simularStorage();
      const producto = await crearProducto();
      const tokenCliente = await login(await crearCliente());
      const tokenMesero = await login(await crearEmpleado('mesero'));
      const tokenCajero = await login(await crearEmpleado('cajero'));

      expect((await api().put(`/api/v1/productos/${producto.id}/imagen`).send({ imagen: JPEG.toString('base64') })).status).toBe(401);
      expect(
        (await api().put(`/api/v1/productos/${producto.id}/imagen`).set(auth(tokenCliente)).send({ imagen: JPEG.toString('base64') })).status
      ).toBe(403);
      expect(
        (await api().put(`/api/v1/productos/${producto.id}/imagen`).set(auth(tokenMesero)).send({ imagen: JPEG.toString('base64') })).status
      ).toBe(403);
      expect((await api().delete(`/api/v1/productos/${producto.id}/imagen`).set(auth(tokenMesero))).status).toBe(403);

      // Cajero de la misma sucursal sí puede subir y quitar la foto.
      expect(
        (await api().put(`/api/v1/productos/${producto.id}/imagen`).set(auth(tokenCajero)).send({ imagen: JPEG.toString('base64') })).status
      ).toBe(200);

      // Producto de otra sucursal → 404 para el cajero de esta sucursal.
      const otraSucursal = await Sucursal.create({
        restaurante_id: sucursal.restaurante_id,
        nombre: 'Sucursal B',
        direccion: 'Otra calle'
      });
      const productoAjeno = await crearProducto({ sucursal_id: otraSucursal.id });

      expect(
        (await api().put(`/api/v1/productos/${productoAjeno.id}/imagen`).set(auth(tokenCajero)).send({ imagen: JPEG.toString('base64') })).status
      ).toBe(404);
      expect((await api().delete(`/api/v1/productos/${productoAjeno.id}/imagen`).set(auth(tokenCajero))).status).toBe(404);
    });
  });
});
