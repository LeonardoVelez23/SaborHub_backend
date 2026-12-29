import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from './config/env.js';
import * as modelos from './models/index.js';
import { crearTransacciones } from './repositories/transacciones.js';
import { crearPedidoRepository } from './repositories/pedidoRepository.js';
import { crearProductoRepository } from './repositories/productoRepository.js';
import { crearCategoriaRepository } from './repositories/categoriaRepository.js';
import { crearClienteRepository } from './repositories/clienteRepository.js';
import { crearEmpleadoRepository } from './repositories/empleadoRepository.js';
import { crearFotoPerfilRepository } from './repositories/fotoPerfilRepository.js';
import { crearPrivacidadRepository } from './repositories/privacidadRepository.js';
import { crearPagoRepository } from './repositories/pagoRepository.js';
import { crearTransaccionPagoRepository } from './repositories/transaccionPagoRepository.js';
import { crearCuentaRepository } from './repositories/cuentaRepository.js';
import { crearCredencialRepository } from './repositories/credencialRepository.js';
import { crearCarritoRepository } from './repositories/carritoRepository.js';
import { crearSucursalRepository } from './repositories/sucursalRepository.js';
import { crearRestauranteRepository } from './repositories/restauranteRepository.js';
import { crearAfiliacionRepository } from './repositories/afiliacionRepository.js';
import { crearMesaRepository } from './repositories/mesaRepository.js';
import { crearDispositivoRepository } from './repositories/dispositivoRepository.js';
import { crearDispositivoPersonalRepository } from './repositories/dispositivoPersonalRepository.js';
import { crearPedidoDemoradoService } from './services/pedidoDemoradoService.js';
import { crearCalificacionRepository } from './repositories/calificacionRepository.js';
import { crearIdentidadRepository } from './repositories/identidadRepository.js';
import { crearDireccionRepository } from './repositories/direccionRepository.js';
import { crearDireccionService } from './services/direccionService.js';
import { crearEntregaService } from './services/entregaService.js';
import { crearCobrosRepartoService } from './services/cobrosRepartoService.js';
import { crearDispositivoService } from './services/dispositivoService.js';
import { crearNotificacionService } from './services/notificacionService.js';
import { crearAvisoCatalogoService } from './services/avisoCatalogoService.js';
import { crearEnviadorFcm } from './services/push/enviadorFcm.js';
import { crearFirebaseAdmin } from './services/firebase/admin.js';
import { crearVerificadorIdentidad } from './services/firebase/verificadorIdentidad.js';
import { crearVerificadorAppCheck } from './services/firebase/verificadorAppCheck.js';
import { crearSocialService } from './services/socialService.js';
import { crearMesaService } from './services/mesaService.js';
import { crearAfiliacionService } from './services/afiliacionService.js';
import { crearRestauranteService, crearSucursalService } from './services/restauranteService.js';
import { crearMembresiaAutomaticaService } from './services/membresiaAutomaticaService.js';
import { crearPedidoService } from './services/pedidoService.js';
import { crearEstadisticasService } from './services/estadisticasService.js';
import { crearPagoService } from './services/pagoService.js';
import { crearProductoService } from './services/productoService.js';
import { crearProductoImagenService } from './services/productoImagenService.js';
import { crearAlmacenSupabase } from './services/almacen/supabaseStorage.js';
import { crearCategoriaService } from './services/categoriaService.js';
import { crearClienteService } from './services/clienteService.js';
import { crearEmpleadoService } from './services/empleadoService.js';
import { crearPerfilService } from './services/perfilService.js';
import { crearPrivacidadService } from './services/privacidadService.js';
import { crearContrasenias } from './services/contrasenias.js';
import { crearOtpService } from './services/otpService.js';
import { crearSesionService } from './services/sesionService.js';
import { crearAuthService } from './services/authService.js';
import { crearBiometricoService } from './services/biometricoService.js';
import { crearCarritoService } from './services/carritoService.js';
import { crearTiempoEstimadoService } from './services/tiempoEstimadoService.js';
import { sendPasswordResetEmail } from './services/emailService.js';
import { GRUPO, nivelDeCargo, rolDeCargo } from './utils/roles.js';
import { emitirToken } from './utils/sesion.js';
import { VERSION_LEGAL } from './legal/documentos.js';
import { crearPagoTarjetaService } from './services/pagoTarjetaService.js';
import { crearPasarelaPayphone } from './services/pasarelas/payphone.js';
import { ahoraLocal } from './utils/reloj.js';
import { crearCalificacionService } from './services/calificacionService.js';
import { crearRecomendadorService } from './services/recomendadorService.js';
import { politicas } from './services/politicas.js';

