import { GRUPO, ROL } from '../utils/roles.js';
import { CLAVES_COCINA } from '../utils/cocinas.js';
/**
 * Contrato de la API (OpenAPI 3.1). Se sirve en GET /api/v1/openapi.json y
 * se puede abrir en https://editor.swagger.io (File → Import URL).
 *
 * tests/openapi.test.js comprueba que cada ruta de src/routes esté aquí y
 * que aquí no haya rutas que no existen: al agregar o quitar un endpoint,
 * actualizar este archivo.
 *
 * Extensiones propias:
 * - x-roles: roles que pueden llamar al endpoint (además del token).
 * - x-reglas: reglas de negocio que aplica (ver DERCAS).
 */

const ref = (nombre) => ({ $ref: `#/components/schemas/${nombre}` });
const lista = (schema) => ({ type: 'array', items: schema });
const json = (schema) => ({ 'application/json': { schema } });

/** Respuesta `{success: true, message?, data}`. */
const ok = (descripcion, data, status = '200') => ({
  [status]: {
    description: descripcion,
    content: json({
      type: 'object',
      required: ['success'],
      properties: {
        success: { const: true },
        message: { type: 'string' },
        ...(data ? { data } : {})
      }
    })
  }
});

const error = (status, descripcion) => ({
  [status]: { description: descripcion, content: json(ref('Error')) }
});

const E400 = error('400', 'Datos inválidos o regla de negocio incumplida (el mensaje explica el motivo)');
const E401 = error('401', 'Sin token, token inválido o vencido, o usuario eliminado');
const E403 = error('403', 'El rol no tiene permiso o el recurso es de otro usuario');
const E404 = error('404', 'No encontrado');
/** Cabecera de Firebase App Check en las rutas que solo usa la app (RNF-24, RN-36). */
const APP_CHECK = {
  name: 'X-Firebase-AppCheck',
  in: 'header',
  required: false,
  schema: { type: 'string' },
  description:
    'Token de Firebase App Check. Con APP_CHECK_MODO=exigir es obligatorio: sin un token válido responde 401 con `codigo: app_check` (no cierra la sesión). En POST /clientes no aplica al personal con sesión.'
};
const E429 = error('429', 'Demasiados intentos (límite de /auth)');

const protegido = (roles) => ({
  security: [{ bearer: [] }],
  ...(roles ? { 'x-roles': roles } : {})
});

const idParam = (nombre = 'id') => ({
  name: nombre,
  in: 'path',
  required: true,
  schema: { type: 'integer', minimum: 1 }
});

const cuerpo = (schema, requerido = true) => ({
  requestBody: { required: requerido, content: json(schema) }
});


const SUCURSAL_QUERY = {
  name: 'sucursal_id',
  in: 'query',
  description: 'Solo los de esa sucursal (menú de la sucursal elegida). Sin él, todos.',
  schema: { type: 'integer', minimum: 1 }
};
const SUCURSAL_DESTINO = {
  type: 'integer',
  description: 'Solo para admin_restaurante y superadmin (obligatorio para ellos): sucursal donde se crea. El resto del personal usa la suya y este campo se ignora.'
};

