import bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Cliente, IdentidadExterna } from '../src/models/index.js';
import { VERSION_LEGAL } from '../src/legal/documentos.js';
import { api, auth, crearCliente, crearEmpleado, limpiarBase, login, PASSWORD } from './helpers.js';

/**
 * Ingreso con Google o Apple (RF-49 a RF-51, RN-32 a RN-34, CA-47 a CA-49).
 * Firebase se reemplaza por un verificador falso: cada token de prueba es
 * una clave de `firebase.tokens`; cualquier otro se rechaza como Firebase
 * rechaza un token vencido, revocado o de otro proyecto.
 */
const firebase = vi.hoisted(() => ({ configurado: true, tokens: new Map() }));

vi.mock('../src/services/firebase/verificadorIdentidad.js', () => ({
  crearVerificadorIdentidad: () => ({
    configurado: () => firebase.configurado,
    verificar: async (idToken) => {
      const token = firebase.tokens.get(idToken);
      if (!token) throw Object.assign(new Error('Firebase ID token has expired'), { code: 'auth/id-token-expired' });
      return token;
    }
  })
}));

const ahoraSeg = () => Math.floor(Date.now() / 1000);

/** Registra un token de prueba y devuelve su texto. */
const token = (
  nombre,
  { proveedor = 'google.com', uid = nombre, email = `${nombre}@gmail.com`, verificado = true, name = 'Ana María Pérez López', authTime = ahoraSeg() } = {}
) => {
  firebase.tokens.set(nombre, {
    uid: `fb-${uid}`,
    email,
    email_verified: verificado,
    name,
    auth_time: authTime,
    firebase: { sign_in_provider: proveedor, identities: { [proveedor]: [uid], email: [email] } }
  });
  return nombre;
};

const entrar = (idToken) => api().post('/api/v1/auth/social').send({ id_token: idToken });
const registrar = (idToken, extra = {}) =>
  api()
    .post('/api/v1/auth/social/registro')
    .send({
      id_token: idToken,
      identificacion: '1312345678',
      nombres: 'Ana María',
      apellidos: 'Pérez López',
      acepta_terminos: true,
      version_legal: VERSION_LEGAL,
      ...extra
    });
const vincular = (idToken, contrasenia) =>
  api().post('/api/v1/auth/social/vincular').send({ id_token: idToken, contrasenia });
const desvincular = (sesion, proveedor, cuerpo = {}) =>
  api().delete(`/api/v1/auth/social/${proveedor}`).set(auth(sesion)).send(cuerpo);

beforeEach(async () => {
  await limpiarBase();
  firebase.configurado = true;
  firebase.tokens.clear();
});

describe('Entrar con Google o Apple (RF-49, RN-32)', () => {
  it('sin Firebase configurado responde 503 sin romper el resto', async () => {
    firebase.configurado = false;
    const res = await entrar(token('ana'));
    expect(res.status).toBe(503);
    expect(res.body.codigo).toBe('social_no_disponible');
  });

  it('un token vencido, revocado o de otro proyecto da 401 y no crea ni vincula nada (CA-49)', async () => {
    await crearCliente({ correo_electronico: 'ana@gmail.com' });
    for (const ruta of ['/api/v1/auth/social', '/api/v1/auth/social/registro', '/api/v1/auth/social/vincular']) {
      const res = await api().post(ruta).send({ id_token: 'vencido', contrasenia: PASSWORD });
      expect(res.status).toBe(401);
      expect(res.body.codigo).toBe('token_social_invalido');
    }
    expect(await IdentidadExterna.count()).toBe(0);
    expect(await Cliente.count()).toBe(1);
  });

  it('solo acepta Google y Apple, y exige el token', async () => {
    const res = await entrar(token('ana', { proveedor: 'password' }));
    expect(res.status).toBe(400);
    expect(res.body.codigo).toBe('proveedor_no_soportado');
    expect((await api().post('/api/v1/auth/social').send({})).status).toBe(400);
  });

  it('sin cuenta pide completar el registro con lo que sabe el proveedor', async () => {
    const res = await entrar(token('ana'));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      codigo: 'completar_registro',
      data: { nombres: 'Ana María', apellidos: 'Pérez López', correo: 'ana@gmail.com' }
    });
  });

  it('un correo de otro cliente no da acceso: pide vincular (CA-48)', async () => {
    await crearCliente({ correo_electronico: 'ana@gmail.com' });
    const res = await entrar(token('ana'));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ codigo: 'vincular_cuenta', data: { correo: 'ana@gmail.com' } });
    expect(res.body.token).toBeUndefined();
  });

  it('un correo sin verificar no lleva a vincular otra cuenta', async () => {
    await crearCliente({ correo_electronico: 'ana@gmail.com' });
    const res = await entrar(token('ana', { verificado: false }));
    expect(res.body.codigo).toBe('completar_registro');
    expect((await registrar('ana')).status).toBe(400);
  });
});