/**
 * Raíz de composición (inversión de dependencias): el único lugar que une
 * los servicios con sus implementaciones reales (Sequelize, Payphone,
 * reloj). Los controladores usan los servicios ya armados; los tests
 * pueden armar los suyos con dependencias en memoria.
 */

const transacciones = crearTransacciones(modelos);

const repositorios = {
  pedidos: crearPedidoRepository(modelos),
  productos: crearProductoRepository(modelos),
  categorias: crearCategoriaRepository(modelos),
  clientes: crearClienteRepository(modelos),
  empleados: crearEmpleadoRepository(modelos),
  fotos: crearFotoPerfilRepository(modelos),
  privacidad: crearPrivacidadRepository(modelos),
  pagos: crearPagoRepository(modelos),
  intentos: crearTransaccionPagoRepository(modelos),
  cuentas: crearCuentaRepository(modelos),
  credenciales: crearCredencialRepository(modelos),
  carritos: crearCarritoRepository(modelos),
  sucursales: crearSucursalRepository(modelos),
  restaurantes: crearRestauranteRepository(modelos),
  afiliaciones: crearAfiliacionRepository(modelos),
  mesas: crearMesaRepository(modelos),
  dispositivos: crearDispositivoRepository(modelos),
  dispositivosPersonal: crearDispositivoPersonalRepository(modelos),
  identidades: crearIdentidadRepository(modelos),
  calificaciones: crearCalificacionRepository(modelos),
  direcciones: crearDireccionRepository(modelos)
};

const contrasenias = crearContrasenias(bcrypt);

export const otpService = crearOtpService({ cuentas: repositorios.cuentas, secreto: config.jwtSecret });
const otps = otpService;

/** Cambiar de pasarela = cambiar esta línea (contrato en pasarelas/pasarelaPago.js). */
const pasarela = crearPasarelaPayphone(config.payphone);

/** Una sola app de firebase-admin para FCM, el ingreso social y App Check. */
const firebase = crearFirebaseAdmin({ cuentaServicio: config.firebaseServiceAccount });

/** Comprueba que la petición viene de la app original (RNF-24). */
export const verificadorAppCheck = crearVerificadorAppCheck({ firebase });

const enviadorFcm = crearEnviadorFcm({ firebase });

/** Notificaciones push del pedido y del pago (RF-46, RN-29). */
export const notificacionService = crearNotificacionService({
  dispositivos: repositorios.dispositivos,
  enviador: enviadorFcm
});

/** Aviso silencioso al topic sucursal_<id> cuando cambia su menú (ver README, Caché). */
const avisos = crearAvisoCatalogoService({
  enviador: enviadorFcm,
  sucursalesDeRestaurante: repositorios.sucursales.idsDeRestaurante
});

/** Ingreso con Google o Apple (RF-49 a RF-51, RN-32 a RN-34). */
export const socialService = crearSocialService({
  identidades: repositorios.identidades,
  clientes: repositorios.clientes,
  empleados: repositorios.empleados,
  verificador: crearVerificadorIdentidad({ firebase }),
  contrasenias,
  transacciones,
  emitirToken,
  rolDeCargo,
  versionLegal: VERSION_LEGAL
});

