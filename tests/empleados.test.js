import { beforeEach, describe, expect, it } from 'vitest';
import { Empleado } from '../src/models/index.js';
import { api, auth, crearEmpleado, limpiarBase, login } from './helpers.js';

describe('Empleados: escalada de privilegios', () => {
  let admin, mesero, otroMesero, tokenMesero;

  beforeEach(async () => {
    await limpiarBase();
    admin = await crearEmpleado('admin');
    mesero = await crearEmpleado('mesero', { turno_trabajo: 'mañana' });
    otroMesero = await crearEmpleado('mesero');
    tokenMesero = await login(mesero);
  });

  it('un mesero no puede cambiarse el cargo a admin', async () => {
    const res = await api()
      .put(`/api/v1/empleados/${mesero.id}`)
      .set(auth(tokenMesero))
      .send({ cargo: 'admin' });

    expect(res.status).toBe(403);
    await mesero.reload();
    expect(mesero.cargo).toBe('mesero');
  });

  it('un mesero no puede cambiarse el turno', async () => {
    const res = await api()
      .put(`/api/v1/empleados/${mesero.id}`)
      .set(auth(tokenMesero))
      .send({ turno_trabajo: 'noche' });

    expect(res.status).toBe(403);
  });

  it('un mesero sí puede editar sus datos aunque reenvíe su mismo cargo', async () => {
    const res = await api()
      .put(`/api/v1/empleados/${mesero.id}`)
      .set(auth(tokenMesero))
      .send({ nombres: 'Nuevo', cargo: 'mesero', turno_trabajo: 'mañana' });

    expect(res.status).toBe(200);
    expect(res.body.data.nombres).toBe('Nuevo');
  });

  it('el admin sí puede cambiar el cargo de un empleado', async () => {
    const res = await api()
      .put(`/api/v1/empleados/${mesero.id}`)
      .set(auth(await login(admin)))
      .send({ cargo: 'cajero' });

    expect(res.status).toBe(200);
    expect((await Empleado.findByPk(mesero.id)).cargo).toBe('cajero');
  });

  it('un mesero no puede ver el perfil de otro empleado', async () => {
    const res = await api().get(`/api/v1/empleados/${otroMesero.id}`).set(auth(tokenMesero));
    expect(res.status).toBe(403);
  });

  it('un mesero puede ver su propio perfil', async () => {
    const res = await api().get(`/api/v1/empleados/${mesero.id}`).set(auth(tokenMesero));
    expect(res.status).toBe(200);
  });
});

describe('Empleados: correo e identificación de la propia cuenta', () => {
  let admin, mesero, tokenMesero;

  beforeEach(async () => {
    await limpiarBase();
    admin = await crearEmpleado('admin');
    mesero = await crearEmpleado('mesero', { restaurante_id: admin.restaurante_id, sucursal_id: admin.sucursal_id });
    tokenMesero = await login(mesero);
  });

  const editar = (token, id, cuerpo) => api().put(`/api/v1/empleados/${id}`).set(auth(token)).send(cuerpo);
  const MENSAJE = 'No puedes cambiar tu correo ni tu identificación. Pídelo a un administrador.';

  it('no puede cambiar su propio correo (403)', async () => {
    const res = await editar(tokenMesero, mesero.id, { correo_electronico: 'otro@prueba.test' });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe(MENSAJE);
    await mesero.reload();
    expect(mesero.correo_electronico).not.toBe('otro@prueba.test');
  });

  it('no puede cambiar su propia identificación (403)', async () => {
    const res = await editar(tokenMesero, mesero.id, { identificacion: '0999999999' });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe(MENSAJE);
  });

  it('reenviar el mismo correo e identificación se ignora (200)', async () => {
    const res = await editar(tokenMesero, mesero.id, {
      nombres: 'Nuevo',
      correo_electronico: mesero.correo_electronico.toUpperCase(),
      identificacion: mesero.identificacion
    });
    expect(res.status).toBe(200);
    expect(res.body.data.nombres).toBe('Nuevo');
  });

  it('el admin sí cambia el correo de un empleado de su alcance (200)', async () => {
    const res = await editar(await login(admin), mesero.id, { correo_electronico: 'nuevo@prueba.test' });
    expect(res.status).toBe(200);
    await mesero.reload();
    expect(mesero.correo_electronico).toBe('nuevo@prueba.test');
  });
});