describe('Completar el registro (RF-50, CA-47)', () => {
  it('crea la cuenta sin contraseña propia, con los términos, y después entra', async () => {
    const res = await registrar(token('ana'), { telefono: '0991234567' });
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user).toMatchObject({ rol: 'cliente', correo_electronico: 'ana@gmail.com', clave_propia: false });
    expect(res.body.user.contrasenia).toBeUndefined();

    const cliente = await Cliente.findOne({ where: { correo_electronico: 'ana@gmail.com' } });
    expect(cliente).toMatchObject({ legal_version: VERSION_LEGAL, clave_propia: false, telefono: '0991234567' });
    expect(cliente.legal_aceptado_en).toBeInstanceOf(Date);
    expect(await IdentidadExterna.findOne({ where: { cliente_id: cliente.id } })).toMatchObject({
      proveedor: 'google',
      uid: 'ana',
      correo: 'ana@gmail.com'
    });

    const otra = await entrar('ana');
    expect(otra.status).toBe(200);
    expect(otra.body.user).toMatchObject({ id: cliente.id, rol: 'cliente' });

    const perfil = await api().get('/api/v1/perfil').set(auth(otra.body.token));
    expect(perfil.body.data.clave_propia).toBe(false);
    expect(perfil.body.data.proveedores_vinculados).toEqual([
      expect.objectContaining({ proveedor: 'google', correo: 'ana@gmail.com' })
    ]);
  });

  it('aplica las reglas del registro: términos vigentes, datos y unicidad', async () => {
    expect((await registrar(token('ana'), { acepta_terminos: false })).status).toBe(400);
    expect((await registrar('ana', { version_legal: '2000-01-01' })).status).toBe(400);
    expect((await registrar('ana', { identificacion: '' })).status).toBe(400);
    expect((await registrar('ana', { identificacion: 'x'.repeat(21) })).status).toBe(400);

    await crearCliente({ identificacion: '1312345678' });
    const duplicada = await registrar('ana');
    expect(duplicada.status).toBe(400);
    expect(duplicada.body.message).toMatch(/identificación o correo/);
    expect(await IdentidadExterna.count()).toBe(0);
  });

  it('no registra dos veces la misma identidad ni un correo que ya tiene cuenta', async () => {
    expect((await registrar(token('ana'))).status).toBe(201);
    const otra = await registrar('ana', { identificacion: '1399999999' });
    expect(otra.status).toBe(409);
    expect(otra.body.codigo).toBe('identidad_registrada');

    await crearCliente({ correo_electronico: 'beto@gmail.com' });
    const beto = await registrar(token('beto'), { identificacion: '1388888888' });
    expect(beto.status).toBe(409);
    expect(beto.body.codigo).toBe('vincular_cuenta');
  });
});

describe('Vincular con la contraseña (RF-51, CA-48)', () => {
  it('con la contraseña errónea 401; con la correcta vincula y entra de las dos formas', async () => {
    const ana = await crearCliente({ correo_electronico: 'ana@gmail.com' });

    const mala = await vincular(token('ana'), 'otra-clave');
    expect(mala.status).toBe(401);
    expect(mala.body.message).toBe('Credenciales inválidas');
    expect(await IdentidadExterna.count()).toBe(0);

    const buena = await vincular('ana', PASSWORD);
    expect(buena.status).toBe(200);
    expect(buena.body.user).toMatchObject({ id: ana.id, rol: 'cliente', clave_propia: true });

    expect((await entrar('ana')).status).toBe(200);
    expect(await login(ana)).toBeTruthy();
  });

  it('sin cuenta con ese correo da 401, y una identidad de otro cliente 409', async () => {
    expect((await vincular(token('nadie'), PASSWORD)).status).toBe(401);

    await registrar(token('ana'));
    await crearCliente({ correo_electronico: 'beto@gmail.com' });
    // El mismo Google (uid "ana") con el correo de Beto: ya es de Ana.
    const res = await vincular(token('robado', { uid: 'ana', email: 'beto@gmail.com' }), PASSWORD);
    expect(res.status).toBe(409);
    expect(res.body.codigo).toBe('identidad_registrada');
  });

  it('una cuenta tiene como máximo un Google', async () => {
    await crearCliente({ correo_electronico: 'ana@gmail.com' });
    await vincular(token('ana'), PASSWORD);
    const segundo = await vincular(token('ana2', { email: 'ana@gmail.com' }), PASSWORD);
    expect(segundo.status).toBe(409);
    expect(segundo.body.codigo).toBe('proveedor_ya_vinculado');
  });
});

