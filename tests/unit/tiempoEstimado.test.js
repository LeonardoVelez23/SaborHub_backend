import { describe, expect, it } from 'vitest';
import { listoEstimadoEn, mediana, tiempoEstimadoMin } from '../../src/services/tiempoEstimado.js';
import { crearTiempoEstimadoService } from '../../src/services/tiempoEstimadoService.js';

describe('Tiempo estimado de preparación', () => {
  it('mediana de impares y pares', () => {
    expect(mediana([30, 10, 20])).toBe(20);
    expect(mediana([10, 20, 30, 40])).toBe(25);
  });

  it('con menos de 3 muestras usa 15 de base', () => {
    expect(tiempoEstimadoMin([], 0)).toBe(15);
    expect(tiempoEstimadoMin([40, 50], 0)).toBe(15);
  });

  it('usa la mediana desde 3 muestras y suma 2 minutos por pedido en cola', () => {
    expect(tiempoEstimadoMin([10, 20, 100], 0)).toBe(20);
    expect(tiempoEstimadoMin([10, 20, 100], 4)).toBe(28);
    expect(tiempoEstimadoMin([10, 11], 3)).toBe(21);
  });

  it('redondea y acota a 5–90', () => {
    expect(tiempoEstimadoMin([10.4, 10.4, 10.4], 0)).toBe(10);
    expect(tiempoEstimadoMin([1, 1, 1], 0)).toBe(5);
    expect(tiempoEstimadoMin([200, 200, 200], 0)).toBe(90);
    expect(tiempoEstimadoMin([], 100)).toBe(90);
  });

  it('listo estimado: lo mayor entre la hora de retiro y creación + estimado', () => {
    const creadoEn = '2026-12-09T17:00:00Z';
    expect(listoEstimadoEn({ horaRetiro: null, creadoEn, tiempoMin: 20 }).toISOString()).toBe('2026-12-09T17:20:00.000Z');
    expect(listoEstimadoEn({ horaRetiro: '2026-12-09T18:00:00Z', creadoEn, tiempoMin: 20 }).toISOString()).toBe(
      '2026-12-09T18:00:00.000Z'
    );
    expect(listoEstimadoEn({ horaRetiro: '2026-12-09T17:10:00Z', creadoEn, tiempoMin: 20 }).toISOString()).toBe(
      '2026-12-09T17:20:00.000Z'
    );
  });

  it('el servicio calcula todas las sucursales con dos consultas', async () => {
    let consultas = 0;
    const pedidos = {
      minutosDePreparacion: async () => {
        consultas += 1;
        return [
          { sucursal_id: 1, minutos: '10' },
          { sucursal_id: 1, minutos: '20' },
          { sucursal_id: 1, minutos: '30' },
          { sucursal_id: 2, minutos: '40' }
        ];
      },
      contarActivosPorSucursal: async () => {
        consultas += 1;
        return [{ sucursal_id: 1, cantidad: '3' }, { sucursal_id: 3, cantidad: '2' }];
      }
    };
    const estimar = await crearTiempoEstimadoService({ pedidos }).estimador();
    expect(estimar(1)).toBe(26); // mediana 20 + 6
    expect(estimar(2)).toBe(15); // una muestra: base
    expect(estimar(3)).toBe(19); // sin muestras + 4
    expect(estimar(99)).toBe(15);
    expect(consultas).toBe(2);
  });
});
