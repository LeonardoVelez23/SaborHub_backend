import { describe, expect, it } from 'vitest';
import { validarHoraRetiro, validarHorarioDeRetiro } from '../../src/services/horaRetiro.js';
import { ahoraLocal } from '../../src/utils/reloj.js';

// 2026-12-09 es miércoles; 12:00 en Ecuador = 17:00 UTC.
const ahora = new Date('2026-12-09T17:00:00Z');
const enLinea = { modalidad: 'en línea', ahora };
const en = (minutos) => new Date(ahora.getTime() + minutos * 60_000).toISOString();

describe('Hora de retiro programada', () => {
  it('sin valor es «lo antes posible» (null), también en presencial', () => {
    expect(validarHoraRetiro(undefined, enLinea)).toBeNull();
    expect(validarHoraRetiro(null, enLinea)).toBeNull();
    expect(validarHoraRetiro(null, { modalidad: 'presencial', ahora })).toBeNull();
  });

  it('en presencial con valor es 400', () => {
    expect(() => validarHoraRetiro(en(60), { modalidad: 'presencial', ahora })).toThrow('solo aplica a pedidos en línea');
  });

  it('acepta de 15 minutos a 24 horas y devuelve la fecha', () => {
    expect(validarHoraRetiro(en(15), enLinea)).toEqual(new Date(en(15)));
    expect(validarHoraRetiro(en(24 * 60), enLinea)).toEqual(new Date(en(24 * 60)));
  });

  it('rechaza menos de 15 minutos, el pasado y más de 24 horas', () => {
    expect(() => validarHoraRetiro(en(14), enLinea)).toThrow('al menos 15 minutos');
    expect(() => validarHoraRetiro(en(-30), enLinea)).toThrow('al menos 15 minutos');
    expect(() => validarHoraRetiro(en(24 * 60 + 1), enLinea)).toThrow('24 horas');
  });

  it('exige ISO 8601 con zona', () => {
    expect(() => validarHoraRetiro('mañana', enLinea)).toThrow('ISO 8601');
    expect(() => validarHoraRetiro('2026-12-09T13:30:00', enLinea)).toThrow('ISO 8601');
    expect(() => validarHoraRetiro(12345, enLinea)).toThrow('ISO 8601');
    expect(validarHoraRetiro('2026-12-09T13:00:00-05:00', enLinea)).toEqual(new Date('2026-12-09T18:00:00Z'));
  });

  describe('contra el horario de la sucursal (hora de Ecuador)', () => {
    const horario = { miercoles: [['12:00', '15:00']], jueves: [['08:00', '10:00']] };
    const aLocal = (fecha) => ahoraLocal(fecha, 'America/Guayaquil');

    it('dentro de un tramo abierto pasa; fuera, 400', () => {
      expect(() => validarHorarioDeRetiro(horario, new Date('2026-12-09T18:30:00Z'), aLocal)).not.toThrow(); // 13:30
      expect(() => validarHorarioDeRetiro(horario, new Date('2026-12-09T20:00:00Z'), aLocal)).toThrow('no atiende'); // 15:00
      expect(() => validarHorarioDeRetiro(horario, new Date('2026-12-10T14:00:00Z'), aLocal)).not.toThrow(); // jueves 09:00
      expect(() => validarHorarioDeRetiro(horario, new Date('2026-12-11T14:00:00Z'), aLocal)).toThrow(); // viernes sin horario
    });

    it('sin horario publicado no restringe', () => {
      expect(() => validarHorarioDeRetiro(null, new Date('2026-12-09T08:00:00Z'), aLocal)).not.toThrow();
    });
  });
});