describe('Desvincular (RF-51, RN-33)', () => {
  it('con contraseña propia basta la sesión', async () => {
    await crearCliente({ correo_electronico: 'ana@gmail.com' });
    const { body } = await vincular(token('ana'), PASSWORD);

    expect((await desvincular(body.token, 'facebook')).status).toBe(400);
    expect((await desvincular(body.token, 'apple')).status).toBe(404);
    const res = await desvincular(body.token, 'google');
    expect(res.status).toBe(200);
    expect(res.body.data.proveedores).toEqual([]);
    expect(await IdentidadExterna.count()).toBe(0);
  });

  it('sin contraseña no deja quitar el último medio de ingreso', async () => {
    const { body } = await registrar(token('ana'));
    const res = await desvincular(body.token, 'google', { id_token: 'ana' });
    expect(res.status).toBe(400);
    expect(res.body.codigo).toBe('ultimo_medio_ingreso');
    expect(await IdentidadExterna.count()).toBe(1);
  });

  it('sin contraseña exige haber entrado con el proveedor hace menos de 5 minutos', async () => {
    const { body } = await registrar(token('ana'));
    const cliente = await Cliente.findOne({ where: { correo_electronico: 'ana@gmail.com' } });
    await IdentidadExterna.create({ cliente_id: cliente.id, proveedor: 'apple', uid: 'ana-apple', correo: 'ana@gmail.com' });

    const sinToken = await desvincular(body.token, 'apple');
    expect(sinToken.status).toBe(401);
    expect(sinToken.body.codigo).toBe('reautenticacion_requerida');

    token('viejo', { uid: 'ana', authTime: ahoraSeg() - 10 * 60 });
    expect((await desvincular(body.token, 'apple', { id_token: 'viejo' })).body.codigo).toBe('reautenticacion_requerida');

    // Un token reciente pero de otra persona tampoco sirve.
    token('ajeno', { uid: 'otro' });
    expect((await desvincular(body.token, 'apple', { id_token: 'ajeno' })).status).toBe(401);

    const res = await desvincular(body.token, 'apple', { id_token: token('reciente', { uid: 'ana' }) });
    expect(res.status).toBe(200);
    expect(res.body.data.proveedores).toEqual(['google']);
  });

  it('solo el cliente usa la ruta', async () => {
    const cajero = await crearEmpleado('cajero');
    expect((await desvincular(await login(cajero), 'google')).status).toBe(403);
    expect((await api().delete('/api/v1/auth/social/google')).status).toBe(401);
  });

  it('fijar una contraseña la vuelve propia', async () => {
    await registrar(token('ana'));
    const cliente = await Cliente.findOne({ where: { correo_electronico: 'ana@gmail.com' } });
    await cliente.update({ contrasenia: await bcrypt.hash('NuevaClave123', 4) });
    await cliente.reload();
    expect(cliente.clave_propia).toBe(true);
  });
});

describe('Datos personales (RN-34)', () => {
  it('"Descargar mis datos" lista los proveedores; al eliminar la cuenta se borran', async () => {
    const { body } = await registrar(token('ana'));

    const datos = await api().get('/api/v1/privacidad/mis-datos').set(auth(body.token));
    expect(datos.body.data.proveedores_vinculados).toEqual([
      expect.objectContaining({ proveedor: 'google', correo: 'ana@gmail.com' })
    ]);

    // Sin contraseña propia se confirma volviendo a entrar con Google (RN-33).
    const sinToken = await api().delete('/api/v1/privacidad/mi-cuenta').set(auth(body.token)).send({ contrasenia: 'x' });
    expect(sinToken.status).toBe(401);
    expect(sinToken.body.codigo).toBe('reautenticacion_requerida');

    const res = await api()
      .delete('/api/v1/privacidad/mi-cuenta')
      .set(auth(body.token))
      .send({ id_token: token('reciente', { uid: 'ana' }) });
    expect(res.status).toBe(200);
    expect(await IdentidadExterna.count()).toBe(0);

    // Volver con el mismo Google empieza un registro nuevo.
    expect((await entrar('ana')).body.codigo).toBe('completar_registro');
  });

  it('con contraseña propia se sigue eliminando con la contraseña', async () => {
    await crearCliente({ correo_electronico: 'ana@gmail.com' });
    const { body } = await vincular(token('ana'), PASSWORD);
    const res = await api().delete('/api/v1/privacidad/mi-cuenta').set(auth(body.token)).send({ contrasenia: PASSWORD });
    expect(res.status).toBe(200);
    expect(await IdentidadExterna.count()).toBe(0);
  });
});