/** Teléfonos que reciben las notificaciones (RF-47). */
export const dispositivoService = crearDispositivoService({
  clientes: repositorios.dispositivos,
  personal: repositorios.dispositivosPersonal
});

/** Aviso de pedidos demorados al personal y al cliente (RF-102, RN-86). */
export const pedidoDemoradoService = crearPedidoDemoradoService({
  pedidos: repositorios.pedidos,
  dispositivosPersonal: repositorios.dispositivosPersonal,
  dispositivosCliente: repositorios.dispositivos,
  enviador: enviadorFcm,
  minutos: config.pedidoDemoraMinutos,
  rolDeCargo,
  nivelDeCargo,
  rolesDeGestion: GRUPO.GESTION
});

/** Clientes por restaurante (DERCAS 12, RF-43 a RF-45). */
export const afiliacionService = crearAfiliacionService({
  afiliaciones: repositorios.afiliaciones,
  restaurantes: repositorios.restaurantes,
  versionLegal: VERSION_LEGAL
});

/** Tiempo estimado de preparación por sucursal (mediana reciente + cola). */
export const tiempoEstimadoService = crearTiempoEstimadoService({ pedidos: repositorios.pedidos });

export const pedidoService = crearPedidoService({
  afiliacion: afiliacionService,
  pedidos: repositorios.pedidos,
  productos: repositorios.productos,
  pagos: repositorios.pagos,
  clientes: repositorios.clientes,
  mesas: repositorios.mesas,
  empleados: repositorios.empleados,
  carritos: repositorios.carritos,
  sucursales: repositorios.sucursales,
  direcciones: repositorios.direcciones,
  notificaciones: notificacionService,
  avisos,
  politicas,
  transacciones,
  reloj: () => ahoraLocal(),
  aLocal: (instante) => ahoraLocal(instante),
  tiempos: tiempoEstimadoService
});

/** Dashboard (RF-29 a RF-33). */
export const estadisticasService = crearEstadisticasService({
  pedidos: repositorios.pedidos,
  clientes: repositorios.clientes
});

export const pagoService = crearPagoService({
  pagos: repositorios.pagos,
  pedidos: repositorios.pedidos,
  notificaciones: notificacionService,
  politicas
});

/** Cambiar de almacén = cambiar esta línea (contrato en almacen/almacenImagenes.js). */
const almacenImagenes = crearAlmacenSupabase(config.supabaseStorage);

export const productoService = crearProductoService({
  almacen: almacenImagenes,
  productos: repositorios.productos,
  categorias: repositorios.categorias,
  sucursales: repositorios.sucursales,
  avisos
});

export const productoImagenService = crearProductoImagenService({
  almacen: almacenImagenes,
  productos: repositorios.productos,
  sucursales: repositorios.sucursales,
  avisos
});

export const categoriaService = crearCategoriaService({
  categorias: repositorios.categorias,
  sucursales: repositorios.sucursales,
  avisos
});

export const pagoTarjetaService = crearPagoTarjetaService({
  pasarela,
  pedidos: repositorios.pedidos,
  pagos: repositorios.pagos,
  intentos: repositorios.intentos,
  notificaciones: notificacionService,
  transacciones,
  // La app abre nuestra página intermedia, no la de la pasarela (ver /pagos/payphone/ir).
  urlIntermedia: (urlPago) => {
    const ir = new URL('/pagos/payphone/ir', config.payphone.responseUrl);
    ir.searchParams.set('u', urlPago);
    return ir.toString();
  },
  generarReferencia: (pedidoId) => `SP${pedidoId}-${randomBytes(6).toString('hex')}`
});

export const clienteService = crearClienteService({
  clientes: repositorios.clientes,
  empleados: repositorios.empleados,
  afiliacion: afiliacionService,
  otps,
  contrasenias,
  versionLegal: VERSION_LEGAL,
  politicas
});

