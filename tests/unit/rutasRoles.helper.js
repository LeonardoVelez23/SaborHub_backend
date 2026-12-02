import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const carpeta = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/routes');

/**
 * "archivo METODO ruta" → roles que deja pasar `restrictTo` (ordenados), o
 * "-" si la ruta no restringe por rol. Respeta un `router.use(restrictTo(…))`
 * que aplique a las rutas declaradas después.
 */
export const rutasConRoles = async () => {
  const filas = {};
  const archivos = readdirSync(carpeta).filter((f) => f.endsWith('Routes.js')).sort();
  for (const archivo of archivos) {
    const { default: router } = await import(path.join(carpeta, archivo));
    let heredados = null;
    for (const capa of router.stack) {
      if (capa.route) {
        const propios = capa.route.stack.map((c) => c.handle?.roles).find(Boolean);
        const roles = propios ?? heredados;
        for (const metodo of Object.keys(capa.route.methods)) {
          filas[`${archivo} ${metodo.toUpperCase()} ${capa.route.path}`] = roles ? [...roles].sort().join(',') : '-';
        }
      } else if (capa.handle?.roles) {
        heredados = capa.handle.roles;
      }
    }
  }
  return filas;
};
