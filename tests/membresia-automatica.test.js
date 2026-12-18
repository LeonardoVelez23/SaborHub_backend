import { beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/config/env.js';
import { Restaurante } from '../src/models/index.js';
import { ahoraLocal } from '../src/utils/reloj.js';
import { api, auth, crearEmpleado, crearSucursal, limpiarBase, login } from './helpers.js';

const sumarDias = (fecha, n) => new Date(Date.parse(`${fecha}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('POST /tareas/membresias (suspensión automática)', () => {
  let hoy;
  const llamar = (secreto) => {
    const r = api().post('/api/v1/tareas/membresias');
    return secreto ? r.set('x-cron-secret', secreto) : r;
  };

  beforeEach(async () => {
    await limpiarBase();
    hoy = ahoraLocal().fecha;
    config.cronSecret = 'secreto-de-prueba';
  });

  it('503 sin CRON_SECRET y 401 con secreto ausente o incorrecto', async () => {
    config.cronSecret = '';
    const sin = await llamar('x');
    expect(sin.status).toBe(503);
    expect(sin.body).toMatchObject({ success: false, codigo: 'cron_no_configurado' });
    config.cronSecret = 'secreto-de-prueba';
    expect((await llamar()).status).toBe(401);
    expect((await llamar('otro')).status).toBe(401);
  });

  it('suspende solo los vencidos fuera de gracia, una sola vez, y renovar reactiva', async () => {
    const vencido = await crearSucursal({ nueva: true });
    const enGracia = await crearSucursal({ nueva: true });
    const sinFecha = await crearSucursal({ nueva: true });
    const vigente = await crearSucursal({ nueva: true });
    const manual = await crearSucursal({ nueva: true });
    const g = config.membresiaDiasGracia;
    await Restaurante.update({ membresia_vence_en: sumarDias(hoy, -(g + 1)) }, { where: { id: vencido.restaurante_id } });
    await Restaurante.update({ membresia_vence_en: sumarDias(hoy, -g) }, { where: { id: enGracia.restaurante_id } });
    await Restaurante.update({ membresia_vence_en: sumarDias(hoy, 10) }, { where: { id: vigente.restaurante_id } });
    await Restaurante.update(
      { estado: 'suspendido', suspension_origen: 'manual', motivo_suspension: 'x', membresia_vence_en: sumarDias(hoy, -30) },
      { where: { id: manual.restaurante_id } }
    );

    const res = await llamar('secreto-de-prueba');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { suspendidos: 1 } });
    expect((await llamar('secreto-de-prueba')).body.data).toEqual({ suspendidos: 0 });

    const de = async (s) => (await Restaurante.findByPk(s.restaurante_id)).toJSON();
    expect(await de(vencido)).toMatchObject({ estado: 'suspendido', motivo_suspension: 'Membresía vencida', suspension_origen: 'membresia' });
    expect((await de(vencido)).suspendido_en).not.toBeNull();
    expect((await de(enGracia)).estado).toBe('activo');
    expect((await de(sinFecha)).estado).toBe('activo');
    expect((await de(vigente)).estado).toBe('activo');
    expect(await de(manual)).toMatchObject({ estado: 'suspendido', suspension_origen: 'manual' });

    const superadmin = await login(await crearEmpleado('superadmin', { restaurante_id: null, sucursal_id: null }));
    const lista = await api().get('/api/v1/restaurantes').set(auth(superadmin));
    expect(lista.body.data.find((r) => r.id === vencido.restaurante_id).suspension_origen).toBe('membresia');

    // Renovar reactiva el automático y no el manual.
    const renovar = (id) => api().post(`/api/v1/restaurantes/${id}/membresia/renovar`).set(auth(superadmin)).send({ meses: 1 });
    expect((await renovar(vencido.restaurante_id)).body.data).toMatchObject({ estado: 'activo', suspension_origen: null, motivo_suspension: null });
    expect((await renovar(manual.restaurante_id)).body.data).toMatchObject({ estado: 'suspendido', suspension_origen: 'manual' });
  });
});
