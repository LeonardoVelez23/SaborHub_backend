import { beforeEach, describe, expect, it } from 'vitest';
import * as modelos from '../src/models/index.js';
import { crearRestauranteRepository } from '../src/repositories/restauranteRepository.js';
import { crearRestauranteService } from '../src/services/restauranteService.js';
import { ahoraLocal } from '../src/utils/reloj.js';
import { api, auth, crearEmpleado, crearSucursal, limpiarBase, login } from './helpers.js';

const sumarDias = (fecha, n) => new Date(Date.parse(`${fecha}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Membresía de restaurantes (cobro de la plataforma). */
describe('Membresía de restaurantes', () => {
  let A, C, superadmin, adminX, adminY, hoy;
  const restaurante = (token, id) => api().get(`/api/v1/restaurantes/${id}`).set(auth(token));
  const poner = (id, fecha) => modelos.Restaurante.update({ membresia_vence_en: fecha }, { where: { id } });
  const renovar = (token, id, cuerpo) => api().post(`/api/v1/restaurantes/${id}/membresia/renovar`).set(auth(token)).send(cuerpo);

  beforeEach(async () => {
    await limpiarBase();
    hoy = ahoraLocal().fecha;
    A = await crearSucursal();
    C = await crearSucursal({ nueva: true });
    superadmin = await login(await crearEmpleado('superadmin', { restaurante_id: null, sucursal_id: null }));
    adminX = await login(await crearEmpleado('admin_restaurante', { restaurante_id: A.restaurante_id, sucursal_id: null }));
    adminY = await login(await crearEmpleado('admin_restaurante', { restaurante_id: C.restaurante_id, sucursal_id: null }));
  });

  it('estados con reloj fijo y total de sucursales', async () => {
    const servicio = crearRestauranteService({
      restaurantes: crearRestauranteRepository(modelos),
      hoy: () => '2026-12-03'
    });
    const superUsuario = { nivel: 'plataforma', rol: 'admin', restaurante_id: null, sucursal_id: null };
    await poner(A.restaurante_id, '2026-12-02');
    await poner(C.restaurante_id, '2026-12-10');
    const lista = await servicio.listar(superUsuario);
    const de = (id) => lista.find((r) => r.id === id);
    expect(de(A.restaurante_id)).toMatchObject({
      membresia_vence_en: '2026-12-02', membresia_estado: 'vencida', membresia_dias_restantes: -1, sucursales_total: 1
    });
    expect(de(C.restaurante_id)).toMatchObject({ membresia_estado: 'por_vencer', membresia_dias_restantes: 7 });
    await poner(C.restaurante_id, '2026-12-11');
    expect((await servicio.obtener(C.restaurante_id, superUsuario)).membresia_estado).toBe('al_dia');
    await poner(C.restaurante_id, null);
    expect(await servicio.obtener(C.restaurante_id, superUsuario)).toMatchObject({
      membresia_vence_en: null, membresia_estado: 'sin_fecha', membresia_dias_restantes: null
    });
  });

  it('lista, detalle, filtro y aislamiento', async () => {
    await poner(A.restaurante_id, sumarDias(hoy, -3));
    const res = await api().get('/api/v1/restaurantes').set(auth(superadmin));
    expect(res.body.data.find((r) => r.id === A.restaurante_id)).toMatchObject({
      membresia_estado: 'vencida', membresia_dias_restantes: -3, sucursales_total: 1
    });
    const filtradas = await api().get('/api/v1/restaurantes?membresia=vencida').set(auth(superadmin));
    expect(filtradas.body.data.map((r) => r.id)).toEqual([A.restaurante_id]);
    expect((await api().get('/api/v1/restaurantes?membresia=sin_fecha').set(auth(superadmin))).body.data.map((r) => r.id)).toEqual([C.restaurante_id]);
    expect((await api().get('/api/v1/restaurantes?membresia=rara').set(auth(superadmin))).status).toBe(400);

    const propio = await api().get('/api/v1/restaurantes').set(auth(adminX));
    expect(propio.body.data.map((r) => r.id)).toEqual([A.restaurante_id]);
    expect((await restaurante(adminX, C.restaurante_id)).status).toBe(404);
    expect((await restaurante(adminY, C.restaurante_id)).body.data.membresia_estado).toBe('sin_fecha');
  });

  it('PUT del vencimiento: solo superadmin, validado, admite null', async () => {
    const poner_ = (token, id, datos) => api().put(`/api/v1/restaurantes/${id}`).set(auth(token)).send(datos);
    expect((await poner_(adminX, A.restaurante_id, { membresia_vence_en: '2027-01-01' })).status).toBe(403);
    expect((await poner_(superadmin, A.restaurante_id, { membresia_vence_en: '2027-02-30' })).status).toBe(400);
    expect((await poner_(superadmin, A.restaurante_id, { membresia_vence_en: 5 })).status).toBe(400);
    const ok = await poner_(superadmin, A.restaurante_id, { membresia_vence_en: '2099-01-01' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ membresia_vence_en: '2099-01-01', membresia_estado: 'al_dia', sucursales_total: 1 });
    expect((await poner_(superadmin, A.restaurante_id, { membresia_vence_en: null })).body.data.membresia_estado).toBe('sin_fecha');
    const nuevo = await api().post('/api/v1/restaurantes').set(auth(superadmin)).send({ nombre: 'Nuevo' });
    expect(nuevo.body.data).toMatchObject({ membresia_estado: 'sin_fecha', sucursales_total: 0 });
  });

  it('renovar: desde hoy si venció, desde el vencimiento si vigente', async () => {
    await poner(A.restaurante_id, sumarDias(hoy, -40));
    const vencida = await renovar(superadmin, A.restaurante_id, {});
    expect(vencida.status).toBe(200);
    const esperado = new Date(`${hoy}T00:00:00Z`);
    esperado.setUTCMonth(esperado.getUTCMonth() + 1, 1);
    expect(vencida.body.data.membresia_vence_en.slice(0, 7)).toBe(esperado.toISOString().slice(0, 7));
    expect(vencida.body.data.membresia_estado).not.toBe('vencida');

    await poner(C.restaurante_id, '2099-01-31');
    const vigente = await renovar(superadmin, C.restaurante_id, { meses: 1 });
    expect(vigente.body.data.membresia_vence_en).toBe('2099-02-28');
    expect((await renovar(superadmin, C.restaurante_id, { meses: 12 })).body.data.membresia_vence_en).toBe('2100-02-28');
  });

  it('renovar: permisos y validación', async () => {
    expect((await renovar(adminX, A.restaurante_id, {})).status).toBe(403);
    expect((await renovar(superadmin, 999999, {})).status).toBe(404);
    for (const meses of [0, 13, 1.5, '2']) {
      expect((await renovar(superadmin, A.restaurante_id, { meses })).status).toBe(400);
    }
    expect((await modelos.Restaurante.findByPk(A.restaurante_id)).membresia_vence_en).toBeNull();
  });

  it('mio/estado trae la membresía y GET /sucursales no la expone', async () => {
    await poner(A.restaurante_id, sumarDias(hoy, 2));
    const estado = await api().get('/api/v1/restaurantes/mio/estado').set(auth(adminX));
    expect(estado.body.data).toMatchObject({ membresia_estado: 'por_vencer', membresia_dias_restantes: 2 });
    expect(estado.body.data.membresia_vence_en).toBe(sumarDias(hoy, 2));

    const publicas = await api().get('/api/v1/sucursales');
    expect(publicas.status).toBe(200);
    expect(JSON.stringify(publicas.body)).not.toContain('membresia');
  });
});
