import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { RegistroDuplicado } from '../errors/RegistroDuplicado.js';
import { alcanceDe } from './alcance.js';
import { abiertaEn, validarHorario } from './horario.js';
import { SIN_AVISOS } from './avisoCatalogoService.js';
import { SIN_TIEMPOS } from './tiempoEstimadoService.js';
import { TIEMPO_BASE_MIN } from './tiempoEstimado.js';
import { ahoraLocal } from '../utils/reloj.js';
import * as membresia from './membresia.js';
import { promedioDe } from './calificaciones.js';
import { estadoDePausa, pausaDe } from './pausa.js';
import { resumenEnvioPublico, validarConfiguracionEnvio } from './reglasEnvio.js';
import { CLAVES_COCINA, MAX_ETIQUETAS_COCINA } from '../utils/cocinas.js';

/** Texto obligatorio recortado, con largo máximo. */
export const textoObligatorio = (valor, campo, max) => {
  const limpio = typeof valor === 'string' ? valor.trim() : '';
  if (!limpio) throw new ErrorNegocio(`${campo} es obligatorio`);
  if (limpio.length > max) throw new ErrorNegocio(`${campo} admite como máximo ${max} caracteres`);
  return limpio;
};

/** Texto opcional: undefined = no cambia; null o '' = vaciar. */
export const textoOpcional = (valor, campo, max) => {
  if (valor === undefined) return undefined;
  if (valor === null || (typeof valor === 'string' && !valor.trim())) return null;
  return textoObligatorio(valor, campo, max);
};

const sinIndefinidos = (datos) => Object.fromEntries(Object.entries(datos).filter(([, v]) => v !== undefined));

/** RN-75: opcional; null o vacío lo borra; de 10 a 255 caracteres de A-Z, a-z, 0-9, _ y -. */
export const googlePlaceIdDe = (valor) => {
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  if (typeof valor !== 'string') throw new ErrorNegocio('google_place_id debe ser texto');
  const limpio = valor.trim();
  if (!limpio) return null;
  if (!/^[A-Za-z0-9_-]{10,255}$/.test(limpio)) {
    throw new ErrorNegocio(
      'google_place_id no es válido: use de 10 a 255 caracteres entre letras, números, guion y guion bajo, sin espacios'
    );
  }
  return limpio;
};

/**
 * Etiquetas de cocina: undefined = no cambia; null = ninguna; si no, un arreglo
 * de claves del catálogo (utils/cocinas.js), sin repetidos y con un máximo.
 */
export const etiquetasCocinaDe = (valor) => {
  if (valor === undefined) return undefined;
  if (valor === null) return [];
  if (!Array.isArray(valor)) throw new ErrorNegocio('etiquetas_cocina debe ser una lista de etiquetas');
  if (valor.length > MAX_ETIQUETAS_COCINA) {
    throw new ErrorNegocio(`etiquetas_cocina admite como máximo ${MAX_ETIQUETAS_COCINA} etiquetas`);
  }
  const invalida = valor.find((e) => typeof e !== 'string' || !CLAVES_COCINA.includes(e));
  if (invalida !== undefined) {
    throw new ErrorNegocio(`Etiqueta de cocina inválida: ${String(invalida)} (usa ${CLAVES_COCINA.join(', ')})`);
  }
  if (new Set(valor).size !== valor.length) throw new ErrorNegocio('etiquetas_cocina no admite etiquetas repetidas');
  return [...valor];
};

const ESTADOS = ['activo', 'suspendido'];

const coordenada = (valor, campo, limite) => {
  if (valor === null) return null;
  if (typeof valor !== 'number' || !Number.isFinite(valor) || Math.abs(valor) > limite) {
    throw new ErrorNegocio(`${campo} debe ser un número entre -${limite} y ${limite}`);
  }
  return valor;
};

/**
 * Latitud y longitud van juntas: ninguna (no cambian), las dos con número o
 * las dos en null (se borran). Una sola, o una null y otra no, es 400.
 */
export const coordenadasDe = ({ latitud, longitud }) => {
  if (latitud === undefined && longitud === undefined) return {};
  if (latitud === undefined || longitud === undefined || (latitud === null) !== (longitud === null)) {
    throw new ErrorNegocio('latitud y longitud se envían juntas: las dos con valor o las dos en null');
  }
  return { latitud: coordenada(latitud, 'latitud', 90), longitud: coordenada(longitud, 'longitud', 180) };
};

/**
 * Restaurantes (RF-35). Solo el superadmin los crea, suspende o reactiva
 * (RN-24); el administrador de un restaurante edita sus datos de contacto.
 */
