import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { CARGO_SUPERADMIN } from '../utils/roles.js';
import { validarPolitica } from './cuentas.js';

/** Cargo al que pasa un superadmin desplazado (sin ubicación: no ve nada hasta que alguien lo reubique). */
export const CARGO_DESPLAZADO = 'admin';

/** Lugar del superadmin: toda la plataforma, sin restaurante ni sucursal. */
const PLATAFORMA = Object.freeze({ restaurante_id: null, sucursal_id: null });

const normalizar = (correo) => correo?.trim().toLowerCase();

/**
 * Administración del único superadmin de la plataforma (se usa desde
 * `scripts/asignar-superadmin.js`; la API nunca lo asigna). Sin Sequelize:
 * recibe el repositorio de empleados y el hash de contraseñas.
 */
export const crearSuperadminService = ({ empleados, contrasenias }) => {
  const servicio = {
  /** Qué pasaría con ese correo: el empleado (o null) y los demás superadmins. */
  planificar: async (correo) => {
    const email = normalizar(correo);
    if (!email) throw new ErrorNegocio('Indica el correo del superadmin');
    const existente = await empleados.porCorreo(email);
    const actuales = await empleados.conCargo(CARGO_SUPERADMIN);
    return {
      correo: email,
      existente,
      actuales,
      otros: actuales.filter((e) => !existente || e.id !== existente.id)
    };
  },

  /**
   * Deja a ese correo como superadmin. Si hay otro superadmin, no toca a
   * nadie salvo con `unico` (los otros pasan al cargo `admin` sin
   * restaurante ni sucursal: no se borran ni ven datos) o `adicional` (se
   * suma uno más; para otra cuenta de la misma dueña). Primero se escribe
   * el nuevo, luego se desplaza a los otros: un fallo a medias deja dos
   * superadmins, nunca ninguno.
   * @param {{ correo: string, unico?: boolean, adicional?: boolean, datos?: object }} peticion `datos` solo si el empleado no existe.
   */
  asignar: async ({ correo, unico = false, adicional = false, datos }) => {
    if (unico && adicional) throw new ErrorNegocio('Usa --unico o --adicional, no los dos');
    const plan = await servicio.planificar(correo);
    if (plan.otros.length && !unico && !adicional) {
      throw new ErrorNegocio(
        `Ya hay otro superadmin (${plan.otros.map((e) => e.correo_electronico).join(', ')}). Usa --adicional para sumar este o --unico para desplazar al otro al cargo ${CARGO_DESPLAZADO}.`
      );
    }

    let empleado = plan.existente;
    if (empleado) {
      await empleados.actualizar(empleado, { cargo: CARGO_SUPERADMIN, ...PLATAFORMA });
    } else {
      const { identificacion, nombres, apellidos, contrasenia } = datos ?? {};
      if (!identificacion?.trim() || !nombres?.trim() || !apellidos?.trim() || !contrasenia) {
        throw new ErrorNegocio('Para crear el empleado faltan identificación, nombres, apellidos o contraseña');
      }
      validarPolitica(contrasenia);
      empleado = await empleados.crear({
        identificacion: identificacion.trim(),
        nombres: nombres.trim(),
        apellidos: apellidos.trim(),
        correo_electronico: plan.correo,
        cargo: CARGO_SUPERADMIN,
        contrasenia: await contrasenias.hash(contrasenia),
        ...PLATAFORMA
      });
    }

    const desplazados = [];
    if (unico) {
      for (const otro of plan.otros) {
        const fila = await empleados.porCorreo(otro.correo_electronico);
        await empleados.actualizar(fila, { cargo: CARGO_DESPLAZADO, ...PLATAFORMA });
        desplazados.push(otro.correo_electronico);
      }
    }
    return { empleado, creado: !plan.existente, desplazados };
  }
  };
  return servicio;
};
