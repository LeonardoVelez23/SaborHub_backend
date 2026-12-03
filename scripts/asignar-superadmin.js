#!/usr/bin/env node
/**
 * Asigna el cargo `superadmin` (único de la plataforma) a un empleado.
 *
 *   node scripts/asignar-superadmin.js <correo> [--adicional | --unico] [--si]
 *   railway run -- npm run superadmin -- <correo>
 *
 * Si el correo no existe como empleado, lo crea pidiendo los datos por la
 * entrada estándar (la contraseña, sin eco). Si ya hay otro superadmin no
 * toca a nadie; con --adicional se suma uno más (otra cuenta de la dueña); con --unico lo pasa al cargo `admin` sin restaurante ni
 * sucursal (sin acceso a datos hasta que se reubique). Pide confirmación
 * (s/N) antes de escribir; --si la da por hecha. La lógica está en
 * src/services/superadminService.js.
 */
import readline from 'node:readline';
import { Writable } from 'node:stream';
import bcrypt from 'bcryptjs';
import sequelize from '../src/config/database.js';
import * as modelos from '../src/models/index.js';
import { crearEmpleadoRepository } from '../src/repositories/empleadoRepository.js';
import { crearContrasenias } from '../src/services/contrasenias.js';
import { crearSuperadminService } from '../src/services/superadminService.js';

const args = process.argv.slice(2);
const correo = args.find((a) => !a.startsWith('--'));
const unico = args.includes('--unico');
const adicional = args.includes('--adicional');
const asumirSi = args.includes('--si');

let oculto = false;
const salida = new Writable({
  write(chunk, _enc, cb) {
    if (!oculto) process.stdout.write(chunk);
    cb();
  }
});
const rl = readline.createInterface({ input: process.stdin, output: salida, terminal: process.stdin.isTTY });
const preguntar = (texto, { secreto = false } = {}) =>
  new Promise((resolve) => {
    // El texto va como prompt de readline (escrito aparte, la terminal lo borraba al
    // redibujar la línea); `question` lo escribe en el acto y luego se oculta el eco.
    oculto = false;
    rl.question(texto, (r) => {
      oculto = false;
      if (secreto) process.stdout.write('\n');
      resolve(r);
    });
    oculto = secreto;
  });

const mostrar = (e) => `  - ${e.correo_electronico} (${e.nombres} ${e.apellidos})`;

const main = async () => {
  if (!correo) {
    console.error('Uso: node scripts/asignar-superadmin.js <correo> [--adicional | --unico] [--si]');
    return 1;
  }
  const servicio = crearSuperadminService({
    empleados: crearEmpleadoRepository(modelos),
    contrasenias: crearContrasenias(bcrypt)
  });

  const plan = await servicio.planificar(correo);
  console.log(plan.actuales.length ? 'Superadmins actuales:' : 'Hoy no hay superadmins.');
  plan.actuales.forEach((e) => console.log(mostrar(e)));
  if (unico && adicional) {
    console.error('\nUsa --adicional o --unico, no los dos.');
    return 1;
  }
  if (plan.otros.length && !unico && !adicional) {
    console.error(`\nYa hay otro superadmin. No se cambió nada: usa --adicional para sumar este (los dos quedan como superadmin) o --unico para pasar al otro al cargo admin sin sucursal.`);
    return 1;
  }

  let datos;
  if (plan.existente) {
    console.log(`\nSe dará el cargo superadmin a ${plan.correo} (empleado existente).`);
  } else {
    console.log(`\n${plan.correo} no existe como empleado: se creará.`);
    datos = {
      nombres: await preguntar('Nombres: '),
      apellidos: await preguntar('Apellidos: '),
      identificacion: await preguntar('Identificación: '),
      contrasenia: await preguntar('Contraseña (no se muestra): ', { secreto: true })
    };
  }
  if (unico && plan.otros.length) console.log('Pasarán al cargo admin, sin sucursal:\n' + plan.otros.map(mostrar).join('\n'));
  if (adicional && plan.otros.length) console.log('Los superadmins actuales lo seguirán siendo.');

  if (!asumirSi && (await preguntar('¿Escribir en la base? (s/N): ')).trim().toLowerCase() !== 's') {
    console.log('Cancelado, no se cambió nada.');
    return 0;
  }

  const r = await servicio.asignar({ correo, unico, adicional, datos });
  console.log(`${r.creado ? 'Creado' : 'Actualizado'}: ${r.empleado.correo_electronico} es superadmin.`);
  r.desplazados.forEach((c) => console.log(`Desplazado a admin: ${c}`));
  return 0;
};

let codigo = 1;
try {
  codigo = await main();
} catch (error) {
  console.error(`Error: ${error.message}`);
} finally {
  rl.close();
  await sequelize.close();
}
process.exit(codigo);
