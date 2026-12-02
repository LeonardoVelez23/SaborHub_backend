import { beforeEach, describe, expect, it } from 'vitest';
import { api, auth, crearCliente, crearProducto, crearSucursal, limpiarBase, login } from './helpers.js';

/** Caché HTTP: ETag + no-cache en lo público, no-store en lo personal. */
describe('Caché HTTP de la API', () => {
  beforeEach(limpiarBase);

  const publicas = async () => {
    const sucursal = await crearSucursal();
    const producto = await crearProducto({ sucursal_id: sucursal.id });
    return [
      '/api/v1/legal',
      '/api/v1/legal/terminos',
      '/api/v1/sucursales',
      `/api/v1/sucursales/${sucursal.id}`,
      `/api/v1/categorias?sucursal_id=${sucursal.id}`,
      `/api/v1/categorias/${producto.categoria_id}`,
      `/api/v1/productos?sucursal_id=${sucursal.id}`,
      `/api/v1/productos/${producto.id}`
    ];
  };

  it('los GET públicos llevan ETag y no-cache, y responden 304 sin cuerpo si no cambiaron', async () => {
    for (const ruta of await publicas()) {
      const primera = await api().get(ruta);
      expect(primera.status, ruta).toBe(200);
      expect(primera.headers['cache-control'], ruta).toBe('no-cache');
      expect(primera.headers.etag, ruta).toBeTruthy();

      const segunda = await api().get(ruta).set('If-None-Match', primera.headers.etag);
      expect(segunda.status, ruta).toBe(304);
      expect(segunda.text, ruta).toBe('');
    }
  });

  it('si el catálogo cambia, el ETag cambia y vuelve el 200 con los datos nuevos', async () => {
    const producto = await crearProducto();
    const ruta = `/api/v1/productos?sucursal_id=${producto.sucursal_id}`;
    const antes = await api().get(ruta);

    await producto.update({ precio: 9.75 });
    const despues = await api().get(ruta).set('If-None-Match', antes.headers.etag);

    expect(despues.status).toBe(200);
    expect(despues.headers.etag).not.toBe(antes.headers.etag);
  });

  it('lo personal y de gestión lleva no-store', async () => {
    const cliente = await crearCliente();
    const token = await login(cliente);

    const perfil = await api().get('/api/v1/perfil').set(auth(token));
    expect(perfil.headers['cache-control']).toBe('no-store');

    const pedidos = await api().get('/api/v1/pedidos').set(auth(token));
    expect(pedidos.headers['cache-control']).toBe('no-store');

    const ingreso = await api().post('/api/v1/auth/login').send({ email: 'nadie@prueba.test', password: 'x' });
    expect(ingreso.headers['cache-control']).toBe('no-store');

    const gestion = await api().get('/api/v1/sucursales/gestion');
    expect(gestion.headers['cache-control']).toBe('no-store');
  });
});
