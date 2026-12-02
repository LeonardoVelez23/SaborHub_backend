import { describe, expect, it } from 'vitest';
import { crearSuperadminService } from '../../src/services/superadminService.js';

const contrasenias = { hash: async (t) => `hash:${t}` };

/** Repositorio en memoria con la misma interfaz que empleadoRepository. */
const repo = (filas) => ({
  filas,
  porCorreo: async (c) => filas.find((f) => f.correo_electronico === c) ?? null,
  conCargo: async (cargo) => filas.filter((f) => f.cargo === cargo),
  crear: async (datos) => {
    const fila = { id: filas.length + 1, nombres: '', apellidos: '', ...datos };
    filas.push(fila);
    return fila;
  },
  actualizar: async (fila, datos) => Object.assign(fila, datos)
});
const emp = (id, correo, cargo, extra = {}) => ({
  id, correo_electronico: correo, nombres: 'N', apellidos: 'A', cargo, restaurante_id: 1, sucursal_id: 2, ...extra
});
const DATOS = { identificacion: '0912345678', nombres: ' Dueña ', apellidos: 'Plataforma', contrasenia: 'Clave#2026' };

describe('superadminService (script de administración)', () => {
  it('da el cargo a un empleado existente y lo deja sin restaurante ni sucursal', async () => {
    const r = repo([emp(1, 'a@x.test', 'admin')]);
    const out = await crearSuperadminService({ empleados: r, contrasenias }).asignar({ correo: ' A@X.test ' });
    expect(out).toMatchObject({ creado: false, desplazados: [] });
    expect(r.filas[0]).toMatchObject({ cargo: 'superadmin', restaurante_id: null, sucursal_id: null });
  });

  it('crea el empleado si no existe, con la política y el hash', async () => {
    const r = repo([]);
    const svc = crearSuperadminService({ empleados: r, contrasenias });
    await expect(svc.asignar({ correo: 'n@x.test' })).rejects.toThrow('faltan');
    await expect(svc.asignar({ correo: 'n@x.test', datos: { ...DATOS, contrasenia: 'debil' } })).rejects.toThrow('8 caracteres');
    expect(r.filas).toHaveLength(0);
    const out = await svc.asignar({ correo: 'N@x.test', datos: DATOS });
    expect(out.creado).toBe(true);
    expect(r.filas[0]).toMatchObject({
      correo_electronico: 'n@x.test', nombres: 'Dueña', cargo: 'superadmin',
      contrasenia: 'hash:Clave#2026', restaurante_id: null, sucursal_id: null
    });
  });

  it('con otro superadmin no toca nada sin unico', async () => {
    const r = repo([emp(1, 'a@x.test', 'superadmin', { restaurante_id: null, sucursal_id: null }), emp(2, 'b@x.test', 'cajero')]);
    const svc = crearSuperadminService({ empleados: r, contrasenias });
    await expect(svc.asignar({ correo: 'b@x.test' })).rejects.toThrow(/Ya hay otro superadmin \(a@x.test\).*--adicional/);
    expect(r.filas.map((f) => f.cargo)).toEqual(['superadmin', 'cajero']);
  });

  it('con unico desplaza al otro a admin sin sucursal', async () => {
    const r = repo([emp(1, 'a@x.test', 'superadmin', { restaurante_id: null, sucursal_id: null }), emp(2, 'b@x.test', 'cajero')]);
    const out = await crearSuperadminService({ empleados: r, contrasenias }).asignar({ correo: 'b@x.test', unico: true });
    expect(out.desplazados).toEqual(['a@x.test']);
    expect(r.filas[0]).toMatchObject({ cargo: 'admin', restaurante_id: null, sucursal_id: null });
    expect(r.filas[1]).toMatchObject({ cargo: 'superadmin' });
  });

  it('con adicional suma otro superadmin sin tocar al actual', async () => {
    const r = repo([emp(1, 'a@x.test', 'superadmin', { restaurante_id: null, sucursal_id: null }), emp(2, 'b@x.test', 'cajero')]);
    const out = await crearSuperadminService({ empleados: r, contrasenias }).asignar({ correo: 'b@x.test', adicional: true });
    expect(out.desplazados).toEqual([]);
    expect(r.filas.map((f) => f.cargo)).toEqual(['superadmin', 'superadmin']);
    expect(r.filas[1]).toMatchObject({ restaurante_id: null, sucursal_id: null });
  });

  it('no acepta unico y adicional a la vez', async () => {
    const r = repo([emp(1, 'a@x.test', 'superadmin')]);
    const svc = crearSuperadminService({ empleados: r, contrasenias });
    await expect(svc.asignar({ correo: 'b@x.test', unico: true, adicional: true })).rejects.toThrow('no los dos');
    expect(r.filas).toHaveLength(1);
  });

  it('si el correo ya es el único superadmin, no hay otros', async () => {
    const r = repo([emp(1, 'a@x.test', 'superadmin', { restaurante_id: null, sucursal_id: null })]);
    const plan = await crearSuperadminService({ empleados: r, contrasenias }).planificar('a@x.test');
    expect(plan.otros).toEqual([]);
  });

  it('exige un correo', async () => {
    await expect(crearSuperadminService({ empleados: repo([]), contrasenias }).planificar(' ')).rejects.toThrow('correo');
  });
});