export const empleadoService = crearEmpleadoService({
  empleados: repositorios.empleados,
  sucursales: repositorios.sucursales,
  otps,
  contrasenias,
  politicas,
  nivelDeCargo
});

export const perfilService = crearPerfilService({
  clientes: repositorios.clientes,
  fotos: repositorios.fotos,
  identidades: repositorios.identidades
});

export const privacidadService = crearPrivacidadService({
  clientes: repositorios.clientes,
  fotos: repositorios.fotos,
  privacidad: repositorios.privacidad,
  afiliaciones: repositorios.afiliaciones,
  dispositivos: repositorios.dispositivos,
  identidades: repositorios.identidades,
  calificaciones: repositorios.calificaciones,
  direcciones: repositorios.direcciones,
  contrasenias,
  transacciones,
  // Cuenta sin contraseña propia: se confirma volviendo a entrar con el proveedor (RN-33).
  confirmarSinContrasenia: socialService.confirmarReciente
});

export const sesionService = crearSesionService({ cuentas: repositorios.cuentas, rolDeCargo, nivelDeCargo });

export const authService = crearAuthService({
  cuentas: repositorios.cuentas,
  otps,
  contrasenias,
  emitirToken,
  rolDeCargo,
  correo: { enviarCodigo: (...datos) => sendPasswordResetEmail(...datos) },
  // En desarrollo el código se ve en la consola (sin correo configurado).
  mostrarCodigo:
    config.nodeEnv === 'development'
      ? (correo, otp) => console.log(`\n🔑 [CÓDIGO OTP ENVIADO A ${correo}]: ${otp}\n`)
      : null
});

export const biometricoService = crearBiometricoService({
  credenciales: repositorios.credenciales,
  clientes: repositorios.clientes,
  emitirToken
});

export const carritoService = crearCarritoService({ carritos: repositorios.carritos, transacciones });

export const restauranteService = crearRestauranteService({ restaurantes: repositorios.restaurantes, avisos });

/** Suspensión automática por membresía vencida (con días de gracia). */
export const membresiaAutomaticaService = crearMembresiaAutomaticaService({
  restaurantes: repositorios.restaurantes,
  avisos,
  gracia: config.membresiaDiasGracia
});

/** Mesas de la sucursal (DERCAS M9). */
export const mesaService = crearMesaService({ mesas: repositorios.mesas, sucursales: repositorios.sucursales });

export const sucursalService = crearSucursalService({
  sucursales: repositorios.sucursales,
  calificaciones: repositorios.calificaciones,
  tiempos: tiempoEstimadoService,
  avisos,
  reloj: () => ahoraLocal()
});

/** Calificación de 1 a 5 de un pedido entregado. */
export const calificacionService = crearCalificacionService({
  calificaciones: repositorios.calificaciones,
  pedidos: repositorios.pedidos,
  sucursales: repositorios.sucursales
});

/** GET /sucursales/recomendadas. */
export const recomendadorService = crearRecomendadorService({
  catalogo: sucursalService,
  productos: repositorios.productos,
  calificaciones: repositorios.calificaciones
});

/** Direcciones de entrega guardadas por el cliente (M14, RF-105). */
export const direccionService = crearDireccionService({
  direcciones: repositorios.direcciones,
  clientes: repositorios.clientes,
  transacciones
});

/** Efectivo cobrado por repartidor para el cierre de caja (RF-108). */
export const cobrosRepartoService = crearCobrosRepartoService({ pagos: repositorios.pagos });

/** Cotización y operación de entregas a domicilio (M14, RF-104, RF-106 a RF-108). */
export const entregaService = crearEntregaService({
  pedidos: repositorios.pedidos,
  pagos: repositorios.pagos,
  sucursales: repositorios.sucursales,
  direcciones: repositorios.direcciones,
  empleados: repositorios.empleados,
  transacciones,
  notificaciones: notificacionService,
  politicas,
  rolDeCargo
});
