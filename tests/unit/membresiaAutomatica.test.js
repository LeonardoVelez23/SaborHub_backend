import { describe, expect, it, vi } from 'vitest';
import { debeSuspenderse, limiteSuspension, reactivacionPorRenovacion } from '../../src/services/membresia.js';
import { crearMembresiaAutomaticaService } from '../../src/services/membresiaAutomaticaService.js';
import { crearRestauranteService } from '../../src/services/restauranteService.js';

const hoy = '2026-12-18';
const superadmin = { nivel: 'plataforma', rol: 'admin', restaurante_id: null, sucursal_id: null };

describe('reglas de suspensión por membresía', () => {
  it('gracia: suspende solo si lleva más de N días vencida', () => {
    expect(limiteSuspension(hoy, 3)).toBe('2026-12-15');
    expect(debeSuspenderse('2026-12-14', hoy, 3)).toBe(true);
    expect(debeSuspenderse('2026-12-15', hoy, 3)).toBe(false);
    expect(debeSuspenderse('2026-12-17', hoy, 0)).toBe(true);
    expect(debeSuspenderse('2026-12-18', hoy, 0)).toBe(false);
  });

  it('sin fecha nunca se suspende', () => {
    expect(debeSuspenderse(null, hoy, 0)).toBe(false);
  });

  it('reactivación solo para origen membresía y fecha vigente', () => {
    const porMembresia = { estado: 'suspendido', suspension_origen: 'membresia' };
    expect(reactivacionPorRenovacion(porMembresia, '2026-12-18', hoy)).toEqual({
      estado: 'activo', motivo_suspension: null, suspendido_en: null, suspension_origen: null
    });
    expect(reactivacionPorRenovacion(porMembresia, '2026-12-17', hoy)).toEqual({});
    expect(reactivacionPorRenovacion(porMembresia, null, hoy)).toEqual({});
    expect(reactivacionPorRenovacion({ estado: 'suspendido', suspension_origen: 'manual' }, '2027-01-01', hoy)).toEqual({});
    expect(reactivacionPorRenovacion({ estado: 'activo', suspension_origen: null }, '2027-01-01', hoy)).toEqual({});
  });
});

describe('membresiaAutomaticaService', () => {
  it('suspende con el límite de gracia, avisa por cada uno y nunca lanza', async () => {
    const restaurantes = { suspenderVencidos: vi.fn().mockResolvedValue([4, 9]) };
    const avisos = { restaurante: vi.fn() };
    const ahora = new Date('2026-12-18T10:00:00Z');
    const servicio = crearMembresiaAutomaticaService({ restaurantes, avisos, gracia: 3, hoy: () => hoy, reloj: () => ahora });
    expect(await servicio.revisar()).toEqual({ suspendidos: 2 });
    expect(restaurantes.suspenderVencidos).toHaveBeenCalledWith({ limite: '2026-12-15', motivo: 'Membresía vencida', ahora });
    expect(avisos.restaurante.mock.calls).toEqual([[4], [9]]);

    const roto = { suspenderVencidos: vi.fn().mockRejectedValue(new Error('base caída')) };
    const registro = { error: vi.fn() };
    const seguro = crearMembresiaAutomaticaService({ restaurantes: roto, gracia: 3, hoy: () => hoy, registro });
    expect(await seguro.revisar()).toEqual({ suspendidos: 0 });
    expect(registro.error).toHaveBeenCalled();
  });
});

/** Repositorio en memoria de un solo restaurante. */
const crearServicio = (inicial) => {
  const fila = { id: 1, nombre: 'R', estado: 'activo', motivo_suspension: null, suspendido_en: null, suspension_origen: null, membresia_vence_en: null, ...inicial };
  const restaurantes = {
    buscar: async () => ({ ...fila }),
    actualizar: async (_f, datos) => Object.assign(fila, datos),
    listar: async () => [{ ...fila }]
  };
  const avisos = { restaurante: vi.fn() };
  const servicio = crearRestauranteService({ restaurantes, avisos, hoy: () => hoy, reloj: () => new Date('2026-12-18T10:00:00Z') });
  return { fila, servicio, avisos };
};

describe('restauranteService: origen de la suspensión y reactivación', () => {
  it('suspender a mano fija manual; reactivar lo limpia; editar el motivo conserva el origen', async () => {
    const { fila, servicio } = crearServicio({});
    await servicio.actualizar(1, superadmin, { estado: 'suspendido', motivo_suspension: 'Incumplimiento' });
    expect(fila).toMatchObject({ estado: 'suspendido', suspension_origen: 'manual' });
    await servicio.actualizar(1, superadmin, { motivo_suspension: 'Otro motivo' });
    expect(fila).toMatchObject({ suspension_origen: 'manual', motivo_suspension: 'Otro motivo' });
    await servicio.actualizar(1, superadmin, { estado: 'activo' });
    expect(fila).toMatchObject({ estado: 'activo', suspension_origen: null, motivo_suspension: null });
  });

  it('renovar reactiva una suspensión por membresía', async () => {
    const { fila, servicio, avisos } = crearServicio({
      estado: 'suspendido', suspension_origen: 'membresia', motivo_suspension: 'Membresía vencida', membresia_vence_en: '2026-12-01'
    });
    const res = await servicio.renovarMembresia(1, superadmin, { meses: 1 });
    expect(fila).toMatchObject({ estado: 'activo', suspension_origen: null, motivo_suspension: null, suspendido_en: null, membresia_vence_en: '2027-01-18' });
    expect(res.estado).toBe('activo');
    expect(avisos.restaurante).toHaveBeenCalledWith(1);
  });

  it('renovar NO reactiva una suspensión manual', async () => {
    const { fila, servicio } = crearServicio({ estado: 'suspendido', suspension_origen: 'manual', motivo_suspension: 'x', membresia_vence_en: '2026-12-01' });
    await servicio.renovarMembresia(1, superadmin, { meses: 1 });
    expect(fila).toMatchObject({ estado: 'suspendido', suspension_origen: 'manual', motivo_suspension: 'x' });
  });

  it('cambiar el vencimiento a una fecha vigente reactiva; a una vencida no', async () => {
    const { fila, servicio } = crearServicio({ estado: 'suspendido', suspension_origen: 'membresia', motivo_suspension: 'Membresía vencida', membresia_vence_en: '2026-12-01' });
    await servicio.actualizar(1, superadmin, { membresia_vence_en: '2026-12-10' });
    expect(fila).toMatchObject({ estado: 'suspendido', suspension_origen: 'membresia' });
    await servicio.actualizar(1, superadmin, { membresia_vence_en: '2026-12-18' });
    expect(fila).toMatchObject({ estado: 'activo', suspension_origen: null, suspendido_en: null });
  });

  it('cambiar el vencimiento no reactiva una suspensión manual', async () => {
    const { fila, servicio } = crearServicio({ estado: 'suspendido', suspension_origen: 'manual', motivo_suspension: 'x' });
    await servicio.actualizar(1, superadmin, { membresia_vence_en: '2027-06-01' });
    expect(fila).toMatchObject({ estado: 'suspendido', suspension_origen: 'manual' });
  });

  it('estadoPropio y listar publican suspension_origen', async () => {
    const { servicio } = crearServicio({ estado: 'suspendido', suspension_origen: 'membresia' });
    expect((await servicio.listar(superadmin))[0].suspension_origen).toBe('membresia');
    expect((await servicio.estadoPropio({ ...superadmin, restaurante_id: 1, nivel: 'plataforma' })).suspension_origen).toBe('membresia');
  });
});