const pagina = (descripcion) => ({
  servers: [{ url: '/' }],
  responses: { 200: { description: descripcion, content: { 'text/html': {} } } }
});

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'SaborHub API',
    version: '1.0.0',
    description: [
      'API REST de SaborHub (logrod_backend): plataforma de pedidos a restaurantes.',
      '',
      '**Formato**: JSON. Toda respuesta trae `success` (boolean) y casi siempre `message`; los datos van en `data`.',
      'Excepción: `POST /auth/login` y `POST /auth/biometrico` devuelven `token` y `user` en la raíz.',
      '',
      '**Autenticación**: cabecera `Authorization: Bearer <JWT>`. El rol se vuelve a leer de la base en cada petición.',
      'JWT del cliente: 20 minutos fijos desde el login; del personal: 8 horas. Sin renovación.',
      '',
      '**Alcance del personal (RN-21)**: cada empleado ve y modifica solo lo de su sucursal; el cargo `admin_restaurante`, todas las sucursales de su restaurante; `superadmin`, toda la plataforma (ambos tienen el rol admin).',
      '**Clientes por restaurante (RN-26 a RN-28)**: la cuenta, los términos y la política de privacidad son de la plataforma SaborHub y se aceptan una vez al registrarse; el primer pedido en un restaurante afilia al cliente sin pasos extra, y cada restaurante ve solo a los clientes que le han pedido (`/afiliaciones`). Solo el propio cliente o el superadmin modifican la cuenta.',
      'El alcance sale de la base, nunca de la petición. Un pedido, pago, producto, categoría o empleado fuera del alcance responde 404, como si no existiera.',
      '',
      '**Importes**: números con 2 decimales (`precio`, `valor_total`, `subtotal`, `valor`). Moneda USD.',
      '**Fechas**: `fecha` y `hora` del pedido en zona America/Guayaquil (`AAAA-MM-DD`, `HH:mm:ss`); el resto en ISO 8601 UTC.',
      '**Textos**: se guardan y devuelven tal cual (sin HTML escapado); cada cliente escapa al mostrar.',
      '',
      '**Caché**: los GET públicos del catálogo y los textos legales (marcados `x-cache: no-cache`) devuelven `ETag` y `Cache-Control: no-cache`: el cliente guarda la respuesta y la revalida con `If-None-Match`; si no cambió, responde 304 sin cuerpo. El resto de /api/v1 lleva `Cache-Control: no-store`.',
      '**Aviso de catálogo (FCM)**: cuando cambia el menú de una sucursal (productos, categorías, stock por pedidos, datos de la sucursal o de su restaurante) el servidor envía, como mucho una vez cada 10 s, un mensaje de datos silencioso al topic `sucursal_<id>` con `{tipo: "catalogo", sucursal_id: "<id>"}`. La app se suscribe al topic de la sucursal elegida y recarga con If-None-Match.'
    ].join('\n')
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: {
      bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }
    },
    schemas: {
      Error: {
        type: 'object',
        required: ['success', 'message'],
        properties: {
          success: { const: false },
          message: { type: 'string' },
          codigo: {
            type: 'string',
            description: 'Solo en algunos errores, para reaccionar sin depender del texto.'
          },
          data: {
            type: 'object',
            description: 'Datos del error con `codigo`.'
          }
        }
      },
      Afiliacion: {
        type: 'object',
        description: 'Afiliación del cliente a un restaurante (RF-43): registra que le pidió a ese restaurante, que por eso lo ve (RN-26). La crea el primer pedido (`origen` pedido).',
        properties: {
          restaurante_id: { type: 'integer' },
          estado: { enum: ['activo', 'bloqueado', 'retirado'] },
          origen: { enum: ['app', 'presencial', 'pedido'] },
          legal_version: { type: 'string' },
          afiliado_en: { type: 'string', format: 'date-time' },
          bloqueado_en: { type: ['string', 'null'], format: 'date-time' },
          motivo_bloqueo: { type: ['string', 'null'] },
          restaurante: {
            type: 'object',
            description: 'Solo en GET /afiliaciones',
            properties: { id: { type: 'integer' }, nombre: { type: 'string' }, estado: { enum: ['activo', 'suspendido'] } }
          }
        }
      },
      Rol: { enum: ['cliente', 'admin', 'empleado', 'cajero', 'cocinero', 'mesero', 'repartidor'] },
      EstadoPedido: { enum: ['solicitado', 'confirmado', 'en preparación', 'listo', 'en camino', 'entregado', 'cancelado'] },
      Modalidad: { enum: ['presencial', 'en línea', 'domicilio'] },
      MetodoPago: { enum: ['efectivo', 'tarjeta', 'transferencia'] },
      EstadoPago: { enum: ['pendiente', 'aprobado', 'rechazado', 'reembolsado'] },
      Contrasenia: {
        type: 'string',
        minLength: 8,
        description: 'Al menos 8 caracteres, una mayúscula, un número y un carácter especial (RNF-05).'
      },
      Horario: {
        type: ['object', 'null'],
        description: 'Tramos por día (domingo, lunes, martes, miercoles, jueves, viernes, sabado), hora local del restaurante. Día sin entrada: cerrado. null: sin horario (no se restringe por hora).',
        additionalProperties: lista({ type: 'array', items: { type: 'string', pattern: '^\\d{2}:\\d{2}$' }, minItems: 2, maxItems: 2 }),
        example: { lunes: [['07:00', '16:00']], sabado: [['08:00', '12:00']] }
      },
      EtiquetasCocina: {
        type: 'array',
        maxItems: 5,
        uniqueItems: true,
        items: { enum: CLAVES_COCINA },
        description: 'Etiquetas de cocina del restaurante (catálogo fijo, máx. 5, sin repetidos). Solo superadmin y el admin_restaurante del propio restaurante las cambian (PUT /restaurantes/{id}); null o [] las borra. 400 si alguna no es del catálogo.'
      },
      Restaurante: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          nombre: { type: 'string', maxLength: 150 },
          ruc: { type: ['string', 'null'], pattern: '^\\d{13}$' },
          telefono: { type: ['string', 'null'] },
          correo_electronico: { type: ['string', 'null'] },
          estado: { enum: ['activo', 'suspendido'] },
          suspension_origen: { enum: ['manual', 'membresia', null], description: 'Quién suspendió: superadmin (manual) o el sistema por membresía vencida (se levanta sola al renovar). Null si está activo.' },
          motivo_suspension: { type: ['string', 'null'], maxLength: 500, description: 'Mensaje del superadmin al suspender (p. ej. falta de pago). Solo en la gestión; nunca en GET /sucursales.' },
          suspendido_en: { type: ['string', 'null'], format: 'date-time' },
          membresia_vence_en: { type: ['string', 'null'], format: 'date', description: 'Vencimiento de la membresía (AAAA-MM-DD, hora de Ecuador). Solo en la gestión; nunca en GET /sucursales.' },
          membresia_estado: { enum: ['sin_fecha', 'al_dia', 'por_vencer', 'vencida'], description: 'vencida: antes de hoy; por_vencer: de hoy a 7 días; al_dia: más de 7 días; sin_fecha: sin vencimiento.' },
          membresia_dias_restantes: { type: ['integer', 'null'], description: 'Días hasta el vencimiento; negativo si ya venció.' },
          sucursales_total: { type: 'integer' },
          etiquetas_cocina: ref('EtiquetasCocina'),
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' }
        }
      },
      Sucursal: {
        type: 'object',
        description: 'Vista de gestión (incluye inactivas y la tienda de Payphone).',
        properties: {
          id: { type: 'integer' },
          restaurante_id: { type: 'integer' },
          nombre: { type: 'string', maxLength: 150, description: 'Único en el restaurante.' },
          direccion: { type: 'string', maxLength: 255 },
          telefono: { type: ['string', 'null'] },
          horario: ref('Horario'),
          activa: { type: 'boolean' },
          payphone_store_id: { type: ['string', 'null'] },
          google_place_id: { type: ['string', 'null'], pattern: '^[A-Za-z0-9_-]{10,255}$', description: 'RN-75: identificador de Google Maps (RF-88). Opcional; null o vacío lo borra; se recortan espacios. Solo admin_restaurante y superadmin (403 al admin de sucursal); 400 si no cumple.' },
          pausada_hasta: { type: ['string', 'null'], format: 'date-time', description: 'Pausa de pedidos en línea vigente hasta esa hora (RF-100); null si no hay o ya venció.' },
          motivo_pausa: { type: ['string', 'null'], maxLength: 80, description: 'Motivo de la pausa vigente; null sin pausa.' },
          latitud: { type: ['number', 'null'], description: 'Ubicación del local (grados decimales); null si no se ha registrado.' },
          longitud: { type: ['number', 'null'], description: 'Ubicación del local; null si no se ha registrado.' },
          envio_activo: { type: 'boolean', description: 'M14: si la sucursal acepta pedidos a domicilio.' },
          envio_radio_km: { type: ['number', 'null'], minimum: 0.1, maximum: 50, description: 'Radio de cobertura en km (0.1 a 50).' },
          envio_costo: { type: 'number', minimum: 0, maximum: 1000, description: 'Costo fijo de envío en USD (0 a 1000).' },
          envio_minimo: { type: 'number', minimum: 0, maximum: 1000, description: 'Subtotal mínimo de productos para pedir a domicilio (0 a 1000).' },
          envio_minutos_extra: { type: 'integer', minimum: 0, maximum: 180, description: 'Minutos adicionales estimados para el traslado (0 a 180).' },
          restaurante: { type: 'object', properties: { id: { type: 'integer' }, nombre: { type: 'string' }, estado: { type: 'string' } } }
        }
      },
      SucursalPublica: {
        type: 'object',
        description: 'Lo que ve el cliente en la app (RF-37).',
        properties: {
          id: { type: 'integer' },
          restaurante_id: { type: 'integer' },
          nombre: { type: 'string' },
          direccion: { type: 'string' },
          telefono: { type: ['string', 'null'] },
          horario: ref('Horario'),
          latitud: { type: ['number', 'null'], description: 'Grados decimales; null si no se ha registrado. Con ella la app elige la sucursal más cercana (la ubicación del usuario no se envía).' },
          longitud: { type: ['number', 'null'], description: 'Ubicación del local; null si no se ha registrado.' },
          google_place_id: { type: ['string', 'null'], description: 'Identificador de Google Maps (RN-75); null = la app no muestra enlaces a Google.' },
          pausada_hasta: { type: ['string', 'null'], format: 'date-time', description: 'Pausa de pedidos en línea vigente hasta esa hora (RF-100); null si no hay o ya venció.' },
          motivo_pausa: { type: ['string', 'null'], maxLength: 80, description: 'Motivo de la pausa vigente; null sin pausa.' },
          envio: {
            type: ['object', 'null'],
            description: 'null si el envío a domicilio está desactivado en esta sucursal; si está activo, sus parámetros.',
            properties: {
              radio_km: { type: 'number' },
              costo: { type: 'number' },
              minimo: { type: 'number' },
              minutos_extra: { type: 'integer' }
            }
          },
          abierta: { type: 'boolean', description: 'Si atiende ahora según su horario (RN-22).' },
          tiempo_estimado_min: { type: 'integer', minimum: 5, maximum: 90, description: 'Minutos estimados de preparación: mediana de sus últimos 20 pedidos listos en 14 días (15 con menos de 3) + 2 por pedido en cola.' },
          etiquetas_cocina: { ...ref('EtiquetasCocina'), description: 'Etiquetas de cocina de su restaurante ([] si no tiene).' },
          calificacion_promedio: { type: ['number', 'null'], minimum: 1, maximum: 5, description: 'Promedio de las estrellas de la sucursal, 1 decimal; null si aún no tiene calificaciones.' },
          calificaciones_total: { type: 'integer', minimum: 0, description: 'Cantidad de calificaciones de la sucursal.' },
          restaurante: { type: 'object', properties: { id: { type: 'integer' }, nombre: { type: 'string' } } }
        }
      },
      SucursalRecomendada: {
        description: 'SucursalPublica más el puntaje de la búsqueda.',
        allOf: [
          ref('SucursalPublica'),
          {
            type: 'object',
            properties: {
              puntaje: { type: 'number', minimum: 0, maximum: 1, description: '2 decimales. 0.45 nota bayesiana (m=5, promedio global o 4.0) + 0.30 coincidencia (etiqueta 1, producto 0.7, nombre 0.5) + 0.15 cercanía 1/(1+km/3) + 0.10 abierta ahora. Sin ubicación, el peso de la cercanía pasa a nota (0.54) y coincidencia (0.36).' },
              distancia_km: { type: ['number', 'null'], description: '1 decimal; null sin lat/lng o si la sucursal no tiene coordenadas.' },
              coincidencias: { type: 'array', maxItems: 3, items: { type: 'string' }, example: ['Etiqueta: Mariscos', 'Producto: Ceviche de camarón'], description: 'Por qué coincide: «Etiqueta: …», «Producto: …» o «Nombre: …».' }
            }
          }
        ]
      },
      Calificacion: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          pedido_id: { type: 'integer' },
          sucursal_id: { type: 'integer' },
          restaurante_id: { type: 'integer' },
          estrellas: { type: 'integer', minimum: 1, maximum: 5 },
          createdAt: { type: 'string', format: 'date-time' }
        }
      },
      Categoria: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          nombre: { type: 'string', maxLength: 100, description: 'Único en la sucursal.' },
          sucursal_id: { type: 'integer', description: 'Sucursal (DERCAS 12). La pone el servidor: la del personal que lo crea.' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' }
        }
      },
      Producto: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          codigo: { type: 'string', maxLength: 50, description: 'Único en la sucursal.' },
          nombre: { type: 'string', maxLength: 150 },
          descripcion: { type: ['string', 'null'] },
          precio: { type: 'number', exclusiveMinimum: 0 },
          cantidad_disponible: { type: 'integer', minimum: 0 },
          estado: { enum: ['disponible', 'no disponible'] },
          categoria_id: { type: 'integer', description: 'Categoría de la misma sucursal.' },
          sucursal_id: { type: 'integer', description: 'Sucursal (DERCAS 12). La pone el servidor: la del personal que lo crea.' },
          imagen_codigo: {
            type: ['string', 'null'],
            pattern: '^[a-z0-9_]{1,60}$',
            description: 'Nombre del archivo WebP en assets/images/productos/ de la app.'
          },
          imagen_url: {
            type: ['string', 'null'],
            format: 'uri',
            maxLength: 500,
            description: 'URL pública de la foto subida por el restaurante en Supabase Storage.'
          },
          categoria: { type: 'object', properties: { id: { type: 'integer' }, nombre: { type: 'string' } } },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' }
        }
      },
      ProductoEntrada: {
        type: 'object',
        properties: {
          codigo: { type: 'string' },
          nombre: { type: 'string' },
          descripcion: { type: ['string', 'null'] },
          precio: { type: 'number', exclusiveMinimum: 0 },
          cantidad_disponible: { type: 'integer', minimum: 0, default: 0 },
          estado: { enum: ['disponible', 'no disponible'], default: 'disponible' },
          categoria_id: { type: 'integer' },
          imagen_codigo: { type: ['string', 'null'], pattern: '^[a-z0-9_]{1,60}$' }
        }
      },
      Cliente: {
        type: 'object',
        description: 'Nunca incluye contrasenia ni los campos reset_password_*.',
        properties: {
          id: { type: 'integer' },
          identificacion: { type: 'string', maxLength: 20 },
          nombres: { type: 'string', maxLength: 100 },
          apellidos: { type: 'string', maxLength: 100 },
          correo_electronico: { type: 'string', format: 'email', maxLength: 150 },
          telefono: { type: ['string', 'null'], maxLength: 20 },
          legal_version: { type: ['string', 'null'] },
          legal_aceptado_en: { type: ['string', 'null'], format: 'date-time' },
          eliminado_en: { type: ['string', 'null'], format: 'date-time' },
          clave_propia: {
            type: 'boolean',
            description: 'false si la cuenta se creó con Google o Apple y aún no fijó una contraseña (RN-33).'
          },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' }
        }
      },
      ProveedorVinculado: {
        type: 'object',
        properties: {
          proveedor: { enum: ['google', 'apple'] },
          correo: { type: ['string', 'null'] },
          vinculado_en: { type: 'string', format: 'date-time' }
        }
      },
      Empleado: {
        type: 'object',
        description: 'Nunca incluye contrasenia ni los campos reset_password_*. El rol sale de cargo (RF-03).',
        properties: {
          id: { type: 'integer' },
          identificacion: { type: 'string', maxLength: 20 },
          nombres: { type: 'string' },
          apellidos: { type: 'string' },
          correo_electronico: { type: 'string', format: 'email' },
          telefono: { type: ['string', 'null'] },
          cargo: {
            type: ['string', 'null'],
            description:
              'admin|administrador → admin (de su sucursal); admin_restaurante → admin de todo su restaurante; superadmin → admin de la plataforma; cajero, cocinero, mesero, repartidor → ese rol (repartidor tiene nivel sucursal y no entra en GRUPO.PERSONAL); otro → empleado.'
          },
          turno_trabajo: { type: ['string', 'null'], maxLength: 50 },
          restaurante_id: { type: ['integer', 'null'], description: 'null solo para el superadmin de la plataforma.' },
          sucursal_id: { type: ['integer', 'null'], description: 'null para el administrador de restaurante.' }
        }
      },
      Usuario: {
        description: 'Cliente o Empleado sin secretos, con su rol.',
        allOf: [
          { oneOf: [ref('Cliente'), ref('Empleado')] },
          { type: 'object', required: ['rol'], properties: { rol: ref('Rol') } }
        ]
      },
      Sesion: {
        type: 'object',
        required: ['success', 'token', 'user'],
        properties: {
          success: { const: true },
          message: { type: 'string' },
          token: {
            type: 'string',
            description: 'JWT HS256 con claims id, identificacion, nombres, apellidos, correo_electronico, rol, iat, exp.'
          },
          user: ref('Usuario')
        }
      },
      DetallePedido: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          pedido_id: { type: 'integer' },
          producto_id: { type: 'integer' },
          cantidad: { type: 'integer', minimum: 1, maximum: 50 },
          precio_unitario: { type: 'number' },
          subtotal: { type: 'number' },
          nota: { type: ['string', 'null'], maxLength: 140, description: 'Indicación del cliente para este producto (texto plano).' },
          producto: {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              codigo: { type: 'string' },
              nombre: { type: 'string' },
              precio: { type: 'number' },
              imagen_codigo: { type: ['string', 'null'] },
              imagen_url: { type: ['string', 'null'], format: 'uri' }
            }
          }
        }
      },
      Pago: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          pedido_id: { type: 'integer' },
          fecha: { type: 'string', format: 'date-time' },
          valor: { type: 'number' },
          metodo_pago: ref('MetodoPago'),
          numero_referencia: {
            type: ['string', 'null'],
            description: 'En pagos con Payphone: "Payphone <transactionId>".'
          },
          estado: ref('EstadoPago'),
          cobrado_por_id: { type: ['integer', 'null'], description: 'Repartidor que cobró en efectivo al entregar (RF-108); null si no.' }
        }
      },
      DireccionEntrega: {
        type: 'object',
        description: 'Copia congelada de la dirección de entrega de un pedido a domicilio. Solo visible para el cliente dueño y el repartidor asignado mientras está listo o en camino (RN-93).',
        properties: {
          alias: { type: 'string', maxLength: 40 },
          calle: { type: 'string', maxLength: 200 },
          referencia: { type: ['string', 'null'], maxLength: 200 },
          latitud: { type: 'number', minimum: -90, maximum: 90 },
          longitud: { type: 'number', minimum: -180, maximum: 180 }
        }
      },
      DireccionCliente: {
        type: 'object',
        description: 'Dirección de entrega guardada por el cliente (RF-104, máx. 5 por cliente).',
        properties: {
          id: { type: 'integer' },
          cliente_id: { type: 'integer' },
          alias: { type: 'string', maxLength: 40 },
          calle: { type: 'string', maxLength: 200 },
          referencia: { type: ['string', 'null'], maxLength: 200 },
          latitud: { type: 'number', minimum: -90, maximum: 90 },
          longitud: { type: 'number', minimum: -180, maximum: 180 },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' }
        }
      },
      CotizacionEnvio: {
        type: 'object',
        properties: {
          disponible: { type: 'boolean' },
          motivo: { enum: ['envio_no_disponible', 'fuera_de_cobertura', 'minimo_no_alcanzado', null] },
          distancia_km: { type: ['number', 'null'] },
          costo_envio: { type: 'number' },
          minimo: { type: 'number' },
          minutos_extra: { type: 'integer' }
        }
      },
      Entrega: {
        type: 'object',
        description: 'Pedido a domicilio en los endpoints de /entregas. En disponibles (sin repartidor) y para admin nunca se incluyen direccion_entrega, direccion_id ni cliente.telefono (RN-93).',
        properties: {
          id: { type: 'integer' },
          fecha: { type: 'string', format: 'date' },
          hora: { type: 'string' },
          modalidad: { const: 'domicilio' },
          estado: ref('EstadoPedido'),
          valor_total: { type: 'number' },
          costo_envio: { type: 'number' },
          distancia_km: { type: ['number', 'null'] },
          sucursal_id: { type: 'integer' },
          repartidor_id: { type: ['integer', 'null'] },
          listo_en: { type: ['string', 'null'], format: 'date-time' },
          en_camino_en: { type: ['string', 'null'], format: 'date-time' },
          pagado: { type: 'boolean' },
          requiere_codigo: { type: 'boolean' },
          codigo_bloqueado: { type: 'boolean' },
          direccion_id: { type: ['integer', 'null'], description: 'Solo para el repartidor asignado en listo o en camino (RN-93).' },
          direccion_entrega: { oneOf: [{ type: 'null' }, ref('DireccionEntrega')], description: 'Solo para el repartidor asignado en listo o en camino (RN-93).' },
          cliente: {
            type: 'object',
            description: 'En disponibles no se envía; en mias (listo o en camino) incluye id, nombres, apellidos y telefono; fuera de esos estados o para admin, sin telefono.'
          },
          repartidor: { type: ['object', 'null'], description: 'id, nombres, apellidos, cargo' },
          detalles: lista(ref('DetallePedido'))
        }
      },
      Pedido: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          fecha: { type: 'string', format: 'date' },
          hora: { type: 'string', example: '12:30:05' },
          modalidad: ref('Modalidad'),
          estado: ref('EstadoPedido'),
          valor_total: { type: 'number' },
          costo_envio: { type: 'number', description: 'Costo de envío congelado (0 si no es domicilio, RN-90).' },
          distancia_km: { type: ['number', 'null'], description: 'Distancia haversine en km para pedidos a domicilio.' },
          direccion_id: { type: ['integer', 'null'], description: 'Solo visible para el cliente dueño del pedido (RN-93); omitido al personal.' },
          direccion_entrega: { oneOf: [{ type: 'null' }, ref('DireccionEntrega')], description: 'Solo visible para el cliente dueño del pedido (RN-93); omitido al personal.' },
          repartidor_id: { type: ['integer', 'null'], description: 'Repartidor asignado en pedidos a domicilio.' },
          en_camino_en: { type: ['string', 'null'], format: 'date-time', description: 'Cuándo el repartidor marcó el pedido en camino.' },
          cliente_id: { type: 'integer' },
          empleado_id: { type: ['integer', 'null'] },
          empleado_preparacion_id: { type: ['integer', 'null'] },
          sucursal_id: { type: 'integer', description: 'La de sus productos (RN-20).' },
          mesa_id: { type: ['integer', 'null'], description: 'Mesa de un pedido presencial del personal (RN-39).' },
          hora_retiro: { type: ['string', 'null'], format: 'date-time', description: 'Hora de retiro programada (solo pedidos en línea); null = lo antes posible.' },
          listo_en: { type: ['string', 'null'], format: 'date-time', description: 'Cuándo pasó a "listo" (una sola vez).' },
          aviso_demora_en: { type: ['string', 'null'], format: 'date-time', description: 'RF-102, RN-86: cuándo se avisó (una sola vez) que el pedido seguía solicitado pasados PEDIDO_DEMORA_MINUTOS; null si no se ha avisado.' },
          codigo_retiro: { type: ['string', 'null'], pattern: '^\\d{4}$', description: 'RF-98: código de 4 dígitos de un pedido en línea o a domicilio. Solo lo recibe el cliente dueño del pedido; al personal se le omite el campo. null en presenciales y pedidos anteriores.' },
          requiere_codigo: { type: 'boolean', description: 'Solo para el personal: true si el pedido es en línea o domicilio y tiene código de retiro. No revela el código.' },
          codigo_bloqueado: { type: 'boolean', description: 'Solo para el personal: true si el pedido agotó los 5 intentos del código; solo un admin puede entregarlo con `entrega_sin_codigo`.' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          cliente: {
            type: 'object',
            description:
              'id, nombres, apellidos, identificacion, correo_electronico, telefono, es_consumidor_final (en pedidos a domicilio el personal no recibe telefono, RN-93)'
          },
          mesa: { type: ['object', 'null'], description: 'id, nombre' },
          empleadoResponsable: { type: ['object', 'null'], description: 'id, nombres, apellidos, cargo' },
          empleadoPreparacion: { type: ['object', 'null'], description: 'id, nombres, apellidos, cargo' },
          repartidor: { type: ['object', 'null'], description: 'id, nombres, apellidos, cargo' },
          detalles: lista(ref('DetallePedido'))
        }
      },
      Mesa: {
        type: 'object',
        description: 'Mesa del salón de una sucursal (RN-39).',
        properties: {
          id: { type: 'integer' },
          sucursal_id: { type: 'integer' },
          nombre: { type: 'string', maxLength: 30, description: 'Único en la sucursal.' },
          activa: { type: 'boolean' },
          creado_en: { type: 'string', format: 'date-time' },
          ocupada: { type: 'boolean', description: 'Solo en GET /mesas: tiene pedidos abiertos.' },
          pedidos_abiertos: {
            type: 'integer',
            description: 'Solo en GET /mesas: pedidos no cancelados que no estén entregados con pago aprobado.'
          },
          total_pendiente: { type: 'number', description: 'Solo en GET /mesas: suma del total de los pedidos abiertos.' }
        }
      },
      MiPedido: {
        description: 'Pedido de GET /pedidos/mios: sin cliente ni empleados, con su pago.',
        type: 'object',
        properties: {
          id: { type: 'integer' },
          fecha: { type: 'string', format: 'date' },
          hora: { type: 'string' },
          modalidad: ref('Modalidad'),
          estado: ref('EstadoPedido'),
          valor_total: { type: 'number' },
          costo_envio: { type: 'number', description: 'Costo de envío congelado (0 si no es domicilio).' },
          distancia_km: { type: ['number', 'null'] },
          direccion_id: { type: ['integer', 'null'] },
          direccion_entrega: { oneOf: [{ type: 'null' }, ref('DireccionEntrega')] },
          en_camino_en: { type: ['string', 'null'], format: 'date-time' },
          sucursal_id: { type: 'integer' },
          sucursal: { type: 'object', description: 'id, nombre y restaurante {id, nombre}' },
          hora_retiro: { type: ['string', 'null'], format: 'date-time', description: 'Hora de retiro programada; null = lo antes posible.' },
          codigo_retiro: { type: ['string', 'null'], pattern: '^\\d{4}$', description: 'RF-98: código que el cliente da al recibir un pedido en línea o a domicilio; null en pedidos anteriores.' },
          listo_estimado_en: { type: ['string', 'null'], format: 'date-time', description: 'Solo antes de "listo": max(hora_retiro, creación + tiempo_estimado_min de la sucursal); en otros estados, null.' },
          llegada_estimada_en: { type: ['string', 'null'], format: 'date-time', description: 'Solo en pedidos a domicilio mientras aplica listo_estimado_en: listo_estimado_en + envio_minutos_extra; si no, null.' },
          calificacion: { type: ['integer', 'null'], minimum: 1, maximum: 5, description: 'Estrellas que el cliente dio al pedido; null si no lo ha calificado.' },
          detalles: lista(ref('DetallePedido')),
          pago: {
            oneOf: [{ type: 'null' }, ref('Pago')],
            description: 'id, fecha, valor, metodo_pago, numero_referencia, estado'
          }
        }
      },
      DocumentoLegal: {
        type: 'object',
        properties: {
          tipo: { enum: ['terminos', 'privacidad', 'eliminar-cuenta'] },
          titulo: { type: 'string' },
          version: { type: 'string', example: '2026-11-16.4' },
          secciones: lista({
            type: 'object',
            properties: { titulo: { type: 'string' }, parrafos: lista({ type: 'string' }) }
          })
        }
      },
      Carrito: {
        type: 'object',
        properties: {
          items: lista({
            type: 'object',
            properties: {
              producto_id: { type: 'integer' },
              cantidad: { type: 'integer', minimum: 1, maximum: 50 },
              nota: { type: ['string', 'null'], maxLength: 140 },
              producto: {
                type: 'object',
                description: 'Datos vigentes: id, nombre, precio, cantidad_disponible, estado, imagen_codigo, imagen_url'
              }
            }
          })
        }
      }
    }
  },
  paths: {
    '/health': {
      get: {
        tags: ['Sistema'],
        summary: 'Estado del servidor',
        responses: ok('Operando', undefined)
      }
    },

    // ---------------------------------------------------------------- Auth
    '/auth/login': {
      post: {
        tags: ['Autenticación'],
        summary: 'Iniciar sesión (RF-02)',
        description:
          'Busca primero en Clientes y luego en Empleados, por correo (sin distinguir mayúsculas) o por identificación. Límite: 10 intentos / 15 min por IP y correo.',
        ...cuerpo({
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', description: 'Correo o identificación' },
            password: { type: 'string' }
          }
        }),
        responses: {
          200: { description: 'Sesión iniciada', content: json(ref('Sesion')) },
          ...E400,
          ...error('401', 'Credenciales inválidas (mismo mensaje para usuario inexistente y contraseña errónea)'),
          ...E429
        }
      }
    },
    '/auth/forgot-password': {
      post: {
        tags: ['Autenticación'],
        summary: 'Enviar código OTP por correo (RF-05)',
        description:
          'Responde lo mismo exista o no el correo, y aunque falle el envío (RNF-06). Genera un OTP de 6 dígitos que vence a los 15 min. Límite: 5 / 15 min por correo.',
        ...cuerpo({ type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } }),
        responses: { ...ok('Mensaje genérico', undefined), ...E400, ...E429 }
      }
    },
    '/auth/reset-password': {
      post: {
        tags: ['Autenticación'],
        summary: 'Fijar contraseña nueva con el OTP (RF-05)',
        'x-reglas': ['RN-15', 'RNF-05'],
        ...cuerpo({
          type: 'object',
          required: ['email', 'otp', 'newPassword'],
          properties: {
            email: { type: 'string' },
            otp: { type: 'string', pattern: '^\\d{6}$' },
            newPassword: ref('Contrasenia')
          }
        }),
        responses: { ...ok('Contraseña cambiada', undefined), ...E400, ...E429 }
      }
    },
    '/auth/biometrico': {
      post: {
        tags: ['Autenticación'],
        summary: 'Iniciar sesión con la credencial del dispositivo (RF-02a)',
        description:
          'La app verifica antes la huella o el rostro en el teléfono. La credencial se rota en cada ingreso: hay que guardar la nueva. Vence a los 30 días sin uso. Límite: 20 / 15 min.',
        ...cuerpo({
          type: 'object',
          required: ['credencial'],
          properties: { credencial: { type: 'string', pattern: '^\\d{1,10}\\.[A-Za-z0-9_-]{43}$' } }
        }),
        responses: {
          200: {
            description: 'Sesión iniciada',
            content: json({
              allOf: [ref('Sesion'), { type: 'object', required: ['credencial'], properties: { credencial: { type: 'string' } } }]
            })
          },
          ...error('401', 'Credencial inválida, vencida, revocada o de una cuenta eliminada'),
          ...E429
        }
      },
      delete: {
        tags: ['Autenticación'],
        summary: 'Desactivar el ingreso con huella en este dispositivo',
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({ type: 'object', properties: { credencial: { type: 'string' } } }, false),
        responses: { ...ok('Desactivado (también si la credencial no existía)', undefined), ...E401, ...E403 }
      }
    },
    '/auth/biometrico/activar': {
      post: {
        tags: ['Autenticación'],
        summary: 'Activar el ingreso con huella o rostro',
        description:
          'Crea una credencial `<id>.<secreto>` (el servidor guarda solo el SHA-256 del secreto). Máximo 5 por cliente: se borran las de uso más antiguo. Se revocan todas al cambiar la contraseña o eliminar la cuenta.',
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({ type: 'object', properties: { dispositivo: { type: 'string', maxLength: 100 } } }, false),
        responses: {
          ...ok('Credencial creada', { type: 'object', properties: { credencial: { type: 'string' } } }, '201'),
          ...E401,
          ...E403
        }
      }
    },
    '/auth/social': {
      post: {
        tags: ['Autenticación'],
        summary: 'Entrar con Google o Apple (RF-49, RN-32)',
        description: [
          'La app entra en Firebase Authentication con el proveedor y envía el token de ID, que se verifica con firebase-admin',
          '(firma, proyecto, vencimiento y no revocado). La cuenta se identifica por (proveedor, uid), nunca solo por el correo.',
          'Si la identidad no está vinculada: 409 `vincular_cuenta` con `data {correo}` cuando el correo verificado ya es de un cliente',
          '(→ POST /auth/social/vincular), o 409 `completar_registro` con `data {nombres, apellidos, correo}` sacados del token (→ POST /auth/social/registro).',
          'Personal: si el correo verificado por el proveedor es exactamente el de un empleado, responde la sesión de personal (JWT de personal, user con `rol`, `cargo`, `restaurante_id`, `sucursal_id`), la misma forma que POST /auth/login; tiene prioridad sobre un cliente con el mismo correo y no crea ni vincula nada en Empleados.',
          'Sin Firebase configurado: 503 `social_no_disponible`. Límite: el de /auth/login (10 / 15 min).'
        ].join(' '),
        ...cuerpo({ type: 'object', required: ['id_token'], properties: { id_token: { type: 'string' } } }),
        responses: {
          200: { description: 'Sesión iniciada (JWT de cliente, o de personal si el correo es de un empleado)', content: json(ref('Sesion')) },
          ...error('400', 'Falta id_token, o el proveedor no es Google ni Apple (`proveedor_no_soportado`)'),
          ...error('401', 'Token inválido, vencido, revocado o de otro proyecto (`token_social_invalido`)'),
          ...error('409', '`vincular_cuenta` o `completar_registro` (ver la descripción)'),
          ...E429,
          ...error('503', 'Ingreso con Google o Apple no disponible (`social_no_disponible`)')
        }
      }
    },
    '/auth/social/registro': {
      post: {
        tags: ['Autenticación'],
        summary: 'Completar el registro con Google o Apple (RF-50, CA-47)',
        description: [
          'Vuelve a verificar el token. El correo es el del proveedor (verificado; con Apple puede ser la dirección de reenvío).',
          'Mismas reglas que POST /clientes: identificación y correo únicos, acepta_terminos y la version_legal vigente.',
          'La cuenta queda sin contraseña propia (`clave_propia: false`): puede fijar una con la recuperación por código (RF-05).',
          'Si el correo es de un empleado: 409 `correo_de_personal` (el personal entra con POST /auth/social, no se crea un cliente).'
        ].join(' '),
        ...cuerpo({
          type: 'object',
          required: ['id_token', 'identificacion', 'nombres', 'apellidos', 'acepta_terminos', 'version_legal'],
          properties: {
            id_token: { type: 'string' },
            identificacion: { type: 'string', maxLength: 20 },
            nombres: { type: 'string', maxLength: 100 },
            apellidos: { type: 'string', maxLength: 100 },
            telefono: { type: ['string', 'null'], maxLength: 20 },
            acepta_terminos: { const: true },
            version_legal: { type: 'string', description: 'La de GET /legal' }
          }
        }),
        responses: {
          201: { description: 'Cuenta creada y sesión iniciada', content: json(ref('Sesion')) },
          ...error('400', 'Datos inválidos, términos sin aceptar o desactualizados, correo no verificado, o identificación/correo ya registrados'),
          ...error('401', 'Token inválido (`token_social_invalido`)'),
          ...error('409', '`identidad_registrada` (ya tiene cuenta: usar POST /auth/social), `vincular_cuenta` o `correo_de_personal`'),
          ...E429,
          ...error('503', '`social_no_disponible`')
        }
      }
    },
    '/auth/social/vincular': {
      post: {
        tags: ['Autenticación'],
        summary: 'Vincular Google o Apple a la cuenta del mismo correo (RF-51, CA-48)',
        description:
          'Busca el cliente por el correo verificado del token y exige su contraseña. Después puede entrar de las dos formas.',
        ...cuerpo({
          type: 'object',
          required: ['id_token', 'contrasenia'],
          properties: { id_token: { type: 'string' }, contrasenia: { type: 'string' } }
        }),
        responses: {
          200: { description: 'Vinculada y sesión iniciada', content: json(ref('Sesion')) },
          ...E400,
          ...error('401', '"Credenciales inválidas" (contraseña errónea o sin cuenta con ese correo) o `token_social_invalido`'),
          ...error('409', '`identidad_registrada` (vinculada a otro cliente) o `proveedor_ya_vinculado` (la cuenta ya tiene otra de ese proveedor)'),
          ...E429,
          ...error('503', '`social_no_disponible`')
        }
      }
    },
    '/auth/social/{proveedor}': {
      delete: {
        tags: ['Autenticación'],
        summary: 'Desvincular Google o Apple (RF-51, RN-33)',
        description: [
          'Con contraseña propia basta la sesión. Sin ella (`clave_propia: false`) exige `id_token` de una identidad del mismo cliente',
          'emitido hace menos de 5 minutos (volver a entrar con el proveedor; si no, 401 `reautenticacion_requerida`) y no deja quitar el',
          'último medio de ingreso (400 `ultimo_medio_ingreso`). Devuelve los proveedores que quedan.'
        ].join(' '),
        ...protegido(GRUPO.CLIENTE),
        parameters: [{ name: 'proveedor', in: 'path', required: true, schema: { enum: ['google', 'apple'] } }],
        ...cuerpo({ type: 'object', properties: { id_token: { type: 'string' } } }, false),
        responses: {
          ...ok('Desvinculada', { type: 'object', properties: { proveedores: lista({ enum: ['google', 'apple'] }) } }),
          ...error('400', 'Proveedor no válido (`proveedor_no_soportado`) o último medio de ingreso (`ultimo_medio_ingreso`)'),
          ...error('401', 'Sin sesión, o `reautenticacion_requerida`'),
          ...E403,
          ...error('404', 'No tiene ese proveedor vinculado'),
          ...error('503', '`social_no_disponible` (solo si hace falta verificar el token)')
        }
      }
    },

    // --------------------------------------------------------------- Legal
    '/legal': {
      get: {
        tags: ['Legal'],
        summary: 'Versión vigente y documentos (RNF-21)',
        responses: ok('Índice', {
          type: 'object',
          properties: {
            version: { type: 'string' },
            documentos: lista({ type: 'object', properties: { tipo: { type: 'string' }, titulo: { type: 'string' } } })
          }
        })
      }
    },
    '/legal/{tipo}': {
      get: {
        tags: ['Legal'],
        summary: 'Términos o política de datos',
        parameters: [{ name: 'tipo', in: 'path', required: true, schema: { enum: ['terminos', 'privacidad'] } }],
        responses: { ...ok('Documento', ref('DocumentoLegal')), ...E404 }
      }
    },

    // ------------------------------------------------ Restaurantes y sucursales
    '/restaurantes': {
      get: {
        tags: ['Restaurantes'],
        summary: 'Restaurantes (RF-35)',
        description: 'superadmin: todos; el resto del personal admin, solo el suyo. Filtro opcional por estado de la membresía.',
        parameters: [{ name: 'membresia', in: 'query', required: false, schema: { enum: ['sin_fecha', 'al_dia', 'por_vencer', 'vencida'] } }],
        ...protegido(GRUPO.ADMIN),
        responses: { ...ok('Lista', lista(ref('Restaurante'))), ...E401, ...E403 }
      },
      post: {
        tags: ['Restaurantes'],
        summary: 'Crear restaurante (solo superadmin, RN-24)',
        description: 'Su administrador se crea después con POST /empleados (cargo admin_restaurante y restaurante_id).',
        'x-reglas': ['RN-24'],
        ...protegido(GRUPO.ADMIN),
        ...cuerpo({
          type: 'object',
          required: ['nombre'],
          properties: { nombre: { type: 'string' }, ruc: { type: 'string', pattern: '^\\d{13}$' }, telefono: { type: 'string' }, correo_electronico: { type: 'string' }, etiquetas_cocina: ref('EtiquetasCocina') }
        }),
        responses: { ...ok('Creado', ref('Restaurante'), '201'), ...E400, ...E401, ...E403 }
      }
    },
    '/restaurantes/mio/estado': {
      get: {
        tags: ['Restaurantes'],
        summary: 'Estado del restaurante de la sesión (aviso de suspensión)',
        description: 'Todo el personal con restaurante, de cualquier cargo (incluido repartidor); usa el restaurante vigente en la base. Cliente: 403. Superadmin o personal sin restaurante: 404 «Sin restaurante asignado». Un restaurante suspendido no recibe pedidos (RN-22) pero su personal sigue pudiendo entrar y leer.',
        'x-reglas': ['RN-22'],
        ...protegido([...GRUPO.PERSONAL, ...GRUPO.REPARTO]),
        responses: {
          ...ok('Estado', {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              nombre: { type: 'string' },
              estado: { enum: ['activo', 'suspendido'] },
              motivo_suspension: { type: ['string', 'null'] },
              suspendido_en: { type: ['string', 'null'], format: 'date-time' },
              suspension_origen: { enum: ['manual', 'membresia', null], description: 'Quién suspendió: superadmin (manual) o el sistema por membresía vencida.' },
              membresia_vence_en: { type: ['string', 'null'], format: 'date' },
              membresia_estado: { enum: ['sin_fecha', 'al_dia', 'por_vencer', 'vencida'] },
              membresia_dias_restantes: { type: ['integer', 'null'] }
            }
          }),
          ...E401, ...E403, ...E404
        }
      }
    },
    '/restaurantes/{id}': {
      parameters: [idParam()],
      get: {
        tags: ['Restaurantes'],
        summary: 'Un restaurante de su alcance',
        ...protegido(GRUPO.ADMIN),
        responses: { ...ok('Restaurante', ref('Restaurante')), ...E401, ...E403, ...E404 }
      },
      put: {
        tags: ['Restaurantes'],
        summary: 'Editar restaurante; suspender o reactivar (estado, solo superadmin)',
        description: 'Datos: superadmin o admin_restaurante del propio. Un restaurante suspendido no recibe pedidos (RN-22).',
        'x-reglas': ['RN-22', 'RN-24'],
        ...protegido(GRUPO.ADMIN),
        ...cuerpo({
          type: 'object',
          properties: {
            nombre: { type: 'string' },
            ruc: { type: ['string', 'null'] },
            telefono: { type: ['string', 'null'] },
            correo_electronico: { type: ['string', 'null'] },
            etiquetas_cocina: ref('EtiquetasCocina'),
            estado: { enum: ['activo', 'suspendido'] },
            motivo_suspension: { type: 'string', minLength: 1, maxLength: 500, description: 'Solo superadmin y solo con estado suspendido (o ya suspendido). Reactivar lo borra junto con suspendido_en y suspension_origen. Suspender fija suspension_origen manual.' },
            membresia_vence_en: { type: ['string', 'null'], format: 'date', description: 'AAAA-MM-DD válida o null. Solo superadmin (otro: 403).' }
          }
        }),
        responses: { ...ok('Actualizado', ref('Restaurante')), ...E400, ...E401, ...E403, ...E404 }
      }
    },
    '/restaurantes/{id}/membresia/renovar': {
      parameters: [idParam()],
      post: {
        tags: ['Restaurantes'],
        summary: 'Renovar la membresía (solo superadmin)',
        description: 'Suma `meses` de calendario (el día 31 pasa al último día del mes) al vencimiento si sigue vigente, o a hoy si venció o no tiene fecha. No reactiva un restaurante suspendido (eso es PUT estado).',
        ...protegido(GRUPO.ADMIN),
        ...cuerpo({ type: 'object', properties: { meses: { type: 'integer', minimum: 1, maximum: 12, default: 1 } } }),
        responses: { ...ok('Restaurante renovado', ref('Restaurante')), ...E400, ...E401, ...E403, ...E404 }
      }
    },
    '/sucursales': {
      get: {
        tags: ['Restaurantes'],
        summary: 'Sucursales activas de restaurantes activos, para elegir en la app (RF-37)',
        description: 'Ordenadas por restaurante y nombre; incluyen si están abiertas ahora, las etiquetas de cocina del restaurante y la calificación promedio y total de cada sucursal.',
        responses: ok('Lista', lista(ref('SucursalPublica')))
      },
      post: {
        tags: ['Restaurantes'],
        summary: 'Crear sucursal (RF-36)',
        description: 'admin_restaurante: en su restaurante; superadmin: indica restaurante_id. El resto, 403 (RN-24).',
        'x-reglas': ['RN-24'],
        ...protegido(GRUPO.ADMIN),
        ...cuerpo({
          type: 'object',
          required: ['nombre', 'direccion'],
          properties: {
            restaurante_id: { type: 'integer', description: 'Solo superadmin.' },
            nombre: { type: 'string' },
            direccion: { type: 'string' },
            telefono: { type: 'string' },
            horario: ref('Horario'),
            activa: { type: 'boolean' },
            payphone_store_id: { type: 'string' },
            google_place_id: { type: ['string', 'null'], pattern: '^[A-Za-z0-9_-]{10,255}$', description: 'RN-75: identificador de Google Maps (RF-88). Opcional; null o vacío lo borra; se recortan espacios. Solo admin_restaurante y superadmin (403 al admin de sucursal); 400 si no cumple.' },
            latitud: { type: ['number', 'null'], minimum: -90, maximum: 90, description: 'Grados decimales (WGS84). Con longitud: las dos o ninguna; null las borra.' },
            longitud: { type: ['number', 'null'], minimum: -180, maximum: 180, description: 'Grados decimales (WGS84). Va con latitud.' },
            envio_activo: { type: 'boolean', description: 'Activarlo exige coordenadas y envio_radio_km entre 0.1 y 50.' },
            envio_radio_km: { type: ['number', 'null'], minimum: 0.1, maximum: 50 },
            envio_costo: { type: 'number', minimum: 0, maximum: 1000 },
            envio_minimo: { type: 'number', minimum: 0, maximum: 1000 },
            envio_minutos_extra: { type: 'integer', minimum: 0, maximum: 180 }
          }
        }),
        responses: { ...ok('Creada', ref('Sucursal'), '201'), ...E400, ...E401, ...E403 }
      }
    },
    '/sucursales/recomendadas': {
      get: {
        tags: ['Restaurantes'],
        summary: 'Recomendar sucursales según lo que el cliente busca (público)',
        description: 'Entre las sucursales activas de restaurantes activos, devuelve hasta 10 que coinciden con `q` (sin tildes ni mayúsculas) por etiqueta de cocina (clave, nombre o sinónimos como ceviche → mariscos), nombre del restaurante o de la sucursal, o nombre o descripción de un producto disponible; ordenadas por `puntaje`. Sin coincidencias: lista vacía. Nunca incluye datos de clientes.',
        parameters: [
          { name: 'q', in: 'query', required: true, schema: { type: 'string', minLength: 2, maxLength: 60 } },
          { name: 'lat', in: 'query', required: false, schema: { type: 'number', minimum: -90, maximum: 90 }, description: 'Va junto con lng; la ubicación no se guarda.' },
          { name: 'lng', in: 'query', required: false, schema: { type: 'number', minimum: -180, maximum: 180 } }
        ],
        responses: { ...ok('Lista ordenada por puntaje', lista(ref('SucursalRecomendada'))), ...E400 }
      }
    },
    '/sucursales/gestion': {
      get: {
        tags: ['Restaurantes'],
        summary: 'Sucursales de su alcance, activas o no (gestión)',
        ...protegido(GRUPO.ADMIN),
        responses: { ...ok('Lista', lista(ref('Sucursal'))), ...E401, ...E403 }
      }
    },
    '/sucursales/{id}': {
      parameters: [idParam()],
      get: {
        tags: ['Restaurantes'],
        summary: 'Una sucursal activa (pública)',
        responses: { ...ok('Sucursal', ref('SucursalPublica')), ...E404 }
      },
      put: {
        tags: ['Restaurantes'],
        summary: 'Editar sucursal (RF-36, RF-103)',
        description: 'admin_restaurante y superadmin: todo, incluida la ubicación y envío. Admin de la sucursal: telefono, horario y campos envio_* en su sucursal (403 si toca otro campo). Activar envio_activo exige coordenadas y envio_radio_km entre 0.1 y 50 km. Fuera del alcance: 404.',
        'x-reglas': ['RN-21', 'RN-22', 'RN-24'],
        ...protegido(GRUPO.ADMIN),
        ...cuerpo({
          type: 'object',
          properties: {
            nombre: { type: 'string' },
            direccion: { type: 'string' },
            telefono: { type: ['string', 'null'] },
            horario: ref('Horario'),
            activa: { type: 'boolean' },
            payphone_store_id: { type: ['string', 'null'] },
            google_place_id: { type: ['string', 'null'], pattern: '^[A-Za-z0-9_-]{10,255}$', description: 'RN-75: identificador de Google Maps (RF-88). Opcional; null o vacío lo borra; se recortan espacios. Solo admin_restaurante y superadmin (403 al admin de sucursal); 400 si no cumple.' },
            latitud: { type: ['number', 'null'], minimum: -90, maximum: 90, description: 'Grados decimales (WGS84). Con longitud: las dos o ninguna; null las borra.' },
            longitud: { type: ['number', 'null'], minimum: -180, maximum: 180, description: 'Grados decimales (WGS84). Va con latitud.' },
            envio_activo: { type: 'boolean' },
            envio_radio_km: { type: ['number', 'null'], minimum: 0.1, maximum: 50 },
            envio_costo: { type: 'number', minimum: 0, maximum: 1000 },
            envio_minimo: { type: 'number', minimum: 0, maximum: 1000 },
            envio_minutos_extra: { type: 'integer', minimum: 0, maximum: 180 }
          }
        }),
        responses: { ...ok('Actualizada', ref('Sucursal')), ...E400, ...E401, ...E403, ...E404 }
      }
    },

    '/sucursales/{id}/pausa': {
      parameters: [idParam()],
      put: {
        tags: ['Restaurantes'],
        summary: 'Pausar los pedidos en línea de la sucursal (RF-100)',
        description: 'Pausa hasta ahora + `minutos` (10, 20, 30 o 60); `{"minutos": null}` reanuda. Admin (según su alcance), cajero y cocinero de la sucursal; mesero 403; fuera del alcance 404. El cliente recibe 409 `sucursal_pausada` al pedir en línea.',
        'x-reglas': ['RN-21', 'RN-22'],
        ...protegido(GRUPO.OPERACION),
        ...cuerpo({
          type: 'object',
          required: ['minutos'],
          properties: {
            minutos: { enum: [10, 20, 30, 60, null] },
            motivo: { type: ['string', 'null'], maxLength: 80, description: 'Opcional; texto plano.' }
          }
        }),
        responses: {
          ...ok('Estado de la pausa', {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              pausada_hasta: { type: ['string', 'null'], format: 'date-time' },
              motivo_pausa: { type: ['string', 'null'] }
            }
          }),
          ...E400,
          ...E401,
          ...E403,
          ...E404
        }
      },
      delete: {
        tags: ['Restaurantes'],
        summary: 'Reanudar los pedidos en línea de la sucursal (RF-100)',
        'x-reglas': ['RN-21'],
        ...protegido(GRUPO.OPERACION),
        responses: {
          ...ok('Sin pausa', {
            type: 'object',
            properties: { id: { type: 'integer' }, pausada_hasta: { type: 'null' }, motivo_pausa: { type: 'null' } }
          }),
          ...E401,
          ...E403,
          ...E404
        }
      }
    },

    // ------------------------------------------------------------ Catálogo
    '/categorias': {
      get: {
        tags: ['Catálogo'],
        summary: 'Categorías ordenadas por nombre',
        parameters: [SUCURSAL_QUERY],
        responses: { ...ok('Lista', lista(ref('Categoria'))), ...E400 }
      },
      post: {
        tags: ['Catálogo'],
        summary: 'Crear categoría (RF-09)',
        description: 'Se crea en la sucursal del usuario de la sesión (403 si no tiene sucursal).',
        'x-reglas': ['RN-17', 'RN-21'],
        ...protegido(GRUPO.GESTION),
        ...cuerpo({
          type: 'object',
          required: ['nombre'],
          properties: { nombre: { type: 'string' }, sucursal_id: SUCURSAL_DESTINO }
        }),
        responses: { ...ok('Creada', ref('Categoria'), '201'), ...E400, ...E401, ...E403 }
      }
    },
    '/categorias/{id}': {
      parameters: [idParam()],
      get: { tags: ['Catálogo'], summary: 'Una categoría', responses: { ...ok('Categoría', ref('Categoria')), ...E404 } },
      put: {
        tags: ['Catálogo'],
        summary: 'Renombrar categoría',
        ...protegido(GRUPO.GESTION),
        ...cuerpo({ type: 'object', required: ['nombre'], properties: { nombre: { type: 'string' } } }),
        responses: { ...ok('Actualizada', ref('Categoria')), ...E400, ...E401, ...E403, ...E404 }
      },
      delete: {
        tags: ['Catálogo'],
        summary: 'Eliminar categoría (falla si tiene productos)',
        ...protegido(GRUPO.ADMIN),
        responses: { ...ok('Eliminada', undefined), ...E400, ...E401, ...E403, ...E404 }
      }
    },
    '/productos': {
      get: {
        tags: ['Catálogo'],
        summary: 'Productos con su categoría, ordenados por nombre (RF-12)',
        description: 'Incluye los no disponibles y sin stock: la app los muestra deshabilitados.',
        parameters: [SUCURSAL_QUERY],
        responses: { ...ok('Lista', lista(ref('Producto'))), ...E400 }
      },
      post: {
        tags: ['Catálogo'],
        summary: 'Crear producto (RF-10, RF-11)',
        description: 'Se crea en la sucursal del usuario de la sesión (403 si no tiene); la categoría debe ser de esa sucursal.',
        'x-reglas': ['RN-17', 'RN-21'],
        ...protegido(GRUPO.GESTION),
        ...cuerpo({
          allOf: [
            ref('ProductoEntrada'),
            { required: ['codigo', 'nombre', 'precio', 'categoria_id'], properties: { sucursal_id: SUCURSAL_DESTINO } }
          ]
        }),
        responses: { ...ok('Creado', ref('Producto'), '201'), ...E400, ...E401, ...E403 }
      }
    },
    '/productos/{id}': {
      parameters: [idParam()],
      get: { tags: ['Catálogo'], summary: 'Un producto', responses: { ...ok('Producto', ref('Producto')), ...E404 } },
      put: {
        tags: ['Catálogo'],
        summary: 'Editar producto (campos omitidos no cambian; imagen_codigo null o "" la quita)',
        ...protegido(GRUPO.GESTION),
        ...cuerpo(ref('ProductoEntrada')),
        responses: { ...ok('Actualizado', ref('Producto')), ...E400, ...E401, ...E403, ...E404 }
      },
      delete: {
        tags: ['Catálogo'],
        summary: 'Eliminar producto (falla si está en pedidos)',
        ...protegido(GRUPO.ADMIN),
        responses: { ...ok('Eliminado', undefined), ...E400, ...E401, ...E403, ...E404 }
      }
    },
    '/productos/{id}/estado': {
      parameters: [idParam()],
      patch: {
        tags: ['Catálogo'],
        summary: 'Agotar o volver a habilitar un producto desde la operación (RF-99)',
        description: 'Admin (según su alcance), cajero y cocinero de la sucursal del producto; mesero 403; fuera del alcance 404. Dispara el aviso de catálogo de la sucursal.',
        'x-reglas': ['RN-21'],
        ...protegido(GRUPO.OPERACION),
        ...cuerpo({
          type: 'object',
          required: ['estado'],
          properties: { estado: { enum: ['disponible', 'no disponible'] } }
        }),
        responses: { ...ok('Producto actualizado', ref('Producto')), ...E400, ...E401, ...E403, ...E404 }
      }
    },
    '/productos/{id}/imagen': {
      parameters: [idParam()],
      put: {
        tags: ['Catálogo'],
        summary: 'Subir o reemplazar la imagen de un producto',
        description:
          'Base64 sin prefijo data:. Máx. 1 MB decodificada (cuerpo JSON hasta 2 MB). El tipo se valida por los bytes (JPEG, PNG o WebP); si se envía tipo, debe coincidir. Guarda en restaurante_<r>/sucursal_<s>/producto_<id>-<timestamp>.<ext>, actualiza imagen_url, intenta borrar la anterior y dispara el aviso de catálogo de la sucursal.',
        'x-reglas': ['RN-21'],
        ...protegido(GRUPO.GESTION),
        ...cuerpo({
          type: 'object',
          required: ['imagen'],
          properties: {
            imagen: { type: 'string', contentEncoding: 'base64' },
            tipo: {
              enum: ['image/jpeg', 'image/png', 'image/webp'],
              description: 'Opcional; si se envía, debe coincidir con el tipo real detectado en los bytes.'
            }
          }
        }),
        responses: {
          ...ok('Imagen actualizada', ref('Producto')),
          ...E400,
          ...E401,
          ...E403,
          ...E404,
          ...error('413', 'La imagen supera el tamaño máximo de 1 MB'),
          ...error('502', 'Error al subir la imagen al almacenamiento'),
          ...error('503', 'El almacenamiento de imágenes no está configurado')
        }
      },
      delete: {
        tags: ['Catálogo'],
        summary: 'Quitar la imagen de un producto',
        description:
          'Pone imagen_url en null, intenta borrar el archivo en el almacenamiento (un fallo al borrar solo se registra) y dispara el aviso de catálogo de la sucursal.',
        'x-reglas': ['RN-21'],
        ...protegido(GRUPO.GESTION),
        responses: {
          ...ok('Imagen eliminada', ref('Producto')),
          ...E401,
          ...E403,
          ...E404
        }
      }
    },

    // ------------------------------------------------------ Afiliaciones
    '/afiliaciones': {
      get: {
        tags: ['Afiliaciones'],
        summary: 'Mis restaurantes (RF-45)',
        description: 'Restaurantes a los que el cliente ha pedido, con el estado de cada afiliación.',
        ...protegido(GRUPO.CLIENTE),
        responses: { ...ok('Lista', lista(ref('Afiliacion'))), ...E401, ...E403 }
      },
      post: {
        tags: ['Afiliaciones'],
        summary: 'Afiliarme a un restaurante (RF-43, opcional)',
        description:
          'Ya no es necesario para pedir: el primer pedido afilia al cliente. Se mantiene por compatibilidad. Exige `acepta_compartir: true` y `version_legal` igual a la vigente de GET /legal. Idempotente si ya está activa; reactiva una retirada. Bloqueada en ese restaurante: 403.',
        'x-reglas': ['RN-27'],
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({
          type: 'object',
          required: ['restaurante_id', 'acepta_compartir', 'version_legal'],
          properties: {
            restaurante_id: { type: 'integer' },
            acepta_compartir: { const: true },
            version_legal: { type: 'string' }
          }
        }),
        responses: { ...ok('Afiliado', ref('Afiliacion'), '201'), ...E400, ...E401, ...E403, ...E404 }
      }
    },
    '/afiliaciones/{restauranteId}': {
      parameters: [idParam('restauranteId')],
      delete: {
        tags: ['Afiliaciones'],
        summary: 'Dejar de aparecer en un restaurante (RF-45)',
        description:
          'El restaurante deja de ver al cliente; los pedidos anteriores se conservan y un pedido nuevo vuelve a afiliarlo. Sin afiliación: 404. Si el restaurante lo bloqueó: 409 (retirar no levanta el bloqueo).',
        ...protegido(GRUPO.CLIENTE),
        responses: {
          ...ok('Retirado', undefined),
          ...E400,
          ...E401,
          ...E403,
          ...E404,
          ...error('409', 'Bloqueado en ese restaurante')
        }
      }
    },

    // ------------------------------------------------------------ Usuarios
    '/clientes': {
      get: {
        tags: ['Usuarios'],
        summary: 'Clientes del restaurante (RF-44): afiliados activos o bloqueados, por apellido y nombre',
        description:
          'El personal ve solo los clientes afiliados a su restaurante, cada uno con su `afiliacion`; el superadmin, todos los activos (con `afiliacion: null`). Personal sin restaurante: 403.',
        'x-reglas': ['RN-26'],
        ...protegido(GRUPO.ATENCION),
        responses: {
          ...ok('Lista', lista({ allOf: [ref('Cliente'), { type: 'object', properties: { afiliacion: { oneOf: [ref('Afiliacion'), { type: 'null' }] } } }] })),
          ...E401,
          ...E403
        }
      },
      post: {
        tags: ['Usuarios'],
        summary: 'Registro de cliente (RF-01); también lo usa el personal',
        description:
          'Público. Sin token (o con token de cliente) exige `acepta_terminos: true` y `version_legal` igual a la vigente de GET /legal; guarda legal_version y legal_aceptado_en. Con token de personal no se exige (el personal no acepta por el cliente); con `consentimiento_presencial: true`, el cliente queda afiliado (origen presencial) al restaurante de quien lo registra (RF-43).',
        'x-reglas': ['RN-18', 'RNF-05'],
        ...cuerpo({
          type: 'object',
          required: ['identificacion', 'nombres', 'apellidos', 'correo_electronico', 'contrasenia'],
          properties: {
            identificacion: { type: 'string', maxLength: 20 },
            nombres: { type: 'string' },
            apellidos: { type: 'string' },
            correo_electronico: { type: 'string', format: 'email' },
            telefono: { type: ['string', 'null'] },
              contrasenia: ref('Contrasenia'),
            acepta_terminos: { const: true },
            version_legal: { type: 'string' },
            consentimiento_presencial: { type: 'boolean', description: 'Solo personal: el cliente aceptó en persona compartir sus datos con el restaurante.' }
          }
        }),
        responses: {
          ...ok('Creado', ref('Cliente'), '201'),
          ...error('400', 'Datos inválidos, duplicado ("Ya existe un cliente con esa identificación o correo electrónico"), sin aceptar o con versión legal antigua ("...se actualizaron...")'),
          ...error('409', '`correo_de_personal`: el correo pertenece a un empleado')
        }
      }
    },
    '/clientes/buscar': {
      get: {
        tags: ['Usuarios'],
        summary: 'Buscar un cliente por identificación o correo exactos (RF-44, pedido asistido)',
        description:
          'Devuelve solo id, nombres, apellidos y el estado de su afiliación al restaurante de quien busca (null si no está afiliado). Sin coincidencia exacta: 404. No lista clientes de otros restaurantes.',
        'x-reglas': ['RN-26'],
        ...protegido(GRUPO.ATENCION),
        parameters: [{ name: 'q', in: 'query', required: true, description: 'Identificación o correo exactos', schema: { type: 'string' } }],
        responses: {
          ...ok('Cliente', {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              nombres: { type: 'string' },
              apellidos: { type: 'string' },
              afiliacion: { enum: ['activo', 'bloqueado', 'retirado', null] }
            }
          }),
          ...E400,
          ...E401,
          ...E403,
          ...E404
        }
      }
    },
    '/clientes/{id}/bloqueo': {
      parameters: [idParam()],
      put: {
        tags: ['Usuarios'],
        summary: 'Bloquear o desbloquear a un cliente en mi restaurante (RF-44)',
        description:
          'Solo afecta al restaurante del admin; la cuenta y sus otros restaurantes no cambian. Un cliente bloqueado no puede pedir aquí (403). El superadmin indica `restaurante_id`. Sin afiliación en el restaurante: 404.',
        'x-reglas': ['RN-27', 'RN-28'],
        ...protegido(GRUPO.ADMIN),
        ...cuerpo({
          type: 'object',
          required: ['bloqueado'],
          properties: {
            bloqueado: { type: 'boolean' },
            motivo: { type: 'string', maxLength: 255, description: 'Obligatorio al bloquear' },
            restaurante_id: { type: 'integer', description: 'Solo superadmin (obligatorio)' }
          }
        }),
        responses: { ...ok('Actualizado', ref('Afiliacion')), ...E400, ...E401, ...E403, ...E404 }
      }
    },
    '/clientes/{id}': {
      parameters: [idParam()],
      get: {
        tags: ['Usuarios'],
        summary: 'Un cliente (el cliente solo el suyo; el personal, solo afiliados a su restaurante)',
        description: 'Fuera de los afiliados del restaurante del personal: 404 (RN-26). El superadmin ve cualquiera.',
        'x-reglas': ['RN-26'],
        ...protegido(GRUPO.CLIENTE_O_ADMIN),
        responses: { ...ok('Cliente', ref('Cliente')), ...E401, ...E403, ...E404 }
      },
      put: {
        tags: ['Usuarios'],
        summary: 'Editar cliente (RF-06, RN-16, RN-28)',
        description:
          'Solo el propio cliente o el superadmin (el resto del personal: 403). Campos omitidos no cambian; telefono "" lo borra. Cambiar `contrasenia` exige `otp` (de /auth/forgot-password), salvo que lo haga el superadmin.',
        'x-reglas': ['RN-16', 'RN-28'],
        ...protegido(GRUPO.CLIENTE_O_ADMIN),
        ...cuerpo({
          type: 'object',
          properties: {
            identificacion: { type: 'string' },
            nombres: { type: 'string' },
            apellidos: { type: 'string' },
            correo_electronico: { type: 'string' },
            telefono: { type: ['string', 'null'] },
              contrasenia: ref('Contrasenia'),
            otp: { type: 'string' }
          }
        }),
        responses: { ...ok('Actualizado', ref('Cliente')), ...E400, ...E401, ...E403, ...E404, ...error('409', '`correo_de_personal`: el nuevo correo pertenece a un empleado') }
      },
      delete: {
        tags: ['Usuarios'],
        summary: 'Eliminar cliente (falla si tiene pedidos)',
        description: 'Solo el superadmin (RN-28); el resto del personal: 403. El cliente elimina su propia cuenta con DELETE /privacidad/mi-cuenta.',
        'x-reglas': ['RN-28'],
        ...protegido(GRUPO.ADMIN),
        responses: { ...ok('Eliminado', undefined), ...E400, ...E401, ...E403, ...E404 }
      }
    },
    '/empleados': {
      get: {
        tags: ['Usuarios'],
        summary: 'Empleados de su alcance (RF-07, RF-40)',
        ...protegido(GRUPO.ADMIN),
        responses: { ...ok('Lista', lista(ref('Empleado'))), ...E401, ...E403 }
      },
      post: {
        tags: ['Usuarios'],
        summary: 'Crear empleado',
        description:
          'Queda en la sucursal del administrador que lo crea; admin_restaurante y superadmin indican sucursal_id (o restaurante_id para un admin_restaurante). Nadie asigna un cargo con más alcance que el suyo (403, RN-24). El cargo `superadmin` no se asigna por la API (403, ni siquiera un superadmin): solo desde el servidor con `npm run superadmin`.',
        'x-reglas': ['RN-18', 'RN-21', 'RN-24'],
        ...protegido(GRUPO.ADMIN),
        ...cuerpo({
          type: 'object',
          required: ['identificacion', 'nombres', 'apellidos', 'correo_electronico', 'contrasenia'],
          properties: {
            identificacion: { type: 'string' },
            nombres: { type: 'string' },
            apellidos: { type: 'string' },
            correo_electronico: { type: 'string' },
            telefono: { type: ['string', 'null'] },
            cargo: { type: ['string', 'null'] },
            turno_trabajo: { type: ['string', 'null'] },
            contrasenia: ref('Contrasenia'),
            sucursal_id: SUCURSAL_DESTINO,
            restaurante_id: { type: 'integer', description: 'Solo el superadmin, al crear un admin_restaurante.' }
          }
        }),
        responses: { ...ok('Creado', ref('Empleado'), '201'), ...E400, ...E401, ...E403 }
      }
    },
    '/empleados/{id}': {
      parameters: [idParam()],
      get: {
        tags: ['Usuarios'],
        summary: 'Un empleado (no admin: solo el suyo)',
        ...protegido([...GRUPO.ATENCION, ...GRUPO.REPARTO]),
        responses: { ...ok('Empleado', ref('Empleado')), ...E401, ...E403, ...E404 }
      },
      put: {
        tags: ['Usuarios'],
        summary: 'Editar empleado',
        description:
          'No admin: solo su perfil y sin cambiar cargo ni turno (403). Nadie cambia su propio correo ni su identificación (403: lo pide a un administrador; reenviar el mismo valor se ignora). Cambiar la contraseña exige `otp`, salvo el admin cambiando la de otro. Nadie cambia el cargo a `superadmin` ni se lo quita al superadmin por la API (403).',
        ...protegido([...GRUPO.PERSONAL, ...GRUPO.REPARTO]),
        ...cuerpo({ allOf: [ref('Empleado'), { type: 'object', properties: { contrasenia: ref('Contrasenia'), otp: { type: 'string' } } }] }),
        responses: { ...ok('Actualizado', ref('Empleado')), ...E400, ...E401, ...E403, ...E404 }
      },
      delete: {
        tags: ['Usuarios'],
        summary: 'Eliminar empleado',
        description: 'El superadmin de la plataforma no se elimina por la API (403).',
        ...protegido(GRUPO.ADMIN),
        responses: { ...ok('Eliminado', undefined), ...E400, ...E401, ...E403, ...E404 }
      }
    },

    // ------------------------------------------------------------- Pedidos
    '/pedidos': {
      get: {
        tags: ['Pedidos'],
        summary: 'Pedidos (RF-16)',
        description: 'Un cliente recibe solo los suyos, del más reciente al más antiguo. El personal, los de su alcance (RN-21), ordenados como cola: por hora de retiro (o de creación si no tiene) ascendente; puede filtrar por cliente.',
        ...protegido([...GRUPO.CLIENTE, ...GRUPO.PERSONAL]),
        parameters: [{ name: 'cliente_id', in: 'query', schema: { type: 'integer', minimum: 1 } }],
        responses: { ...ok('Lista', lista(ref('Pedido'))), ...E400, ...E401, ...E403 }
      },
      post: {
        tags: ['Pedidos'],
        summary: 'Crear pedido (RF-14, RF-15)',
        description: [
          'En una transacción: agrupa líneas del mismo producto, bloquea las filas de producto (SELECT ... FOR UPDATE, por id ascendente),',
          'valida existencia, disponibilidad y stock, descuenta el stock, calcula precio_unitario (precio vigente), subtotal y total (redondeo a 2 decimales).',
          'Estado inicial "solicitado"; fecha y hora del servidor. Si lo crea un cliente: cliente_id = el del token, sin empleados, y se vacía su carrito.',
          'Si lo crea el personal: cliente_id, empleado_id y empleado_preparacion_id opcionales. Sin cliente_id en un pedido presencial, queda a nombre del consumidor final (RN-38, sin afiliación); en uno en línea es obligatorio.',
          'Si lo crea un mesero sin empleado_id, él queda como responsable. mesa_id (solo personal y presencial): activa y de la sucursal del pedido (RN-39); un cliente que la envía recibe 400 "Solo los pedidos presenciales del personal llevan mesa".',
          'El pedido es de la sucursal de sus productos; todos deben ser de la misma sucursal (400 si no).',
          'La sucursal debe estar activa y su restaurante activo (400 "Esta sucursal no está recibiendo pedidos por ahora") y dentro de su horario (400 "La sucursal está fuera de su horario de atención"); el personal solo registra pedidos de su alcance.',
          'Si el cliente no está afiliado al restaurante de la sucursal (o se retiró), el pedido lo afilia en la misma transacción (RN-27, `origen` pedido; con `consentimiento_presencial: true` del personal, presencial).',
          'Cliente bloqueado en ese restaurante: 403.',
          'Un pedido en línea o a domicilio recibe un `codigo_retiro` de 4 dígitos distinto de los pedidos activos de la sucursal; lo ve el cliente, no el personal.',
          'Pedido a domicilio (RN-89, RN-90): solo lo crea el cliente (personal: 400); exige `direccion_id` propia (ajena o inexistente: 404), envío activo, sucursal abierta y sin pausa, distancia ≤ radio y subtotal ≥ mínimo (rechazos 400 con `codigo`: `envio_no_disponible`, `fuera_de_cobertura`, `minimo_no_alcanzado`). `hora_retiro` con domicilio o `direccion_id` con otra modalidad: 400. `valor_total` = subtotal + `costo_envio` congelado.',
          'Si la sucursal tiene una pausa vigente (RF-100), el cliente recibe 409 con `codigo: "sucursal_pausada"` y «<Sucursal> no recibe pedidos hasta las HH:MM» (hora local); se acepta un pedido en línea programado con hora_retiro posterior al fin de la pausa y los presenciales del personal no se bloquean.'
        ].join(' '),
        'x-reglas': ['RN-06', 'RN-07', 'RN-08', 'RN-19', 'RN-20', 'RN-21', 'RN-22', 'RN-27', 'RN-38', 'RN-39', 'RN-89', 'RN-90'],
        ...protegido([...GRUPO.CLIENTE, ...GRUPO.ATENCION]),
        ...cuerpo({
          type: 'object',
          required: ['modalidad', 'detalles'],
          properties: {
            modalidad: ref('Modalidad'),
            detalles: lista({
              type: 'object',
              required: ['producto_id', 'cantidad'],
              properties: {
                producto_id: { type: 'integer' },
                cantidad: { type: 'integer', minimum: 1 },
                nota: { type: ['string', 'null'], maxLength: 140, description: 'Opcional; se recorta, vacía = null, más de 140 caracteres = 400. Líneas del mismo producto se agrupan solo con la misma nota.' }
              }
            }),
            direccion_id: {
              type: 'integer',
              description: 'Solo pedidos a domicilio (obligatorio). Debe ser una dirección propia del cliente (ajena o inexistente: 404).'
            },
            hora_retiro: {
              type: ['string', 'null'],
              format: 'date-time',
              description: 'Opcional, ISO 8601 con zona. Solo pedidos en línea (en presencial: null se ignora, con valor 400; en domicilio se rechaza con 400). Entre 15 minutos y 24 horas desde ahora y dentro de un tramo abierto de la sucursal.'
            },
            cliente_id: {
              type: 'integer',
              description: 'Solo personal. Obligatorio en pedidos en línea; sin él, un pedido presencial es del consumidor final.'
            },
            mesa_id: { type: 'integer', description: 'Solo personal y pedidos presenciales (RN-39).' },
            empleado_id: { type: 'integer', description: 'Solo personal' },
            empleado_preparacion_id: { type: 'integer', description: 'Solo personal' },
            consentimiento_presencial: { type: 'boolean', description: 'Solo personal, opcional: marca la afiliación como presencial (RF-43).' }
          }
        }),
        responses: {
          ...ok('Creado', ref('Pedido'), '201'),
          ...error('400', 'Ej.: stock insuficiente, cantidad > 50, `envio_no_disponible`, `fuera_de_cobertura`, `minimo_no_alcanzado`'),
          ...E401,
          ...E403,
          ...E404,
          ...error('409', 'La sucursal pausó los pedidos en línea/domicilio (`codigo: "sucursal_pausada"`)')
        }
      }
    },
    '/pedidos/stats': {
      get: {
        tags: ['Reportes'],
        summary: 'Estadísticas del dashboard (RF-29 a RF-33, RF-41)',
        description: 'Solo del alcance de quien las pide: su sucursal, su restaurante o la plataforma.',
        'x-reglas': ['RN-13', 'RN-21'],
        ...protegido(GRUPO.GESTION),
        parameters: [
          { name: 'desde', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'hasta', in: 'query', schema: { type: 'string', format: 'date' } }
        ],
        responses: {
          ...ok('Estadísticas', {
            type: 'object',
            properties: {
              totalOrders: { type: 'integer', description: 'Pedidos del periodo (todos los estados)' },
              totalRevenue: { type: 'number', description: 'Suma de pagos aprobados de pedidos del periodo' },
              totalClients: {
                type: 'integer',
                description: 'Sin filtro de fecha: clientes registrados (superadmin) o clientes que pidieron en su alcance (resto)'
              },
              orderStatusDistribution: { type: 'object', description: 'Cuenta por estado; los 7 estados siempre presentes' },
              modalityDistribution: { type: 'object', description: '{presencial, "en línea", domicilio, desconocida}' },
              popularProducts: lista({
                type: 'object',
                description: 'Top 5 por unidades, sin pedidos cancelados',
                properties: { id: { type: 'integer' }, nombre: { type: 'string' }, precio: { type: 'number' }, totalVendido: { type: 'integer' } }
              })
            }
          }),
          ...error('400', 'Parámetros de fecha inválidos. Formato esperado YYYY-MM-DD'),
          ...E401,
          ...E403
        }
      }
    },
    '/pedidos/mios': {
      get: {
        tags: ['Pedidos'],
        summary: 'Mis pedidos con su pago (RF-26)',
        description: 'Del más reciente (id mayor) al más antiguo. La app consulta cada 3 s mientras haya pedidos en curso (RF-27).',
        ...protegido(GRUPO.CLIENTE),
        responses: { ...ok('Lista', lista(ref('MiPedido'))), ...E401, ...E403 }
      }
    },
    '/pedidos/{id}/calificacion': {
      parameters: [idParam()],
      post: {
        tags: ['Pedidos'],
        summary: 'Calificar un pedido entregado de 1 a 5 estrellas',
        description: 'Solo el cliente dueño del pedido (otro: 403), solo si está `entregado` (si no, 400) y una sola vez (409). `estrellas` es un entero de 1 a 5 (400). No se puede editar.',
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({
          type: 'object',
          required: ['estrellas'],
          properties: { estrellas: { type: 'integer', minimum: 1, maximum: 5 } }
        }),
        responses: { ...ok('Calificación registrada', ref('Calificacion'), '201'), ...E400, ...E401, ...E403, ...E404, ...error('409', 'El pedido ya fue calificado') }
      }
    },
    '/pedidos/{id}': {
      parameters: [idParam()],
      get: {
        tags: ['Pedidos'],
        summary: 'Un pedido (el cliente solo los suyos)',
        ...protegido([...GRUPO.CLIENTE, ...GRUPO.PERSONAL]),
        responses: { ...ok('Pedido (detalles con la categoría del producto)', ref('Pedido')), ...E401, ...E403, ...E404 }
      },
      put: {
        tags: ['Pedidos'],
        summary: 'Avanzar estado, asignar responsables, cambiar modalidad o cancelar (RF-17 a RF-19)',
        description: [
          'Transiciones válidas: en presencial y en línea, listo → entregado; en domicilio, listo → en camino → entregado (entregado y cancelado son finales).',
          'En domicilio, `en camino` y `entregado` se rechazan aquí con 409 (se operan por /entregas), salvo `entrega_sin_codigo: true` de un admin desde `en camino` cuando agotó los intentos y el pedido ya está pagado (si no, 409 `cobro_requerido`).',
          'Un pedido `en camino` solo lo cancela un admin (403 a otros roles). No se cambia la modalidad desde ni hacia `domicilio` (400).',
          'Desde confirmado en adelante exige empleado_id. El cocinero no cancela (403).',
          'El mesero solo envía `{estado: "entregado"}` para un pedido listo de su sucursal; cualquier otro cambio, 403 (RN-40). Un pedido con mesa no pasa a "en línea".',
          'Cancelar devuelve el stock y pasa el pago pendiente a rechazado y el aprobado a reembolsado.',
          'Entregar un pedido en línea con código (RF-98) exige `codigo_retiro` (el del cliente): falta → 400 «Pide al cliente su código de retiro»; erróneo → 400 «El código de retiro no coincide» y cuenta un intento; tras 5 intentos fallidos, 429.'
        ].join(' '),
        'x-reglas': ['RN-01', 'RN-02', 'RN-03', 'RN-04', 'RN-40', 'RN-93'],
        ...protegido(GRUPO.PERSONAL),
        ...cuerpo({
          type: 'object',
          properties: {
            estado: ref('EstadoPedido'),
            empleado_id: { type: ['integer', 'null'] },
            empleado_preparacion_id: { type: ['integer', 'null'] },
            modalidad: ref('Modalidad'),
            codigo_retiro: { type: 'string', pattern: '^\\d{4}$', description: 'Solo al pasar a entregado un pedido en línea con código.' },
            entrega_sin_codigo: { type: 'boolean', description: 'Salida del bloqueo de 5 intentos: con `estado: "entregado"`, un admin entrega el pedido sin código. En domicilio solo desde `en camino` y exige pago aprobado.' }
          }
        }),
        responses: { ...ok('Actualizado', ref('Pedido')), ...E400, ...E401, ...E403, ...E404, ...error('409', 'Operación reservada a /entregas o pago requerido (`cobro_requerido`)'), ...error('429', 'Cinco intentos fallidos de código de retiro') }
      },
      delete: {
        tags: ['Pedidos'],
        summary: 'Eliminar pedido solicitado o cancelado y sin pago (RF-20)',
        'x-reglas': ['RN-05'],
        ...protegido(GRUPO.ADMIN),
        responses: { ...ok('Eliminado (devuelve el stock si no estaba cancelado)', undefined), ...E400, ...E401, ...E403, ...E404 }
      }
    },

    // --------------------------------------------------------------- Mesas
    '/mesas': {
      get: {
        tags: ['Mesas'],
        summary: 'Mesas de la sucursal con su ocupación (RF-55, RF-56)',
        description:
          'La sucursal del personal; el admin de restaurante y el superadmin indican sucursal_id (obligatorio para ellos). Solo activas, salvo incluir_inactivas=true. Orden por nombre (Mesa 2 antes que Mesa 10).',
        'x-reglas': ['RN-21', 'RN-39'],
        ...protegido(GRUPO.PERSONAL),
        parameters: [
          { name: 'sucursal_id', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'incluir_inactivas', in: 'query', schema: { type: 'boolean' } }
        ],
        responses: { ...ok('Lista', lista(ref('Mesa'))), ...E400, ...E401, ...E403 }
      },
      post: {
        tags: ['Mesas'],
        summary: 'Crear mesa (RF-55)',
        ...protegido(GRUPO.GESTION),
        ...cuerpo({
          type: 'object',
          required: ['nombre'],
          properties: { nombre: { type: 'string', maxLength: 30 }, sucursal_id: SUCURSAL_DESTINO }
        }),
        responses: {
          ...ok('Creada', ref('Mesa'), '201'),
          ...error('409', 'Ya existe una mesa con ese nombre en la sucursal'),
          ...E400,
          ...E401,
          ...E403
        }
      }
    },
    '/mesas/{id}': {
      parameters: [idParam()],
      put: {
        tags: ['Mesas'],
        summary: 'Renombrar, activar o desactivar una mesa (RF-55)',
        ...protegido(GRUPO.GESTION),
        ...cuerpo({
          type: 'object',
          properties: { nombre: { type: 'string', maxLength: 30 }, activa: { type: 'boolean' } }
        }),
        responses: {
          ...ok('Actualizada', ref('Mesa')),
          ...error('409', 'Ya existe una mesa con ese nombre en la sucursal'),
          ...E400,
          ...E401,
          ...E403,
          ...E404
        }
      },
      delete: {
        tags: ['Mesas'],
        summary: 'Eliminar una mesa sin pedidos (RF-55)',
        'x-reglas': ['RN-39'],
        ...protegido(GRUPO.ADMIN),
        responses: {
          ...ok('Eliminada', undefined),
          ...error('409', 'La mesa tiene pedidos: desactívala'),
          ...E401,
          ...E403,
          ...E404
        }
      }
    },

    // --------------------------------------------------------------- Pagos
    '/pagos': {
      get: {
        tags: ['Pagos'],
        summary: 'Pagos de su alcance con su pedido y cliente, por fecha descendente (RF-24)',
        ...protegido(GRUPO.GESTION),
        responses: { ...ok('Lista', lista(ref('Pago'))), ...E401, ...E403 }
      },
      post: {
        tags: ['Pagos'],
        summary: 'Registrar pago (RF-21)',
        description:
          'Un pago por pedido. El valor debe ser igual al total. Pedido confirmado o posterior, nunca cancelado. Si lo registra un cliente: solo de sus pedidos y siempre queda pendiente.',
        'x-reglas': ['RN-09', 'RN-10', 'RN-11', 'RN-12'],
        ...protegido([...GRUPO.CLIENTE, ...GRUPO.GESTION]),
        ...cuerpo({
          type: 'object',
          required: ['pedido_id', 'fecha', 'valor', 'metodo_pago'],
          properties: {
            pedido_id: { type: 'integer' },
            fecha: { type: 'string', format: 'date-time' },
            valor: { type: 'number' },
            metodo_pago: ref('MetodoPago'),
            numero_referencia: { type: ['string', 'null'] },
            estado: { enum: ['pendiente', 'aprobado', 'rechazado'] }
          }
        }),
        responses: { ...ok('Registrado', ref('Pago'), '201'), ...E400, ...E401, ...E403 }
      }
    },
    '/pagos/mios': {
      get: {
        tags: ['Pagos'],
        summary: 'Mis pagos registrados, del más reciente al más antiguo',
        ...protegido(GRUPO.CLIENTE),
        responses: {
          ...ok('Lista', lista({
            allOf: [ref('Pago'), { type: 'object', properties: { pedido: { type: 'object', description: 'id, fecha, hora, estado, valor_total, sucursal_id y sucursal {id, nombre, restaurante {id, nombre}}' } } }]
          })),
          ...E401,
          ...E403
        }
      }
    },
    '/pagos/payphone/preparar': {
      post: {
        tags: ['Pagos'],
        summary: 'Iniciar el pago con tarjeta por Payphone (RF-22)',
        description: [
          'Crea una TransaccionPayphone (client_tx_id "SP<pedido>-<12 hex>") y llama a Payphone POST /api/button/Prepare',
          '(amount = amountWithoutTax = total en centavos, currency USD, storeId opcional, reference "Pedido #N · SaborHub · <restaurante>",',
          'responseUrl = PAYPHONE_RESPONSE_URL, cancellationUrl = la misma con clientTransactionId y cancelado=1).',
          'Devuelve la URL de la página intermedia /pagos/payphone/ir?u=<payWithCard>. Pedido del cliente, no cancelado y sin pago cerrado (solo un pago pendiente se puede reemplazar).'
        ].join(' '),
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({ type: 'object', required: ['pedido_id'], properties: { pedido_id: { type: 'integer' } } }),
        responses: {
          ...ok('Pago iniciado', {
            type: 'object',
            properties: { url: { type: 'string', format: 'uri' }, client_transaction_id: { type: 'string' } }
          }, '201'),
          ...E400,
          ...E401,
          ...E403,
          ...E404,
          ...error('409', 'Pedido a domicilio ya está en camino o entregado'),
          ...error('502', 'Payphone no respondió o no devolvió payWithCard'),
          ...error('503', 'Payphone no configurado (falta PAYPHONE_TOKEN o PAYPHONE_RESPONSE_URL)')
        }
      }
    },
    '/pagos/pedido/{pedidoId}': {
      parameters: [idParam('pedidoId')],
      get: {
        tags: ['Pagos'],
        summary: 'Pago de un pedido (el cliente solo de los suyos)',
        ...protegido([...GRUPO.CLIENTE, ...GRUPO.PERSONAL]),
        responses: { ...ok('Pago', ref('Pago')), ...E401, ...E403, ...E404 }
      }
    },
    '/pagos/{id}': {
      parameters: [idParam()],
      get: {
        tags: ['Pagos'],
        summary: 'Un pago (el cliente solo los suyos)',
        ...protegido([...GRUPO.CLIENTE, ...GRUPO.PERSONAL]),
        responses: { ...ok('Pago', ref('Pago')), ...E401, ...E403, ...E404 }
      },
      put: {
        tags: ['Pagos'],
        summary: 'Actualizar pago (RF-23)',
        description: 'No se aprueba el pago de un pedido cancelado; el valor debe seguir igual al total.',
        ...protegido(GRUPO.GESTION),
        ...cuerpo({
          type: 'object',
          properties: {
            fecha: { type: 'string', format: 'date-time' },
            valor: { type: 'number' },
            metodo_pago: ref('MetodoPago'),
            numero_referencia: { type: ['string', 'null'] },
            estado: { enum: ['pendiente', 'aprobado', 'rechazado'] }
          }
        }),
        responses: { ...ok('Actualizado', ref('Pago')), ...E400, ...E401, ...E403, ...E404 }
      },
      delete: {
        tags: ['Pagos'],
        summary: 'Eliminar pago (RF-25)',
        ...protegido(GRUPO.ADMIN),
        responses: { ...ok('Eliminado', undefined), ...E401, ...E403, ...E404 }
      }
    },

    // ----------------------------------------------------- Cliente (app)
    '/perfil': {
      get: {
        tags: ['App del cliente'],
        summary: 'Mi perfil (RF-06)',
        ...protegido(GRUPO.CLIENTE),
        responses: {
          ...ok('Perfil', {
            allOf: [
              ref('Cliente'),
              {
                type: 'object',
                properties: {
                  foto_actualizada_en: { type: ['string', 'null'], format: 'date-time' },
                  proveedores_vinculados: lista(ref('ProveedorVinculado'))
                }
              }
            ]
          }),
          ...E401,
          ...E403
        }
      },
      put: {
        tags: ['App del cliente'],
        summary: 'Editar mi perfil (mismas reglas que PUT /clientes/{id})',
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({
          type: 'object',
          properties: {
            nombres: { type: 'string' },
            apellidos: { type: 'string' },
            telefono: { type: ['string', 'null'] },
              contrasenia: ref('Contrasenia'),
            otp: { type: 'string' }
          }
        }),
        responses: { ...ok('Actualizado', ref('Cliente')), ...E400, ...E401, ...E403 }
      }
    },
    '/perfil/foto': {
      get: {
        tags: ['App del cliente'],
        summary: 'Mi foto de perfil',
        ...protegido(GRUPO.CLIENTE),
        responses: {
          ...ok('Foto', {
            type: 'object',
            properties: {
              tipo: { enum: ['image/jpeg', 'image/png', 'image/webp'] },
              imagen: { type: 'string', contentEncoding: 'base64' },
              actualizada_en: { type: 'string', format: 'date-time' }
            }
          }),
          ...E401,
          ...E403,
          ...error('404', 'No tienes foto de perfil')
        }
      },
      put: {
        tags: ['App del cliente'],
        summary: 'Subir o reemplazar la foto',
        description: 'Base64 sin prefijo data:. Máx. 600 KB decodificada (cuerpo hasta 1 MB). El tipo se detecta por los bytes (JPEG, PNG o WebP).',
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({ type: 'object', required: ['imagen'], properties: { imagen: { type: 'string', contentEncoding: 'base64' } } }),
        responses: {
          ...ok('Guardada', { type: 'object', properties: { foto_actualizada_en: { type: 'string', format: 'date-time' } } }),
          ...E400,
          ...E401,
          ...E403
        }
      },
      delete: {
        tags: ['App del cliente'],
        summary: 'Quitar la foto',
        ...protegido(GRUPO.CLIENTE),
        responses: { ...ok('Eliminada', undefined), ...E401, ...E403 }
      }
    },
    '/carrito': {
      get: {
        tags: ['App del cliente'],
        summary: 'Mi carrito guardado en el servidor (RF-13)',
        description: 'En el orden en que se agregaron, con los datos vigentes del producto.',
        ...protegido(GRUPO.CLIENTE),
        responses: { ...ok('Carrito', ref('Carrito')), ...E401, ...E403 }
      },
      put: {
        tags: ['App del cliente'],
        summary: 'Reemplazar el carrito completo',
        description:
          'Cantidad entera 1–50, sin productos repetidos, máximo 100 productos, todos de la misma sucursal (400 si no, RF-39). Los productos inexistentes se ignoran. El stock se valida al crear el pedido. Responde el carrito guardado (cada producto con su sucursal_id).',
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({
          type: 'object',
          required: ['items'],
          properties: {
            items: lista({
              type: 'object',
              required: ['producto_id', 'cantidad'],
              properties: {
                producto_id: { type: 'integer', minimum: 1 },
                cantidad: { type: 'integer', minimum: 1, maximum: 50 },
                nota: { type: ['string', 'null'], maxLength: 140, description: 'Una nota por producto (el carrito guarda un renglón por producto).' }
              }
            })
          }
        }),
        responses: { ...ok('Guardado', ref('Carrito')), ...E400, ...E401, ...E403 }
      }
    },
    '/tareas/pedidos-demorados': {
      post: {
        tags: ['Sistema'],
        summary: 'Revisar pedidos demorados (disparo externo, RF-102)',
        description:
          'Sin JWT: se autentica con la cabecera `x-cron-secret` (variable CRON_SECRET, comparada en tiempo constante). Marca de forma atómica los pedidos `solicitado` que llevan al menos PEDIDO_DEMORA_MINUTOS (1 a 60, por defecto 5) sin confirmar —desde la creación o, si son programados, desde 30 min antes de la hora de retiro— y envía UNA push al personal de gestión de la sucursal y UNA al cliente. Es idempotente: un pedido ya avisado no se avisa de nuevo. Con límite de 30 peticiones por minuto. Ver docs/pedidos-demorados.md.',
        'x-reglas': ['RN-86', 'RN-87'],
        parameters: [{ name: 'x-cron-secret', in: 'header', required: true, schema: { type: 'string' } }],
        responses: {
          ...ok('Revisión hecha', { type: 'object', properties: { avisados: { type: 'integer', minimum: 0 } } }),
          ...error('401', 'Secreto ausente o incorrecto'),
          503: {
            description: 'CRON_SECRET no está configurado en el servidor',
            content: json({
              type: 'object',
              properties: { success: { const: false }, codigo: { const: 'cron_no_configurado' }, message: { type: 'string' } }
            })
          },
          ...error('429', 'Demasiadas peticiones')
        }
      }
    },
    '/tareas/membresias': {
      post: {
        tags: ['Sistema'],
        summary: 'Suspender restaurantes con la membresía vencida (disparo externo)',
        description:
          'Sin JWT: se autentica con `x-cron-secret` (CRON_SECRET). Suspende de forma atómica los restaurantes `activo` cuyo `membresia_vence_en` es anterior a hoy − MEMBRESIA_DIAS_GRACIA (0 a 30, por defecto 3; fecha de America/Guayaquil): `motivo_suspension` «Membresía vencida», `suspension_origen` `membresia`. Sin fecha nunca se suspende. Renovar o cambiar el vencimiento a una fecha vigente reactiva solo las suspensiones por membresía. Idempotente; también corre al arrancar y cada hora. Con límite de 30 peticiones por minuto. Ver docs/membresias.md.',
        parameters: [{ name: 'x-cron-secret', in: 'header', required: true, schema: { type: 'string' } }],
        responses: {
          ...ok('Revisión hecha', { type: 'object', properties: { suspendidos: { type: 'integer', minimum: 0 } } }),
          ...error('401', 'Secreto ausente o incorrecto'),
          503: {
            description: 'CRON_SECRET no está configurado en el servidor',
            content: json({
              type: 'object',
              properties: { success: { const: false }, codigo: { const: 'cron_no_configurado' }, message: { type: 'string' } }
            })
          },
          ...error('429', 'Demasiadas peticiones')
        }
      }
    },
    '/dispositivos': {
      put: {
        tags: ['App del cliente'],
        summary: 'Registrar o renovar el token de notificaciones push (RF-47, RF-102)',
        description:
          'Clientes y personal (RF-102). Token de Firebase Cloud Messaging del teléfono. Los clientes se guardan en `Dispositivos` y el personal en `DispositivosPersonal`; un token es de una sola cuenta: si se registra en una tabla se borra de la otra. Al personal de gestión de sucursal (admin de sucursal, cajero, empleado) le llega `data` `{tipo: pedido_demorado, pedido_id, sucursal_id, ruta: /personal/pedidos}` por el canal Android `pedidos_nuevos`. Se llama al iniciar sesión (si el cliente dio el permiso de notificaciones) y cuando FCM renueva el token. Si el token era de otro cliente, pasa a este (RN-31). Máximo 10 por cliente: al pasar de 10 se borra el que lleva más tiempo sin renovarse. Las notificaciones llevan `data` `{tipo: pedido|pago, pedido_id, estado, ruta: /pedidos/<id>}` y en Android usan el canal `pedidos`.',
        ...protegido([...GRUPO.CLIENTE, ...GRUPO.PERSONAL, ...GRUPO.REPARTO]),
        ...cuerpo({
          type: 'object',
          required: ['token', 'plataforma'],
          properties: {
            token: { type: 'string', minLength: 1, maxLength: 255 },
            plataforma: { type: 'string', enum: ['android', 'ios'] }
          }
        }),
        responses: {
          ...ok('Registrado', {
            type: 'object',
            properties: {
              plataforma: { type: 'string', enum: ['android', 'ios'] },
              ultimo_registro: { type: 'string', format: 'date-time' }
            }
          }),
          ...E400,
          ...E401,
          ...E403
        }
      },
      delete: {
        tags: ['App del cliente'],
        summary: 'Dejar de recibir notificaciones en este teléfono',
        description:
          'Al cerrar sesión, al desactivar las notificaciones y antes de eliminar la cuenta. Solo borra el token si es del cliente de la sesión; si no existe responde igual 200 (el resultado es el mismo).',
        ...protegido([...GRUPO.CLIENTE, ...GRUPO.PERSONAL, ...GRUPO.REPARTO]),
        ...cuerpo({ type: 'object', required: ['token'], properties: { token: { type: 'string', minLength: 1, maxLength: 255 } } }),
        responses: { ...ok('Eliminado', undefined), ...E400, ...E401, ...E403 }
      }
    },
    '/privacidad/mis-datos': {
      get: {
        tags: ['App del cliente'],
        summary: 'Descargar mis datos (LOPDP: acceso y portabilidad)',
        ...protegido(GRUPO.CLIENTE),
        responses: {
          ...ok('Datos', {
            type: 'object',
            properties: {
              generado_en: { type: 'string', format: 'date-time' },
              cliente: { type: 'object', description: 'identificacion, nombres, apellidos, correo_electronico, telefono, tipo_cliente (solo si quedó guardado: campo obsoleto), registrado_en, actualizado_en' },
              foto_perfil: { type: ['object', 'null'], description: 'tipo, actualizada_en, imagen_base64' },
              ingreso_biometrico: lista({ type: 'object', description: 'dispositivo, activado_en, ultimo_uso (sin la credencial)' }),
              carrito: lista({ type: 'object', description: 'producto (nombre), cantidad, agregado_en' }),
              restaurantes: lista({ type: 'object', description: 'restaurante, estado, origen, version_legal, afiliado_en (con quién compartió sus datos)' }),
              notificaciones: lista({ type: 'object', description: 'plataforma, token (FCM), ultimo_registro: teléfonos que reciben notificaciones push' }),
              proveedores_vinculados: lista(ref('ProveedorVinculado')),
              calificaciones: lista({ type: 'object', description: 'pedido_id, estrellas, calificado_en (las estrellas dadas a pedidos entregados)' }),
              direcciones: lista({ type: 'object', description: 'alias, calle, referencia, latitud, longitud, creada_en, actualizada_en (direcciones guardadas para domicilio)' }),
              aceptacion_legal: { type: ['object', 'null'], description: 'version, aceptado_en' },
              pedidos: lista({ type: 'object', description: 'id, fecha, hora, modalidad, estado, valor_total, costo_envio, distancia_km, direccion_entrega, en_camino_en, productos[], pago' })
            }
          }),
          ...E401,
          ...E403
        }
      }
    },
    '/privacidad/mi-cuenta': {
      delete: {
        tags: ['App del cliente'],
        summary: 'Eliminar mi cuenta (LOPDP art. 15)',
        description: [
          'Confirma con la contraseña o, en una cuenta sin contraseña propia (creada con Google o Apple), con `id_token` de menos de 5 minutos (RN-33; si no, 401 `reautenticacion_requerida`).',
          'No se permite con pedidos en curso (no entregados ni cancelados; `en camino` cuenta como en curso).',
          'Borra foto, direcciones guardadas, carrito, credenciales biométricas, dispositivos y proveedores vinculados (RN-34), pone en null `direccion_entrega` de sus pedidos, y reemplaza identificacion por "ELIMINADO-<id>", nombres "Cliente", apellidos "eliminado",',
          'correo "eliminado-<id>@eliminado.invalid", telefono null, contraseña aleatoria, datos legales null y marca eliminado_en.',
          'La fila se conserva (los pedidos y pagos la referencian, anónimos). Las sesiones abiertas dejan de valer.'
        ].join(' '),
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({
          type: 'object',
          description: 'contrasenia, o id_token si la cuenta no tiene contraseña propia.',
          properties: { contrasenia: { type: 'string' }, id_token: { type: 'string' } }
        }),
        responses: { ...ok('Cuenta eliminada', undefined), ...E400, ...E401, ...E403, ...E404 }
      }
    },
    // ----------------------------------------- Direcciones y envíos (M14)
    '/direcciones': {
      get: {
        tags: ['Envíos a domicilio'],
        summary: 'Mis direcciones de entrega (RF-105)',
        ...protegido(GRUPO.CLIENTE),
        responses: { ...ok('Lista', lista(ref('DireccionCliente'))), ...E401, ...E403 }
      },
      post: {
        tags: ['Envíos a domicilio'],
        summary: 'Guardar una dirección de entrega (máx. 5, RF-105)',
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({
          type: 'object',
          required: ['alias', 'calle', 'latitud', 'longitud'],
          properties: {
            alias: { type: 'string', maxLength: 40 },
            calle: { type: 'string', maxLength: 200 },
            referencia: { type: ['string', 'null'], maxLength: 200 },
            latitud: { type: 'number', minimum: -90, maximum: 90 },
            longitud: { type: 'number', minimum: -180, maximum: 180 }
          }
        }),
        responses: {
          ...ok('Creada', ref('DireccionCliente'), '201'),
          ...E400,
          ...E401,
          ...E403,
          ...error('409', 'Límite de 5 direcciones alcanzado (`codigo: "limite_direcciones"`)')
        }
      }
    },
    '/direcciones/{id}': {
      parameters: [idParam()],
      put: {
        tags: ['Envíos a domicilio'],
        summary: 'Editar una dirección propia (campos parciales)',
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({
          type: 'object',
          properties: {
            alias: { type: 'string', maxLength: 40 },
            calle: { type: 'string', maxLength: 200 },
            referencia: { type: ['string', 'null'], maxLength: 200 },
            latitud: { type: 'number', minimum: -90, maximum: 90 },
            longitud: { type: 'number', minimum: -180, maximum: 180 }
          }
        }),
        responses: { ...ok('Actualizada', ref('DireccionCliente')), ...E400, ...E401, ...E403, ...E404 }
      },
      delete: {
        tags: ['Envíos a domicilio'],
        summary: 'Eliminar una dirección propia (los pedidos conservan su copia)',
        ...protegido(GRUPO.CLIENTE),
        responses: { ...ok('Eliminada', undefined), ...E401, ...E403, ...E404 }
      }
    },
    '/entregas/cotizar': {
      post: {
        tags: ['Envíos a domicilio'],
        summary: 'Cotizar envío a domicilio (RF-104, RN-89)',
        ...protegido(GRUPO.CLIENTE),
        ...cuerpo({
          type: 'object',
          required: ['sucursal_id', 'direccion_id', 'subtotal'],
          properties: {
            sucursal_id: { type: 'integer', minimum: 1 },
            direccion_id: { type: 'integer', minimum: 1 },
            subtotal: { type: 'number', minimum: 0 }
          }
        }),
        responses: { ...ok('Cotización', ref('CotizacionEnvio')), ...E400, ...E401, ...E403, ...E404 }
      }
    },
    '/entregas': {
      get: {
        tags: ['Envíos a domicilio'],
        summary: 'Entregas disponibles y asignadas al repartidor (RF-106, RN-93)',
        description:
          'Devuelve `{disponibles, mias}` de la sucursal del repartidor. `disponibles` son pedidos domicilio en `listo` sin repartidor (sin dirección ni datos del cliente). `mias` son los asignados al repartidor en `listo` o `en camino`, con dirección, nombre y teléfono del cliente.',
        'x-reglas': ['RN-91', 'RN-93'],
        ...protegido(GRUPO.REPARTO),
        responses: {
          ...ok('Entregas', {
            type: 'object',
            properties: {
              disponibles: lista(ref('Entrega')),
              mias: lista(ref('Entrega'))
            }
          }),
          ...E401,
          ...E403
        }
      }
    },
    '/entregas/cobros': {
      get: {
        tags: ['Envíos a domicilio'],
        summary: 'Efectivo cobrado por cada repartidor, para el cierre de caja (RF-108)',
        description:
          'Suma los pagos en efectivo aprobados que cobró cada repartidor al entregar, por día de cobro en hora local. No incluye lo cobrado en caja ni con tarjeta. Fechas incluidas; sin `desde` ni `hasta`: hoy; solo `desde`: hasta hoy; solo `hasta`: ese día.',
        'x-reglas': ['RN-21'],
        ...protegido(GRUPO.GESTION),
        parameters: [
          { name: 'desde', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'hasta', in: 'query', schema: { type: 'string', format: 'date' } }
        ],
        responses: {
          ...ok('Resumen', {
            type: 'object',
            properties: {
              desde: { type: 'string', format: 'date' },
              hasta: { type: 'string', format: 'date' },
              total: { type: 'number' },
              repartidores: lista({
                type: 'object',
                properties: {
                  repartidor: {
                    type: 'object',
                    properties: { id: { type: 'integer' }, nombres: { type: 'string' }, apellidos: { type: 'string' } }
                  },
                  sucursal_id: { type: 'integer' },
                  cobros: { type: 'integer', description: 'Pedidos cobrados' },
                  total: { type: 'number' }
                }
              })
            }
          }),
          ...E400,
          ...E401,
          ...E403
        }
      }
    },
    '/entregas/{id}/tomar': {
      parameters: [idParam()],
      post: {
        tags: ['Envíos a domicilio'],
        summary: 'Tomar un pedido a domicilio listo de la sucursal (RF-106, RN-91)',
        description: 'Bloqueo de fila: si otro repartidor ya lo tomó, 409. Fuera del alcance: 404. Idempotente para el mismo repartidor. Fija `repartidor_id` y, si faltaba, `empleado_id`.',
        'x-reglas': ['RN-02', 'RN-91'],
        ...protegido(GRUPO.REPARTO),
        responses: { ...ok('Tomada', ref('Entrega')), ...E400, ...E401, ...E403, ...E404, ...error('409', 'Ya fue tomado por otro repartidor') }
      }
    },
    '/entregas/{id}/en-camino': {
      parameters: [idParam()],
      post: {
        tags: ['Envíos a domicilio'],
        summary: 'Marcar entrega en camino (RF-107)',
        description: 'Solo el repartidor asignado; pasa `listo → en camino`, fija `en_camino_en` y envía push «Tu pedido #N va en camino» al cliente.',
        'x-reglas': ['RN-91'],
        ...protegido(GRUPO.REPARTO),
        responses: { ...ok('En camino', ref('Entrega')), ...E400, ...E401, ...E403, ...E404 }
      }
    },
    '/entregas/{id}/entregar': {
      parameters: [idParam()],
      post: {
        tags: ['Envíos a domicilio'],
        summary: 'Confirmar entrega al cliente con código y cobro opcional en efectivo (RF-108)',
        description:
          'Solo el repartidor asignado desde `en camino`. Valida `codigo_retiro` con las reglas de RF-98 (429 al agotar 5 intentos; si falla no cobra y guarda el intento). Sin pago aprobado exige `cobro_efectivo: true` (si no, 409 `cobro_requerido`) y aprueba el pago en efectivo en la misma transacción. Con pago ya aprobado y `cobro_efectivo: true`, responde 409 `ya_pagado`.',
        'x-reglas': ['RN-91', 'RN-93'],
        ...protegido(GRUPO.REPARTO),
        ...cuerpo({
          type: 'object',
          required: ['codigo_retiro'],
          properties: {
            codigo_retiro: { type: 'string', pattern: '^\\d{4}$' },
            cobro_efectivo: { type: 'boolean' }
          }
        }),
        responses: {
          ...ok('Entregado', ref('Entrega')),
          ...E400,
          ...E401,
          ...E403,
          ...E404,
          ...error('409', '`cobro_requerido` o `ya_pagado`'),
          ...error('429', 'Demasiados intentos de código de retiro')
        }
      }
    },
    '/entregas/{id}/repartidor': {
      parameters: [idParam()],
      put: {
        tags: ['Envíos a domicilio'],
        summary: 'Reasignar o liberar repartidor de un pedido a domicilio',
        description: 'Solo admin dentro de su alcance. `repartidor_id: null` lo libera (solo en `listo`). Con id, reasigna en `listo` o `en camino` a un repartidor de esa sucursal. Nunca expone la dirección ni el teléfono del cliente (RN-93).',
        'x-reglas': ['RN-21', 'RN-93'],
        ...protegido(GRUPO.ADMIN),
        ...cuerpo({
          type: 'object',
          required: ['repartidor_id'],
          properties: { repartidor_id: { type: ['integer', 'null'], minimum: 1 } }
        }),
        responses: { ...ok('Repartidor actualizado', ref('Entrega')), ...E400, ...E401, ...E403, ...E404 }
      }
    },

    '/openapi.json': {
      get: { tags: ['Sistema'], summary: 'Este documento', responses: { 200: { description: 'OpenAPI 3.1' } } }
    },

    // ----------------------------------- Páginas HTML (fuera de /api/v1)
    '/legal/terminos': { get: { tags: ['Páginas públicas'], summary: 'Términos (HTML con colores de marca)', ...pagina('Página') } },
    '/legal/privacidad': { get: { tags: ['Páginas públicas'], summary: 'Política de datos (HTML); URL para las tiendas', ...pagina('Página') } },
    '/legal/eliminar-cuenta': { get: { tags: ['Páginas públicas'], summary: 'Cómo eliminar la cuenta (HTML); enlace que exige Google Play', ...pagina('Página') } },
    '/pagos/payphone/ir': {
      get: {
        tags: ['Páginas públicas'],
        summary: 'Página intermedia que abre el formulario de Payphone',
        description:
          'Payphone responde "No autorizado" si el pago no llega con el Referer del dominio registrado. Esta página (Referrer-Policy: origin, CSP con nonce) redirige a `u`, que solo puede ser https://*.payphonetodoesposible.com.',
        parameters: [{ name: 'u', in: 'query', required: true, schema: { type: 'string', format: 'uri' } }],
        ...pagina('Redirección (400 si `u` no es de Payphone)')
      }
    },
    '/pagos/payphone/retorno': {
      get: {
        tags: ['Páginas públicas'],
        summary: 'URL de respuesta de Payphone (PAYPHONE_RESPONSE_URL)',
        description: [
          'Payphone vuelve con ?id=<transactionId>&clientTransactionId=<client_tx_id> (o cancelado=1).',
          'El backend llama a POST /api/button/V2/Confirm {id, clientTxId}; si statusCode = 3 (aprobada) y coinciden clientTransactionId y amount (centavos),',
          'en una transacción marca la TransaccionPayphone aprobada y crea o actualiza el Pago: metodo tarjeta, numero_referencia "Payphone <transactionId>",',
          'estado aprobado (reembolsado si el pedido ya estaba cancelado). Idempotente. Cancelado o rechazado: la transacción pasa a cancelada y no se crea pago.',
          'La página muestra el resultado y un botón a saborpolitecnico://app/pedidos/<id>/pago.'
        ].join(' '),
        parameters: [
          { name: 'id', in: 'query', schema: { type: 'string' } },
          { name: 'clientTransactionId', in: 'query', schema: { type: 'string' } },
          { name: 'cancelado', in: 'query', schema: { type: 'string' } }
        ],
        ...pagina('Resultado del pago (404 si la transacción no existe, 502 si Payphone no confirma)')
      }
    }
  }
};