describe('Personal con Google (mismo correo que un empleado)', () => {
  const claims = (jwtToken) => JSON.parse(Buffer.from(jwtToken.split('.')[1], 'base64url').toString());

  it('un empleado entra con Google y recibe la sesión de personal con su cargo y alcance', async () => {
    const dueña = await crearEmpleado('superadmin', { correo_electronico: 'ana@gmail.com' });
    const res = await entrar(token('ana'));
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      id: dueña.id,
      rol: 'admin',
      cargo: 'superadmin',
      restaurante_id: dueña.restaurante_id,
      sucursal_id: dueña.sucursal_id
    });
    expect(res.body.user.contrasenia).toBeUndefined();
    const { exp, iat, rol } = claims(res.body.token);
    expect(rol).toBe('admin');
    expect(exp - iat).toBeGreaterThan(60 * 60); // sesión de personal (horas), no de 20 minutos
    expect((await api().get('/api/v1/pedidos').set(auth(res.body.token))).status).toBe(200);
    expect(await Cliente.count({ where: { correo_electronico: 'ana@gmail.com' } })).toBe(0);
  });

  it('con empleado y cliente del mismo correo, Google entra como empleado', async () => {
    await crearCliente({ correo_electronico: 'ana@gmail.com' });
    const cajero = await crearEmpleado('cajero', { correo_electronico: 'ana@gmail.com' });
    const res = await entrar(token('ana'));
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: cajero.id, cargo: 'cajero' });
    expect(res.body.user.rol).not.toBe('cliente');
  });

  it('un correo sin verificar por Google no abre una cuenta de personal', async () => {
    await crearEmpleado('cajero', { correo_electronico: 'ana@gmail.com' });
    const res = await entrar(token('ana', { verificado: false }));
    expect(res.status).toBe(409);
    expect(res.body.token).toBeUndefined();
  });

  it('completar el registro con el correo de un empleado da 409 correo_de_personal', async () => {
    await crearEmpleado('cajero', { correo_electronico: 'ana@gmail.com' });
    const res = await registrar(token('ana'));
    expect(res.status).toBe(409);
    expect(res.body.codigo).toBe('correo_de_personal');
    expect(await Cliente.count({ where: { correo_electronico: 'ana@gmail.com' } })).toBe(0);
  });

  it('la contraseña del empleado entra como empleado aunque un cliente sin contraseña propia tenga su correo', async () => {
    await registrar(token('ana')); // cliente de Google, sin contraseña propia
    const cajero = await crearEmpleado('cajero', { correo_electronico: 'ana@gmail.com' });
    const res = await api().post('/api/v1/auth/login').send({ email: 'ana@gmail.com', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: cajero.id, cargo: 'cajero' });
    const mala = await api().post('/api/v1/auth/login').send({ email: 'ana@gmail.com', password: 'Otra#Clave1' });
    expect(mala.status).toBe(401);
    expect(mala.body.message).toBe('Credenciales inválidas');
  });

  it('la contraseña del cliente sigue entrando como cliente', async () => {
    const cliente = await crearCliente({ correo_electronico: 'ana@gmail.com' });
    const res = await api().post('/api/v1/auth/login').send({ email: 'ana@gmail.com', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: cliente.id, rol: 'cliente' });
  });

  it('el código de recuperación va al empleado si el cliente no tiene contraseña propia, y al cliente si la tiene', async () => {
    await registrar(token('ana'));
    const cajero = await crearEmpleado('cajero', { correo_electronico: 'ana@gmail.com' });
    await api().post('/api/v1/auth/forgot-password').send({ email: 'ana@gmail.com' });
    expect((await cajero.reload()).reset_password_token).toBeTruthy();
    expect((await Cliente.findOne({ where: { correo_electronico: 'ana@gmail.com' } })).reset_password_token).toBeNull();

    await Cliente.update({ clave_propia: true }, { where: { correo_electronico: 'ana@gmail.com' } });
    await cajero.update({ reset_password_token: null });
    await api().post('/api/v1/auth/forgot-password').send({ email: 'ana@gmail.com' });
    expect((await cajero.reload()).reset_password_token).toBeNull();
    expect((await Cliente.findOne({ where: { correo_electronico: 'ana@gmail.com' } })).reset_password_token).toBeTruthy();
  });
});
