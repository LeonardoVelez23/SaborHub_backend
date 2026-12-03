import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { RegistroDuplicado } from '../errors/RegistroDuplicado.js';
import { opcional } from './cuentas.js';
import { crearEmisorSesion } from './emisorSesion.js';

/**
 * Ingreso con Google o Apple (DERCAS M1, RF-49 a RF-51, RN-32 a RN-34).
 *
 * La app entra en Firebase Authentication con el proveedor y envía el token
 * de ID; aquí se verifica (`verificador`, firebase/verificadorIdentidad.js)
 * y la cuenta se identifica por (proveedor, uid), nunca solo por el correo:
 * un correo que coincide no une cuentas sin la contraseña (RF-51).
 *
 * Personal: si el correo (verificado por el proveedor) es exactamente el de
 * un empleado, entra como personal con la misma sesión que el login con
 * contraseña (`{token, user}`, JWT de personal, mismo alcance). El personal
 * tiene prioridad sobre un cliente con el mismo correo. Solo se lee: no se
 * crea ni se vincula nada en Empleados, y un correo NO verificado nunca
 * abre una cuenta de personal. Nunca se crea un cliente con el correo de un
 * empleado (`correo_de_personal`). No se registran correos en los logs.
 */

/** `firebase.sign_in_provider` → proveedor guardado. */
export const PROVEEDORES = { 'google.com': 'google', 'apple.com': 'apple' };

/** Edad máxima del inicio de sesión con el proveedor para confirmar sin contraseña (RN-33). */
export const MINUTOS_REAUTENTICACION = 5;

const NOMBRE_PROVEEDOR = { google: 'Google', apple: 'Apple' };

const tokenInvalido = () =>
  new ErrorNegocio('No pudimos verificar tu cuenta de Google o Apple. Vuelve a intentarlo.', 401, {
    codigo: 'token_social_invalido'
  });

const reautenticacion = () =>
  new ErrorNegocio('Vuelve a entrar con Google o Apple para confirmar.', 401, {
    codigo: 'reautenticacion_requerida'
  });

const correoDePersonal = () =>
  new ErrorNegocio('Este correo pertenece a una cuenta del personal. Entra con ella desde Google.', 409, {
    codigo: 'correo_de_personal'
  });

const vincularCuenta = (correo) =>
  new ErrorNegocio('Ya tienes una cuenta con este correo. Escribe tu contraseña para vincularla.', 409, {
    codigo: 'vincular_cuenta',
    datos: { correo }
  });

/**
 * "Ana María Pérez López" → nombres "Ana María", apellidos "Pérez López".
 * Es una propuesta: la app la muestra para que el cliente la corrija (RF-50).
 */
export const separarNombre = (nombre) => {
  const partes = typeof nombre === 'string' ? nombre.trim().split(/\s+/).filter(Boolean) : [];
  if (partes.length === 0) return { nombres: '', apellidos: '' };
  if (partes.length === 1) return { nombres: partes[0], apellidos: '' };
  const enNombres = partes.length >= 4 ? 2 : 1;
  return { nombres: partes.slice(0, enNombres).join(' '), apellidos: partes.slice(enNombres).join(' ') };
};

/** Lo que importa del token de ID ya verificado. */
export const identidadDe = (token) => {
  const firma = token?.firebase?.sign_in_provider;
  const proveedor = PROVEEDORES[firma];
  if (!proveedor) {
    throw new ErrorNegocio('Solo se puede entrar con Google o Apple', 400, { codigo: 'proveedor_no_soportado' });
  }
  const uid = token.firebase?.identities?.[firma]?.[0];
  if ((typeof uid !== 'string' && typeof uid !== 'number') || String(uid).trim() === '') throw tokenInvalido();
  const correo = typeof token.email === 'string' && token.email.trim() ? token.email.trim().toLowerCase() : null;
  return {
    proveedor,
    uid: String(uid),
    correo,
    correoVerificado: token.email_verified === true,
    nombre: typeof token.name === 'string' ? token.name : '',
    autenticadoEn: Number.isFinite(token.auth_time) ? new Date(token.auth_time * 1000) : null
  };
};

const texto = (valor, maximo) => typeof valor === 'string' && valor.trim() !== '' && valor.trim().length <= maximo;