export const crearRestauranteService = ({
  restaurantes,
  avisos = SIN_AVISOS,
  reloj = () => new Date(),
  hoy = () => ahoraLocal().fecha
}) => {
  const nivel = (usuario) => alcanceDe(usuario).nivel;

  /** Plataforma: todos; el resto del personal, solo el suyo. */
  const filtroDe = (usuario) => (nivel(usuario) === 'plataforma' ? {} : { id: usuario.restaurante_id ?? null });

  const soloSuperadmin = (usuario) => {
    if (nivel(usuario) !== 'plataforma') {
      throw new ErrorNegocio('Solo el administrador de la plataforma puede hacer esto', 403);
    }
  };

  /** Lo que se publica de un restaurante: sus datos más membresía y total de sucursales. */
  const publico = (fila) => {
    const datos = fila.toJSON ? fila.toJSON() : { ...fila };
    return {
      ...datos,
      membresia_vence_en: datos.membresia_vence_en ?? null,
      suspension_origen: datos.suspension_origen ?? null,
      ...membresia.resumenMembresia(datos.membresia_vence_en, hoy()),
      sucursales_total: Number(datos.sucursales_total ?? 0)
    };
  };

  const datosDe = (entrada, { nuevo }) => {
    const { nombre, ruc, telefono, correo_electronico } = entrada;
    const datos = {
      nombre: nuevo || nombre !== undefined ? textoObligatorio(nombre, 'nombre', 150) : undefined,
      ruc: textoOpcional(ruc, 'ruc', 13),
      telefono: textoOpcional(telefono, 'telefono', 20),
      correo_electronico: textoOpcional(correo_electronico, 'correo_electronico', 150)?.toLowerCase(),
      etiquetas_cocina: etiquetasCocinaDe(entrada.etiquetas_cocina)
    };
    if (datos.ruc && !/^\d{13}$/.test(datos.ruc)) throw new ErrorNegocio('El RUC debe tener 13 dígitos');
    if (datos.correo_electronico && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.correo_electronico)) {
      throw new ErrorNegocio('correo_electronico no es válido');
    }
    return sinIndefinidos(datos);
  };

  const unico = async (operacion) => {
    try {
      return await operacion();
    } catch (error) {
      if (error instanceof RegistroDuplicado) throw new ErrorNegocio('Ya existe un restaurante con ese RUC');
      throw error;
    }
  };

  return {
    /** `estadoMembresia` (opcional) filtra por sin_fecha, al_dia, por_vencer o vencida. */
    listar: async (usuario, estadoMembresia) => {
      const buscado = membresia.filtroDe(estadoMembresia);
      const lista = (await restaurantes.listar(filtroDe(usuario))).map(publico);
      return buscado ? lista.filter((r) => r.membresia_estado === buscado) : lista;
    },

    obtener: async (id, usuario) => {
      const restaurante = await restaurantes.buscar(id, filtroDe(usuario));
      if (!restaurante) throw new ErrorNegocio('Restaurante no encontrado', 404);
      return publico(restaurante);
    },

    /** Estado del restaurante vigente de la sesión, para que su personal vea el aviso de suspensión. */
    estadoPropio: async (usuario) => {
      const restaurante = usuario.restaurante_id
        ? await restaurantes.buscar(usuario.restaurante_id, filtroDe(usuario))
        : null;
      if (!restaurante) throw new ErrorNegocio('Sin restaurante asignado', 404);
      const { id, nombre, estado, motivo_suspension, suspendido_en, suspension_origen } = restaurante;
      return {
        id,
        nombre,
        estado,
        motivo_suspension: motivo_suspension ?? null,
        suspendido_en: suspendido_en ?? null,
        suspension_origen: suspension_origen ?? null,
        ...membresia.resumenMembresia(restaurante.membresia_vence_en, hoy())
      };
    },

    crear: async (usuario, entrada) => {
      soloSuperadmin(usuario);
      const creado = await unico(() => restaurantes.crear(datosDe(entrada, { nuevo: true })));
      return publico(await restaurantes.buscar(creado.id, {}));
    },

    /** Suma meses a la membresía (solo superadmin): desde el vencimiento si sigue vigente, si no desde hoy. */
    renovarMembresia: async (id, usuario, entrada = {}) => {
      soloSuperadmin(usuario);
      const meses = membresia.mesesDe(entrada.meses);
      const restaurante = await restaurantes.buscar(id, filtroDe(usuario));
      if (!restaurante) throw new ErrorNegocio('Restaurante no encontrado', 404);
      const nueva = membresia.renovar(restaurante.membresia_vence_en, hoy(), meses);
      // Una suspensión por membresía se levanta sola al quedar vigente; la manual no.
      const reactivacion = membresia.reactivacionPorRenovacion(restaurante, nueva, hoy());
      await restaurantes.actualizar(restaurante, { membresia_vence_en: nueva, ...reactivacion });
      if (reactivacion.estado) avisos.restaurante(restaurante.id);
      return publico(await restaurantes.buscar(restaurante.id, {}));
    },

    /** Datos: superadmin o su administrador. Estado: solo el superadmin. */
    actualizar: async (id, usuario, entrada) => {
      if (!['plataforma', 'restaurante'].includes(nivel(usuario))) {
        throw new ErrorNegocio('Solo el administrador del restaurante puede editarlo', 403);
      }
      const restaurante = await restaurantes.buscar(id, filtroDe(usuario));
      if (!restaurante) throw new ErrorNegocio('Restaurante no encontrado', 404);
      const datos = datosDe(entrada, { nuevo: false });
      if (entrada.estado !== undefined) {
        soloSuperadmin(usuario);
        if (!ESTADOS.includes(entrada.estado)) throw new ErrorNegocio('estado debe ser activo o suspendido');
        datos.estado = entrada.estado;
      }
      if (entrada.motivo_suspension !== undefined) {
        soloSuperadmin(usuario);
        const suspendido = (datos.estado ?? restaurante.estado) === 'suspendido';
        if (!suspendido) throw new ErrorNegocio('motivo_suspension solo aplica a un restaurante suspendido');
        datos.motivo_suspension = textoObligatorio(entrada.motivo_suspension, 'motivo_suspension', 500);
      }
      if (entrada.membresia_vence_en !== undefined) {
        soloSuperadmin(usuario);
        datos.membresia_vence_en = membresia.vencimientoDe(entrada.membresia_vence_en);
      }
      if (datos.estado === 'activo') {
        datos.motivo_suspension = null;
        datos.suspendido_en = null;
        datos.suspension_origen = null;
      } else if (datos.estado === 'suspendido' && restaurante.estado !== 'suspendido') {
        datos.suspendido_en = reloj();
        datos.suspension_origen = 'manual';
      } else if (datos.estado === undefined && datos.membresia_vence_en !== undefined) {
        // Cambiar el vencimiento a una fecha vigente levanta la suspensión por membresía.
        Object.assign(datos, membresia.reactivacionPorRenovacion(restaurante, datos.membresia_vence_en, hoy()));
      }
      const actualizado = await unico(() => restaurantes.actualizar(restaurante, datos));
      // Nombre o estado del restaurante se ven en el menú de cada sucursal.
      avisos.restaurante(restaurante.id);
      return publico(await restaurantes.buscar(actualizado.id, {}));
    }
  };
};

