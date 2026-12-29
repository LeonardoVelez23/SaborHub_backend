import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config/env.js';
import { verificadorAppCheck } from '../src/dependencias.js';
import { RUTAS_CON_APP_CHECK } from '../src/docs/openapi.js';
import { VERSION_LEGAL } from '../src/legal/documentos.js';
import { api, auth, crearCliente, crearEmpleado, limpiarBase, login } from './helpers.js';

const registro = {
  identificacion: '1312345678',
  nombres: 'Ana',
  apellidos: 'Pérez',
  correo_electronico: 'ana@prueba.test',
  contrasenia: 'Clave#123',
  acepta_terminos: true,
  version_legal: VERSION_LEGAL
};

const registrar = (cabeceras = {}) => api().post('/api/v1/clientes').set(cabeceras).send(registro);

describe('Rutas con App Check en modo exigir (RNF-24, CA-53)', () => {
  beforeEach(async () => {
    await limpiarBase();
    config.appCheckModo = 'exigir';
    vi.spyOn(verificadorAppCheck, 'configurado').mockReturnValue(true);
    vi.spyOn(verificadorAppCheck, 'verificar').mockImplementation(async (token) => {
      if (token !== 'valido') throw new Error('no válido');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    config.appCheckModo = 'off';
    vi.restoreAllMocks();
  });

  it('un script no registra clientes; la app original, sí', async () => {
    const rechazo = await registrar();
    expect(rechazo.status).toBe(401);
    expect(rechazo.body.codigo).toBe('app_check');
    expect((await registrar({ 'X-Firebase-AppCheck': 'valido' })).status).toBe(201);
  });

  it('el personal registra clientes desde el panel sin App Check; un cliente con sesión, no', async () => {
    const admin = await login(await crearEmpleado('admin'));
    expect((await registrar(auth(admin))).body.codigo).not.toBe('app_check');
    const cliente = await login(await crearCliente());
    expect((await registrar(auth(cliente))).body.codigo).toBe('app_check');
  });

  it('todas las rutas del contrato lo exigen, y con token válido pasan de ahí', async () => {
    const cliente = await login(await crearCliente());
    for (const [ruta, metodo] of RUTAS_CON_APP_CHECK) {
      const url = `/api/v1${ruta.replace('{proveedor}', 'google')}`;
      const sin = await api()[metodo](url).set(auth(cliente)).send({});
      expect(sin.body.codigo, `${metodo} ${ruta}`).toBe('app_check');
      const con = await api()[metodo](url).set({ ...auth(cliente), 'X-Firebase-AppCheck': 'valido' }).send({});
      expect(con.body.codigo, `${metodo} ${ruta}`).not.toBe('app_check');
    }
  });

  it('el login, la recuperación y el catálogo siguen sin App Check', async () => {
    expect(await login(await crearEmpleado('admin'))).toBeTruthy();
    const correo = await api().post('/api/v1/auth/forgot-password').send({ email: 'nadie@prueba.test' });
    expect(correo.status).toBe(200);
    expect((await api().get('/api/v1/productos')).status).toBe(200);
  });
});
