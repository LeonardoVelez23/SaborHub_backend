import { describe, expect, it } from 'vitest';
import {
  MAX_INTENTOS_CODIGO,
  codigoCoincide,
  evaluarCodigoDeEntrega,
  evaluarEntregaSinCodigo,
  generarCodigoRetiro,
  presentarPedido
} from '../../src/services/codigoRetiro.js';

const secuencia = (...numeros) => {
  let i = 0;
  return () => numeros[Math.min(i++, numeros.length - 1)];
};

describe('generarCodigoRetiro', () => {
  it('devuelve 4 dígitos con ceros a la izquierda', () => {
    expect(generarCodigoRetiro({ generar: () => 7 })).toBe('0007');
    expect(generarCodigoRetiro({ generar: () => 9999 })).toBe('9999');
  });

  it('con el generador real siempre da 4 dígitos', () => {
    for (let i = 0; i < 200; i += 1) expect(generarCodigoRetiro()).toMatch(/^\d{4}$/);
  });

  it('reintenta si choca con un código activo', () => {
    const codigo = generarCodigoRetiro({ ocupados: new Set(['0001', '0002']), generar: secuencia(1, 2, 3) });
    expect(codigo).toBe('0003');
  });

  it('falla (503) si no logra uno libre', () => {
    const ocupados = new Set(['0001']);
    expect(() => generarCodigoRetiro({ ocupados, generar: () => 1 })).toThrow('No se pudo generar');
  });
});

describe('codigoCoincide y evaluarCodigoDeEntrega', () => {
  it('compara texto exacto de 4 dígitos', () => {
    expect(codigoCoincide('4821', '4821')).toBe(true);
    expect(codigoCoincide('4821', ' 4821 ')).toBe(true);
    expect(codigoCoincide('4821', '4822')).toBe(false);
    expect(codigoCoincide('4821', 4821)).toBe(false);
    expect(codigoCoincide('4821', '48210')).toBe(false);
  });

  it('sin código en el pedido no se pide', () => {
    expect(evaluarCodigoDeEntrega({ codigo_retiro: null, intentos_codigo: 0 }, undefined)).toBe('no_requerido');
  });

  it('falta, incorrecto y correcto', () => {
    const pedido = { codigo_retiro: '4821', intentos_codigo: 0 };
    expect(evaluarCodigoDeEntrega(pedido, undefined)).toBe('falta');
    expect(evaluarCodigoDeEntrega(pedido, '')).toBe('falta');
    expect(evaluarCodigoDeEntrega(pedido, '0000')).toBe('incorrecto');
    expect(evaluarCodigoDeEntrega(pedido, '4821')).toBe('correcto');
  });

  it('con 5 intentos fallidos queda bloqueado, aunque el código sea el correcto', () => {
    const pedido = { codigo_retiro: '4821', intentos_codigo: MAX_INTENTOS_CODIGO };
    expect(evaluarCodigoDeEntrega(pedido, '4821')).toBe('bloqueado');
    expect(evaluarCodigoDeEntrega({ ...pedido, intentos_codigo: 4 }, '4821')).toBe('correcto');
  });
});

describe('presentarPedido', () => {
  const fila = { id: 1, codigo_retiro: '4821', intentos_codigo: 2, estado: 'listo' };

  it('el cliente ve el código pero no los intentos', () => {
    expect(presentarPedido(fila, { paraCliente: true })).toEqual({ id: 1, codigo_retiro: '4821', estado: 'listo' });
  });

  it('el personal no ve ni el código ni los intentos', () => {
    const vista = presentarPedido(fila, { paraCliente: false });
    expect(vista).toEqual({ id: 1, estado: 'listo', requiere_codigo: false, codigo_bloqueado: false });
    expect('codigo_retiro' in vista).toBe(false);
  });

  it('acepta filas con toJSON', () => {
    expect(presentarPedido({ toJSON: () => fila }, { paraCliente: false })).toMatchObject({ id: 1, estado: 'listo' });
  });

  it('el personal ve requiere_codigo y codigo_bloqueado sin el código', () => {
    const enLinea = { ...fila, modalidad: 'en línea' };
    expect(presentarPedido(enLinea, { paraCliente: false })).toMatchObject({ requiere_codigo: true, codigo_bloqueado: false });
    expect(presentarPedido({ ...enLinea, intentos_codigo: 5 }, { paraCliente: false })).toMatchObject({ codigo_bloqueado: true });
    expect(presentarPedido({ ...enLinea, codigo_retiro: null }, { paraCliente: false })).toMatchObject({ requiere_codigo: false });
    expect(presentarPedido(enLinea, { paraCliente: true })).not.toHaveProperty('requiere_codigo');
  });
});

describe('evaluarEntregaSinCodigo', () => {
  const bloqueado = { codigo_retiro: '4821', intentos_codigo: MAX_INTENTOS_CODIGO };

  it('solo el admin y solo con el pedido bloqueado', () => {
    expect(evaluarEntregaSinCodigo(bloqueado, { esAdmin: true })).toBe('ok');
    expect(evaluarEntregaSinCodigo(bloqueado, { esAdmin: false })).toBe('sin_permiso');
    expect(evaluarEntregaSinCodigo({ ...bloqueado, intentos_codigo: 4 }, { esAdmin: true })).toBe('no_bloqueado');
    expect(evaluarEntregaSinCodigo({ codigo_retiro: null, intentos_codigo: 0 }, { esAdmin: true })).toBe('no_bloqueado');
  });
});
