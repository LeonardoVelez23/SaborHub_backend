import { readFileSync } from 'node:fs';
import { rutasConRoles } from './rutasRoles.helper.js';

// Foto tomada antes de pasar las listas de roles a grupos con nombre
// (utils/roles.js): cambiar quién entra en una ruta es un cambio de permisos
// y debe actualizarse aquí a propósito, no de rebote.
const esperado = JSON.parse(
  readFileSync(new URL('./__fixtures__/rutas-roles.json', import.meta.url), 'utf8')
);

describe('roles por ruta', () => {
  it('cada ruta deja pasar exactamente los mismos roles', async () => {
    expect(await rutasConRoles()).toEqual(esperado);
  });
});

describe('grupos de roles', () => {
  it('cada grupo amplía al anterior', async () => {
    const { GRUPO } = await import('../../src/utils/roles.js');
    expect(GRUPO.GESTION).toEqual(['admin', 'empleado', 'cajero']);
    expect(GRUPO.ATENCION).toEqual([...GRUPO.GESTION, 'mesero']);
    expect(GRUPO.PERSONAL).toEqual([...GRUPO.ATENCION, 'cocinero']);
    expect(Object.isFrozen(GRUPO.PERSONAL)).toBe(true);
  });
});
