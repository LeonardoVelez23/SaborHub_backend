import { describe, expect, it } from 'vitest';
import {
  diasRestantes, estadoMembresia, fechaValida, filtroDe, mesesDe, renovar, sumarMeses, vencimientoDe
} from '../../src/services/membresia.js';
import { ahoraLocal } from '../../src/utils/reloj.js';

describe('reglas de membresía', () => {
  const hoy = '2026-12-03';

  it('estado y días restantes', () => {
    expect(estadoMembresia(null, hoy)).toBe('sin_fecha');
    expect(estadoMembresia('2026-12-02', hoy)).toBe('vencida');
    expect(estadoMembresia('2026-12-03', hoy)).toBe('por_vencer');
    expect(estadoMembresia('2026-12-10', hoy)).toBe('por_vencer');
    expect(estadoMembresia('2026-12-11', hoy)).toBe('al_dia');
    expect(diasRestantes('2026-12-01', hoy)).toBe(-2);
    expect(diasRestantes('2026-12-10', hoy)).toBe(7);
    expect(diasRestantes(null, hoy)).toBeNull();
  });

  it('suma meses de calendario con fin de mes', () => {
    expect(sumarMeses('2026-01-31', 1)).toBe('2026-02-28');
    expect(sumarMeses('2028-01-31', 1)).toBe('2028-02-29');
    expect(sumarMeses('2026-12-15', 1)).toBe('2027-01-15');
    expect(sumarMeses('2026-03-31', 12)).toBe('2027-03-31');
    expect(sumarMeses('2026-08-31', 6)).toBe('2027-02-28');
  });

  it('renueva desde hoy si venció o no tiene fecha, desde el vencimiento si está vigente', () => {
    expect(renovar(null, hoy, 1)).toBe('2027-01-03');
    expect(renovar('2026-11-01', hoy, 1)).toBe('2027-01-03');
    expect(renovar('2026-12-20', hoy, 1)).toBe('2027-01-20');
    expect(renovar(hoy, hoy, 2)).toBe('2027-02-03');
  });

  it('valida fechas, meses y filtro', () => {
    expect(fechaValida('2026-02-29')).toBe(false);
    expect(fechaValida('2028-02-29')).toBe(true);
    expect(fechaValida('03/12/2026')).toBe(false);
    expect(vencimientoDe(null)).toBeNull();
    expect(() => vencimientoDe('2026-13-01')).toThrow();
    expect(mesesDe(undefined)).toBe(1);
    for (const malo of [0, 13, 1.5, '2', null]) expect(() => mesesDe(malo)).toThrow();
    expect(filtroDe(undefined)).toBeNull();
    expect(() => filtroDe('x')).toThrow();
  });

  it('hoy sale de America/Guayaquil', () => {
    expect(ahoraLocal(new Date('2026-12-04T03:00:00Z'), 'America/Guayaquil').fecha).toBe('2026-12-03');
  });
});