/**
 * Sucursales (RF-36, RF-37). Las crean el superadmin (en cualquier
 * restaurante) y el administrador de restaurante (en el suyo), con su
 * ubicación. El admin de una sucursal solo cambia su teléfono y horario.
 */
/** Niveles que crean sucursales → de qué restaurante. Un nivel nuevo es una entrada. */
export const RESTAURANTE_AL_CREAR_SUCURSAL = Object.freeze({
  plataforma: (_alcance, entrada) => entrada.restaurante_id,
  restaurante: (alcance) => alcance.restauranteId
});

export const crearSucursalService = ({
  sucursales,
  reloj,
  ahora = () => new Date(),
  avisos = SIN_AVISOS,
  calificaciones = null,
  tiempos = SIN_TIEMPOS
}) => {
  const nivel = (usuario) => alcanceDe(usuario).nivel;

  /** Resumen de calificaciones por sucursal: Map(sucursal_id → {total, suma}). */
  const resumenes = async () =>
    new Map(((await calificaciones?.resumenPorSucursal()) ?? []).map((r) => [r.sucursal_id, r]));

  /**
   * Lo que ve el cliente: si atiende ahora, las etiquetas de cocina de su
   * restaurante, su calificación promedio (1 decimal) con el total y su
   * configuración pública de envíos (`envio` o null).
   */
  const publica = (fila, resumen = new Map(), estimar = () => TIEMPO_BASE_MIN) => {
    const {
      restaurante,
      envio_activo: _ea,
      envio_radio_km: _er,
      envio_costo: _ec,
      envio_minimo: _em,
      envio_minutos_extra: _et,
      ...datos
    } = fila.toJSON ? fila.toJSON() : { ...fila };
    const { total = 0, suma = 0 } = resumen.get(datos.id) ?? {};
    return {
      ...datos,
      ...estadoDePausa(datos, ahora()),
      envio: resumenEnvioPublico(fila),
      restaurante: restaurante && { id: restaurante.id, nombre: restaurante.nombre },
      etiquetas_cocina: restaurante?.etiquetas_cocina ?? [],
      calificacion_promedio: promedioDe(suma, total),
      calificaciones_total: total,
      abierta: abiertaEn(datos.horario, reloj()),
      tiempo_estimado_min: estimar(datos.id)
    };
  };

  const unico = async (operacion) => {
    try {
      return await operacion();
    } catch (error) {
      if (error instanceof RegistroDuplicado) {
        throw new ErrorNegocio('Ya existe una sucursal con ese nombre en el restaurante');
      }
      throw error;
    }
  };

  const datosDe = (entrada, { nuevo, actual = {} }) => {
    const { nombre, direccion, telefono, horario, activa, payphone_store_id, google_place_id } = entrada;
    if (activa !== undefined && typeof activa !== 'boolean') throw new ErrorNegocio('activa debe ser true o false');
    const coords = coordenadasDe(entrada);
    const envio = validarConfiguracionEnvio({ ...entrada, ...coords }, actual);
    return sinIndefinidos({
      nombre: nuevo || nombre !== undefined ? textoObligatorio(nombre, 'nombre', 150) : undefined,
      direccion: nuevo || direccion !== undefined ? textoObligatorio(direccion, 'direccion', 255) : undefined,
      telefono: textoOpcional(telefono, 'telefono', 20),
      horario: horario === undefined ? undefined : validarHorario(horario),
      activa,
      payphone_store_id: textoOpcional(payphone_store_id, 'payphone_store_id', 100),
      google_place_id: googlePlaceIdDe(google_place_id),
      ...coords,
      ...envio
    });
  };

  const pausar = async (id, usuario, entrada = {}) => {
    const sucursal = await sucursales.buscar(id, alcanceDe(usuario));
    if (!sucursal) throw new ErrorNegocio('Sucursal no encontrada', 404);
    await sucursales.actualizar(sucursal, pausaDe(entrada, ahora()));
    avisos.sucursal(sucursal.id);
    return { id: sucursal.id, ...estadoDePausa(sucursal, ahora()) };
  };

  return {
    listarPublicas: async () => {
      const [resumen, estimar] = await Promise.all([resumenes(), tiempos.estimador()]);
      return (await sucursales.listarPublicas()).map((s) => publica(s, resumen, estimar));
    },

    obtenerPublica: async (id) => {
      const sucursal = await sucursales.buscarPublica(id);
      if (!sucursal) throw new ErrorNegocio('Sucursal no encontrada', 404);
      return publica(sucursal, await resumenes(), await tiempos.estimador());
    },

    listar: async (usuario) =>
      (await sucursales.listar(alcanceDe(usuario))).map((fila) => ({
        ...(fila.toJSON ? fila.toJSON() : fila),
        ...estadoDePausa(fila, ahora())
      })),

    /**
     * Pausa los pedidos en línea (RF-100): `minutos` 10, 20, 30 o 60 con un
     * `motivo` opcional; `minutos: null` reanuda. Fuera del alcance: 404.
     */
    pausar,
    reanudar: (id, usuario) => pausar(id, usuario, { minutos: null }),

    crear: async (usuario, entrada) => {
      const alcance = alcanceDe(usuario);
      const restauranteDe = RESTAURANTE_AL_CREAR_SUCURSAL[alcance.nivel];
      if (!restauranteDe) throw new ErrorNegocio('Solo el administrador del restaurante crea sucursales', 403);
      const restauranteId = restauranteDe(alcance, entrada);
      if (!restauranteId || !(await sucursales.restauranteExiste(restauranteId))) {
        throw new ErrorNegocio('restaurante_id es obligatorio: indica de qué restaurante');
      }
      return unico(() => sucursales.crear({ ...datosDe(entrada, { nuevo: true }), restaurante_id: restauranteId }));
    },

    actualizar: async (id, usuario, entrada) => {
      const sucursal = await sucursales.buscar(id, alcanceDe(usuario));
      if (!sucursal) throw new ErrorNegocio('Sucursal no encontrada', 404);
      const datos = datosDe(entrada, { nuevo: false, actual: sucursal });
      if (nivel(usuario) === 'sucursal') {
        const permitidos = [
          'telefono',
          'horario',
          'envio_activo',
          'envio_radio_km',
          'envio_costo',
          'envio_minimo',
          'envio_minutos_extra'
        ];
        const otros = Object.keys(datos).filter((campo) => !permitidos.includes(campo));
        if (otros.length) {
          throw new ErrorNegocio(
            'El administrador de la sucursal solo cambia su teléfono, horario y configuración de envío',
            403
          );
        }
      }
      const actualizada = await unico(() => sucursales.actualizar(sucursal, datos));
      avisos.sucursal(sucursal.id);
      return actualizada;
    }
  };
};