/** GET públicos que se revalidan con ETag (middlewares/cache.js). */
export const RUTAS_REVALIDABLES = [
  '/legal',
  '/legal/{tipo}',
  '/sucursales',
  '/sucursales/{id}',
  '/categorias',
  '/categorias/{id}',
  '/productos',
  '/productos/{id}'
];

for (const ruta of RUTAS_REVALIDABLES) {
  const op = openapi.paths[ruta].get;
  op['x-cache'] = 'no-cache';
  op.parameters = [
    ...(op.parameters ?? []),
    {
      name: 'If-None-Match',
      in: 'header',
      required: false,
      schema: { type: 'string' },
      description: 'ETag de la respuesta guardada; si no cambió, 304 sin cuerpo.'
    }
  ];
  op.responses['200'].headers = {
    ETag: { schema: { type: 'string' }, description: 'Versión de la respuesta (débil, W/"…").' },
    'Cache-Control': { schema: { const: 'no-cache' } }
  };
  op.responses['304'] = { description: 'Sin cambios desde el ETag de If-None-Match (sin cuerpo).' };
}

/** Operaciones que piden App Check: la cabecera se añade a cada una. */
export const RUTAS_CON_APP_CHECK = Object.freeze([
  ['/clientes', 'post'],
  ['/auth/biometrico', 'post'],
  ['/auth/biometrico', 'delete'],
  ['/auth/biometrico/activar', 'post'],
  ['/auth/social', 'post'],
  ['/auth/social/registro', 'post'],
  ['/auth/social/vincular', 'post'],
  ['/auth/social/{proveedor}', 'delete'],
  ['/pagos/payphone/preparar', 'post'],
  ['/dispositivos', 'put'],
  ['/dispositivos', 'delete']
]);

for (const [ruta, metodo] of RUTAS_CON_APP_CHECK) {
  const operacion = openapi.paths[ruta][metodo];
  operacion.parameters = [...(operacion.parameters ?? []), APP_CHECK];
}