export const crearSocialService = ({
  verificador,
  identidades,
  clientes,
  empleados,
  contrasenias,
  transacciones,
  emitirToken,
  rolDeCargo,
  versionLegal,
  ahora = () => new Date(),
  registro = console
}) => {
  /** Token de ID → identidad. 503 sin Firebase; 401 si no es válido (CA-49). */
  const verificar = async (idToken) => {
    if (!verificador.configurado()) {
      throw new ErrorNegocio('El ingreso con Google o Apple no está disponible por ahora', 503, {
        codigo: 'social_no_disponible'
      });
    }
    if (typeof idToken !== 'string' || !idToken.trim()) {
      throw new ErrorNegocio('Falta el token de Google o Apple (id_token)');
    }
    let token;
    try {
      token = await verificador.verificar(idToken.trim());
    } catch (error) {
      registro.warn(`[Auth social] Token rechazado: ${error.code ?? error.message}`);
      throw tokenInvalido();
    }
    return identidadDe(token);
  };

  const vigente = (cliente) => Boolean(cliente) && !cliente.eliminado_en && !cliente.es_consumidor_final;

  /** Igual que el inicio de sesión con contraseña (RF-02). */
  const emisor = crearEmisorSesion({ emitirToken, rolDeCargo });
  const sesion = emisor.cliente;

  /** Empleado con el correo verificado por el proveedor, o null. */
  const personalDe = (identidad) =>
    identidad.correo && identidad.correoVerificado ? empleados.porCorreo(identidad.correo) : null;

  /** Identidad cuyo cliente ya no existe o fue eliminado: se descarta. */
  const descartarHuerfana = async (existente, t) => {
    if (existente && !vigente(existente.cliente)) {
      await identidades.eliminar(existente.cliente_id, existente.proveedor, t);
    }
  };

  /**
   * Confirma una operación sensible en una cuenta sin contraseña propia
   * (RN-33): un token del mismo cliente emitido hace menos de 5 minutos.
   */
  const confirmarReciente = async (clienteId, idToken, t) => {
    if (typeof idToken !== 'string' || !idToken.trim()) throw reautenticacion();
    const identidad = await verificar(idToken);
    const vinculadas = await identidades.delCliente(clienteId, t);
    const propia = vinculadas.some((v) => v.proveedor === identidad.proveedor && v.uid === identidad.uid);
    const edad = identidad.autenticadoEn ? ahora().getTime() - identidad.autenticadoEn.getTime() : Infinity;
    if (!propia || edad > MINUTOS_REAUTENTICACION * 60 * 1000) throw reautenticacion();
  };

  return {
    confirmarReciente,

    /**
     * Entra como personal si el correo verificado es de un empleado; si no,
     * con una identidad ya vinculada. Si no lo está: 409
     * `vincular_cuenta` si el correo (verificado) ya es de un cliente, o
     * 409 `completar_registro` con lo que el proveedor sabe de la persona.
     */
    entrar: async ({ id_token: idToken } = {}) => {
      const identidad = await verificar(idToken);
      const empleado = await personalDe(identidad);
      if (empleado) return emisor.personal(empleado);
      const existente = await identidades.buscar(identidad.proveedor, identidad.uid);
      if (existente && vigente(existente.cliente)) return sesion(existente.cliente);

      if (identidad.correo && identidad.correoVerificado && (await identidades.clientePorCorreo(identidad.correo))) {
        throw vincularCuenta(identidad.correo);
      }
      throw new ErrorNegocio('Completa tu registro para continuar', 409, {
        codigo: 'completar_registro',
        datos: { ...separarNombre(identidad.nombre), correo: identidad.correo }
      });
    },

    /**
     * Crea la cuenta sin contraseña propia (RF-50, RN-33): se guarda el hash
     * de un valor aleatorio. Mismas reglas que el registro (RF-01).
     */
    registrar: async (datos = {}) => {
      const identidad = await verificar(datos.id_token);
      if (!identidad.correo || !identidad.correoVerificado) {
        throw new ErrorNegocio('Tu cuenta de Google o Apple no tiene un correo verificado');
      }
      const { identificacion, nombres, apellidos, telefono } = datos;
      if (!texto(identificacion, 20) || !texto(nombres, 100) || !texto(apellidos, 100)) {
        throw new ErrorNegocio('Los campos identificacion, nombres y apellidos son obligatorios');
      }
      if (telefono != null && (typeof telefono !== 'string' || telefono.trim().length > 20)) {
        throw new ErrorNegocio('El teléfono no es válido');
      }
      if (datos.acepta_terminos !== true) {
        throw new ErrorNegocio('Debes aceptar los términos y condiciones y la política de protección de datos');
      }
      if (datos.version_legal !== versionLegal) {
        throw new ErrorNegocio('Los términos y condiciones se actualizaron. Revísalos y acéptalos de nuevo.');
      }
      if (await empleados.porCorreo(identidad.correo)) throw correoDePersonal();

      const existente = await identidades.buscar(identidad.proveedor, identidad.uid);
      if (existente && vigente(existente.cliente)) {
        throw new ErrorNegocio('Esta cuenta de Google o Apple ya está registrada. Inicia sesión.', 409, {
          codigo: 'identidad_registrada'
        });
      }
      if (await identidades.clientePorCorreo(identidad.correo)) throw vincularCuenta(identidad.correo);

      const cliente = await transacciones.ejecutar(async (t) => {
        await descartarHuerfana(existente, t);
        try {
          const nuevo = await clientes.crear(
            {
              identificacion: identificacion.trim(),
              nombres: nombres.trim(),
              apellidos: apellidos.trim(),
              correo_electronico: identidad.correo,
              telefono: opcional(telefono),
              contrasenia: await contrasenias.inutilizable(),
              clave_propia: false,
              legal_version: versionLegal,
              legal_aceptado_en: ahora()
            },
            t
          );
          await identidades.crear(
            {
              cliente_id: nuevo.id,
              proveedor: identidad.proveedor,
              uid: identidad.uid,
              correo: identidad.correo,
              vinculado_en: ahora()
            },
            t
          );
          return nuevo;
        } catch (error) {
          if (error instanceof RegistroDuplicado) {
            throw new ErrorNegocio('Ya existe un cliente con esa identificación o correo electrónico');
          }
          throw error;
        }
      });
      return sesion(cliente);
    },

    /**
     * Vincula la identidad al cliente de su correo con la contraseña de esa
     * cuenta (RF-51, CA-48). Después puede entrar de las dos formas.
     */
    vincular: async ({ id_token: idToken, contrasenia } = {}) => {
      const identidad = await verificar(idToken);
      if (typeof contrasenia !== 'string' || !contrasenia) {
        throw new ErrorNegocio('Ingresa tu contraseña para vincular la cuenta');
      }
      const cliente =
        identidad.correo && identidad.correoVerificado ? await identidades.clientePorCorreo(identidad.correo) : null;
      if (!cliente || !(await contrasenias.comparar(contrasenia, cliente.contrasenia))) {
        throw new ErrorNegocio('Credenciales inválidas', 401);
      }

      const existente = await identidades.buscar(identidad.proveedor, identidad.uid);
      if (existente && vigente(existente.cliente)) {
        if (existente.cliente_id === cliente.id) return sesion(cliente);
        throw new ErrorNegocio('Esta cuenta de Google o Apple ya está vinculada a otro cliente', 409, {
          codigo: 'identidad_registrada'
        });
      }

      await transacciones.ejecutar(async (t) => {
        await descartarHuerfana(existente, t);
        try {
          await identidades.crear(
            {
              cliente_id: cliente.id,
              proveedor: identidad.proveedor,
              uid: identidad.uid,
              correo: identidad.correo,
              vinculado_en: ahora()
            },
            t
          );
        } catch (error) {
          if (error instanceof RegistroDuplicado) {
            const nombre = NOMBRE_PROVEEDOR[identidad.proveedor];
            throw new ErrorNegocio(
              `Tu cuenta ya tiene vinculada otra cuenta de ${nombre}. Desvincúlala en Perfil primero.`,
              409,
              { codigo: 'proveedor_ya_vinculado' }
            );
          }
          throw error;
        }
      });
      return sesion(cliente);
    },

    /**
     * Quita un proveedor (RF-51, RN-33). Sin contraseña propia, exige
     * volver a entrar con el proveedor (token de menos de 5 minutos) y no
     * deja quitar el último medio de ingreso. Devuelve los que quedan.
     */
    desvincular: async (clienteId, proveedor, { id_token: idToken } = {}) => {
      if (!NOMBRE_PROVEEDOR[proveedor]) {
        throw new ErrorNegocio('Proveedor no válido: usa google o apple', 400, { codigo: 'proveedor_no_soportado' });
      }
      return transacciones.ejecutar(async (t) => {
        const cliente = await clientes.bloquear(clienteId, t);
        if (!vigente(cliente)) throw new ErrorNegocio('Cliente no encontrado', 404);
        const vinculadas = await identidades.delCliente(clienteId, t);
        if (!vinculadas.some((v) => v.proveedor === proveedor)) {
          throw new ErrorNegocio(`No tienes una cuenta de ${NOMBRE_PROVEEDOR[proveedor]} vinculada`, 404);
        }
        if (!cliente.clave_propia) {
          if (vinculadas.length <= 1) {
            throw new ErrorNegocio(
              'Es tu única forma de entrar. Crea una contraseña con "¿Olvidaste tu contraseña?" antes de desvincularla.',
              400,
              { codigo: 'ultimo_medio_ingreso' }
            );
          }
          await confirmarReciente(clienteId, idToken, t);
        }
        await identidades.eliminar(clienteId, proveedor, t);
        return vinculadas.filter((v) => v.proveedor !== proveedor).map((v) => v.proveedor);
      });
    }
  };
};
