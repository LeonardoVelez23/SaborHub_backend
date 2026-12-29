import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { crearExigirAppCheck } from '../../src/middlewares/appCheck.js';
import { modoAppCheck } from '../../src/config/env.js';
import { crearVerificadorAppCheck } from '../../src/services/firebase/verificadorAppCheck.js';

const montar = ({ modo, configurado = true, omitir } = {}) => {
  const registro = { warn: vi.fn() };
  const verificador = {
    configurado: () => configurado,
    verificar: vi.fn(async (token) => {
      if (token !== 'valido') throw Object.assign(new Error('secreto-del-token'), { code: 'app-check/invalid-argument' });
    })
  };
  const app = express();
  app.post('/x', crearExigirAppCheck({ verificador, modo: () => modo, registro, ...(omitir && { omitir }) }), (_req, res) =>
    res.json({ ok: true })
  );
  const pedir = (token) => {
    const peticion = request(app).post('/x');
    return token ? peticion.set('X-Firebase-AppCheck', token) : peticion;
  };
  return { pedir, registro, verificador };
};

describe('App Check (RNF-24, RN-36)', () => {
  it('off no verifica nada', async () => {
    const { pedir, verificador, registro } = montar({ modo: 'off' });
    expect((await pedir('falso')).status).toBe(200);
    expect(verificador.verificar).not.toHaveBeenCalled();
    expect(registro.warn).not.toHaveBeenCalled();
  });

  it.each([undefined, 'falso'])('monitor registra y deja pasar (token %s)', async (token) => {
    const { pedir, registro } = montar({ modo: 'monitor' });
    expect((await pedir(token)).status).toBe(200);
    expect(registro.warn).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, 'falso'])('exigir rechaza con 401 app_check (token %s)', async (token) => {
    const { pedir } = montar({ modo: 'exigir' });
    const res = await pedir(token);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, codigo: 'app_check' });
  });

  it('exigir acepta un token válido sin registrar nada', async () => {
    const { pedir, registro } = montar({ modo: 'exigir' });
    expect((await pedir('valido')).status).toBe(200);
    expect(registro.warn).not.toHaveBeenCalled();
  });

  it('no escribe el token ni el mensaje del error en el registro', async () => {
    const { pedir, registro } = montar({ modo: 'monitor' });
    await pedir('token-del-telefono');
    const texto = registro.warn.mock.calls.flat().join(' ');
    expect(texto).not.toContain('token-del-telefono');
    expect(texto).not.toContain('secreto-del-token');
  });

  it('sin credenciales de Firebase se comporta como off', async () => {
    const { pedir } = montar({ modo: 'exigir', configurado: false });
    expect((await pedir()).status).toBe(200);
  });

  it('omitir deja pasar lo que no es de la app', async () => {
    const { pedir } = montar({ modo: 'exigir', omitir: () => true });
    expect((await pedir()).status).toBe(200);
  });

  it('un modo desconocido queda en off y avisa', () => {
    const registro = { warn: vi.fn() };
    expect(modoAppCheck('todo', registro)).toBe('off');
    expect(registro.warn).toHaveBeenCalledTimes(1);
    expect([modoAppCheck(undefined), modoAppCheck(' Exigir '), modoAppCheck('monitor')]).toEqual(['off', 'exigir', 'monitor']);
  });

  it('el verificador real rechaza un texto que no es un token', async () => {
    const { initializeApp, deleteApp } = await import('firebase-admin/app');
    const app = initializeApp({ projectId: 'prueba' }, 'prueba-app-check');
    const verificador = crearVerificadorAppCheck({ firebase: { configurado: () => true, app: async () => app } });
    await expect(verificador.verificar('no-es-un-token')).rejects.toThrow();
    await deleteApp(app);
  });
});
