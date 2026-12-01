import { describe, expect, it, vi } from 'vitest';
import { identidadDe, separarNombre } from '../../src/services/socialService.js';

const verifyIdToken = vi.hoisted(() => vi.fn(async () => ({ uid: 'x' })));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken }) }));

const { crearVerificadorIdentidad } = await import('../../src/services/firebase/verificadorIdentidad.js');

describe('Ingreso con Google o Apple: reglas puras', () => {
  it('propone nombres y apellidos a partir del nombre del proveedor', () => {
    expect(separarNombre('Ana María Pérez López')).toEqual({ nombres: 'Ana María', apellidos: 'Pérez López' });
    expect(separarNombre('Ana Pérez López')).toEqual({ nombres: 'Ana', apellidos: 'Pérez López' });
    expect(separarNombre('Ana')).toEqual({ nombres: 'Ana', apellidos: '' });
    expect(separarNombre(undefined)).toEqual({ nombres: '', apellidos: '' });
  });

  it('identifica por proveedor y uid del proveedor, no por el uid de Firebase', () => {
    const token = {
      uid: 'firebase-uid',
      email: ' Ana@Gmail.com ',
      email_verified: true,
      name: 'Ana Pérez',
      auth_time: 1_800_000_000,
      firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['1234'] } }
    };
    expect(identidadDe(token)).toMatchObject({
      proveedor: 'google',
      uid: '1234',
      correo: 'ana@gmail.com',
      correoVerificado: true,
      autenticadoEn: new Date(1_800_000_000_000)
    });
    expect(identidadDe({ ...token, firebase: { sign_in_provider: 'apple.com', identities: { 'apple.com': ['a.1'] } } }).proveedor).toBe('apple');
    expect(() => identidadDe({ ...token, firebase: { sign_in_provider: 'password' } })).toThrow('Google o Apple');
    expect(() => identidadDe({ ...token, firebase: { sign_in_provider: 'google.com', identities: {} } })).toThrow();
  });

  it('verifica el token con firebase-admin comprobando que no esté revocado (RN-32)', async () => {
    const firebase = { configurado: () => true, app: async () => ({}) };
    const verificador = crearVerificadorIdentidad({ firebase });
    await verificador.verificar('token');
    expect(verifyIdToken).toHaveBeenCalledWith('token', true);
  });
});
