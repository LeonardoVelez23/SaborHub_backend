import { describe, expect, it } from 'vitest';
import { Op } from 'sequelize';
import {
  FILTROS_DE_SUCURSALES,
  FILTROS_EMPLEADOS,
  FILTROS_SUCURSAL,
  filtroDeSucursales,
  filtroEmpleados,
  filtroSucursal
} from '../../src/repositories/alcance.js';
import { CONSTRUCTORES_ALCANCE, SUCURSAL_DE_ESCRITURA, alcanceDe } from '../../src/services/alcance.js';
import { UBICACION_POR_NIVEL } from '../../src/services/empleadoService.js';
import { RESTAURANTE_AL_CREAR_SUCURSAL } from '../../src/services/restauranteService.js';

const NIVELES = ['plataforma', 'restaurante', 'sucursal'];

describe('tablas de estrategias por nivel', () => {
  it('las tablas de filtros cubren cada nivel y ninguno', () => {
    for (const tabla of [FILTROS_SUCURSAL, FILTROS_DE_SUCURSALES, FILTROS_EMPLEADOS]) {
      expect(Object.keys(tabla).sort()).toEqual(['ninguno', 'plataforma', 'restaurante', 'sucursal']);
    }
  });

  it('filtroSucursal resuelve cada nivel', () => {
    expect(filtroSucursal({ nivel: 'plataforma' })).toEqual({});
    expect(filtroSucursal({ nivel: 'sucursal', sucursalId: 3 }, 'sucursal_id')).toEqual({ sucursal_id: 3 });
    expect(filtroSucursal({ nivel: 'ninguno' }, 'x')).toEqual({ x: null });
    const r = filtroSucursal({ nivel: 'restaurante', restauranteId: 2 });
    expect(r.sucursal_id[Op.in]).toBeDefined();
  });

  it('filtroDeSucursales y filtroEmpleados resuelven cada nivel', () => {
    expect(filtroDeSucursales({ nivel: 'sucursal', sucursalId: 4 })).toEqual({ id: 4 });
    expect(filtroDeSucursales({ nivel: 'restaurante', restauranteId: 5 })).toEqual({ restaurante_id: 5 });
    expect(filtroDeSucursales({ nivel: 'ninguno' })).toEqual({ id: null });
    expect(filtroEmpleados({ nivel: 'plataforma' })).toEqual({});
    expect(filtroEmpleados({ nivel: 'sucursal', sucursalId: 4 })).toEqual({ sucursal_id: 4 });
    expect(filtroEmpleados({ nivel: 'restaurante', restauranteId: 5 })).toEqual({ restaurante_id: 5 });
    expect(filtroEmpleados({ nivel: 'ninguno' })).toEqual({ id: null });
  });

  it('un nivel desconocido falla con un error claro', () => {
    const alcance = { nivel: 'galaxia' };
    expect(() => filtroSucursal(alcance)).toThrow(/Nivel de alcance desconocido: galaxia/);
    expect(() => filtroDeSucursales(alcance)).toThrow(/desconocido/);
    expect(() => filtroEmpleados(alcance)).toThrow(/desconocido/);
    expect(() => alcanceDe({ nivel: 'galaxia' })).toThrow(/Nivel de alcance desconocido: galaxia/);
  });

  it('alcanceDe construye el alcance de cada nivel', () => {
    expect(Object.keys(CONSTRUCTORES_ALCANCE).sort()).toEqual([...NIVELES].sort());
    expect(alcanceDe({ nivel: 'plataforma' })).toEqual({ nivel: 'plataforma' });
    expect(alcanceDe({ nivel: 'restaurante', restaurante_id: 1 })).toEqual({ nivel: 'restaurante', restauranteId: 1 });
    expect(alcanceDe({ nivel: 'restaurante' })).toEqual({ nivel: 'ninguno' });
    expect(alcanceDe({ nivel: 'sucursal', sucursal_id: 9 })).toEqual({ nivel: 'sucursal', sucursalId: 9 });
    expect(alcanceDe({})).toEqual({ nivel: 'ninguno' });
  });

  it('SUCURSAL_DE_ESCRITURA: la propia para sucursal, la pedida para el resto', () => {
    expect(SUCURSAL_DE_ESCRITURA.sucursal({ sucursalId: 1 }, 7)).toBe(1);
    expect(SUCURSAL_DE_ESCRITURA.restaurante({}, 7)).toBe(7);
    expect(SUCURSAL_DE_ESCRITURA.plataforma({}, 7)).toBe(7);
  });

  it('RESTAURANTE_AL_CREAR_SUCURSAL solo tiene plataforma y restaurante', () => {
    expect(Object.keys(RESTAURANTE_AL_CREAR_SUCURSAL).sort()).toEqual(['plataforma', 'restaurante']);
    expect(RESTAURANTE_AL_CREAR_SUCURSAL.plataforma({}, { restaurante_id: 8 })).toBe(8);
    expect(RESTAURANTE_AL_CREAR_SUCURSAL.restaurante({ restauranteId: 2 }, { restaurante_id: 8 })).toBe(2);
    expect(RESTAURANTE_AL_CREAR_SUCURSAL.sucursal).toBeUndefined();
  });

  it('UBICACION_POR_NIVEL cubre cada nivel (sin entrada para un nivel desconocido)', async () => {
    expect(Object.keys(UBICACION_POR_NIVEL).sort()).toEqual([...NIVELES].sort());
    expect(UBICACION_POR_NIVEL.galaxia).toBeUndefined();
    expect(await UBICACION_POR_NIVEL.plataforma()).toEqual({ restaurante_id: null, sucursal_id: null });
    const sucursales = { restauranteExiste: async () => true };
    expect(
      await UBICACION_POR_NIVEL.restaurante({
        usuario: { nivel: 'plataforma' }, sucursales, restaurante_id: 4, actual: {}
      })
    ).toEqual({ restaurante_id: 4, sucursal_id: null });
  });
});
