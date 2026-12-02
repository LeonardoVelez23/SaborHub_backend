import { describe, expect, it } from 'vitest';
import { ocultarCorreo } from '../../src/utils/correo.js';

describe('ocultarCorreo', () => {
  it('deja la primera letra y el dominio', () => {
    expect(ocultarCorreo('ana.perez@gmail.com')).toBe('a***@gmail.com');
  });
  it('no revela nada si el valor no es un correo', () => {
    expect(ocultarCorreo('')).toBe('***');
    expect(ocultarCorreo(undefined)).toBe('***');
    expect(ocultarCorreo('@dominio.com')).toBe('***');
  });
});
