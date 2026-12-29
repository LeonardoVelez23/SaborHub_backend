import { describe, expect, it } from 'vitest';
import {
  MAX_DIRECCIONES,
  aplicarPrivacidadDireccion,
  calcularTotalConEnvio,
  copiaDireccionEntrega,
  cotizarEnvio,
  distanciaEntregaKm,
  estaEnCobertura,
  evaluarEnvioParaPedido,
  resumenEnvioPublico,
  validarConfiguracionEnvio
} from '../../src/services/reglasEnvio.js';
import { ESTADOS, MODALIDADES, validarModalidad, validarTransicion } from '../../src/services/reglasPedido.js';
import { presentarPedido } from '../../src/services/codigoRetiro.js';
import { GRUPO, ROL, nivelDeCargo, rolDeCargo } from '../../src/utils/roles.js';
import { politicas } from '../../src/services/politicas.js';

const SUCURSAL_QUITO = {
  activa: true,
  restaurante: { estado: 'activo' },
  latitud: -0.180653,
  longitud: -78.467834,
  envio_activo: true,
  envio_radio_km: 5,
  envio_costo: 2.25,
  envio_minimo: 10,
  envio_minutos_extra: 20
};

// A ~1.11 km al norte de SUCURSAL_QUITO (0.01° latitud ≈ 1.11 km).
const DIR_CERCA = {
  alias: 'Casa',
  calle: 'Av. Amazonas 123',
  referencia: 'Portón azul',
  latitud: -0.170653,
  longitud: -78.467834
};

// A ~11.12 km al norte de SUCURSAL_QUITO (fuera del radio de 5 km).
const DIR_LEJOS = {
  alias: 'Oficina',
  calle: 'Av. Eloy Alfaro 999',
  referencia: null,
  latitud: -0.080653,
  longitud: -78.467834
};

describe('reglasEnvio (funciones puras)', () => {
  it('calcula distancia haversine en km con 2 decimales y devuelve null si faltan coordenadas', () => {
    expect(distanciaEntregaKm(SUCURSAL_QUITO, SUCURSAL_QUITO)).toBe(0);
    const km = distanciaEntregaKm(SUCURSAL_QUITO, DIR_CERCA);
    expect(km).toBeGreaterThan(1.0);
    expect(km).toBeLessThan(1.2);
    expect(distanciaEntregaKm({ latitud: null, longitud: null }, DIR_CERCA)).toBeNull();
    expect(distanciaEntregaKm(SUCURSAL_QUITO, { latitud: null, longitud: -78.4 })).toBeNull();
  });

  it('evalúa cobertura incluyendo el límite exacto del radio', () => {
    expect(estaEnCobertura(5, 5)).toBe(true);
    expect(estaEnCobertura(4.99, 5)).toBe(true);
    expect(estaEnCobertura(5.01, 5)).toBe(false);
    expect(estaEnCobertura(null, 5)).toBe(false);
    expect(estaEnCobertura(1, null)).toBe(false);
  });

  it('calcula el total sumando subtotal y costo de envío redondeado a centavos (RN-90)', () => {
    expect(calcularTotalConEnvio(10.1, 2.2)).toBe(12.3);
    expect(calcularTotalConEnvio(10.005, 1.5)).toBe(11.51);
    expect(calcularTotalConEnvio(0, 0)).toBe(0);
  });

  it('cotiza correctamente según disponibilidad, cobertura y mínimo (RN-89)', () => {
    const ok = cotizarEnvio({ sucursal: SUCURSAL_QUITO, direccion: DIR_CERCA, subtotal: 10 });
    expect(ok).toMatchObject({
      disponible: true,
      motivo: null,
      costo_envio: 2.25,
      minimo: 10,
      minutos_extra: 20
    });
    expect(ok.distancia_km).toBeGreaterThan(1);

    const desactivado = cotizarEnvio({
      sucursal: { ...SUCURSAL_QUITO, envio_activo: false },
      direccion: DIR_CERCA,
      subtotal: 20
    });
    expect(desactivado).toMatchObject({ disponible: false, motivo: 'envio_no_disponible' });

    const inactiva = cotizarEnvio({
      sucursal: { ...SUCURSAL_QUITO, activa: false },
      direccion: DIR_CERCA,
      subtotal: 20
    });
    expect(inactiva).toMatchObject({ disponible: false, motivo: 'envio_no_disponible' });

    const fuera = cotizarEnvio({ sucursal: SUCURSAL_QUITO, direccion: DIR_LEJOS, subtotal: 20 });
    expect(fuera).toMatchObject({ disponible: false, motivo: 'fuera_de_cobertura' });
    expect(fuera.distancia_km).toBeGreaterThan(10);

    const bajoMinimo = cotizarEnvio({ sucursal: SUCURSAL_QUITO, direccion: DIR_CERCA, subtotal: 9.99 });
    expect(bajoMinimo).toMatchObject({ disponible: false, motivo: 'minimo_no_alcanzado' });
  });

  it('evaluarEnvioParaPedido congela los datos o lanza ErrorNegocio con código estable', () => {
    const congelado = evaluarEnvioParaPedido({ sucursal: SUCURSAL_QUITO, direccion: DIR_CERCA, subtotal: 12.5 });
    expect(congelado).toMatchObject({
      costo_envio: 2.25,
      valor_total: 14.75,
      direccion_entrega: copiaDireccionEntrega(DIR_CERCA)
    });
    expect(congelado.distancia_km).toBeGreaterThan(1);

    expect(() =>
      evaluarEnvioParaPedido({ sucursal: { ...SUCURSAL_QUITO, envio_activo: false }, direccion: DIR_CERCA, subtotal: 20 })
    ).toThrow(expect.objectContaining({ status: 400, codigo: 'envio_no_disponible' }));

    expect(() =>
      evaluarEnvioParaPedido({ sucursal: SUCURSAL_QUITO, direccion: DIR_LEJOS, subtotal: 20 })
    ).toThrow(expect.objectContaining({ status: 400, codigo: 'fuera_de_cobertura' }));

    expect(() =>
      evaluarEnvioParaPedido({ sucursal: SUCURSAL_QUITO, direccion: DIR_CERCA, subtotal: 5 })
    ).toThrow(expect.objectContaining({ status: 400, codigo: 'minimo_no_alcanzado' }));
  });

  it('valida la configuración de envío de una sucursal y sus rangos', () => {
    expect(MAX_DIRECCIONES).toBe(5);
    expect(
      validarConfiguracionEnvio(
        { envio_activo: true, envio_radio_km: 3.5, envio_costo: 1.5, envio_minimo: 5, envio_minutos_extra: 15 },
        { latitud: -0.18, longitud: -78.46 }
      )
    ).toEqual({
      envio_activo: true,
      envio_radio_km: 3.5,
      envio_costo: 1.5,
      envio_minimo: 5,
      envio_minutos_extra: 15
    });

    // Activar sin coordenadas o sin radio falla.
    expect(() => validarConfiguracionEnvio({ envio_activo: true, envio_radio_km: 5 }, {})).toThrow('coordenadas');
    expect(() =>
      validarConfiguracionEnvio({ envio_activo: true }, { latitud: -0.18, longitud: -78.46 })
    ).toThrow('envio_radio_km');
    // Quitar coordenadas con envío activo falla.
    expect(() =>
      validarConfiguracionEnvio({ latitud: null, longitud: null }, SUCURSAL_QUITO)
    ).toThrow('coordenadas');

    // Rangos inválidos.
    expect(() => validarConfiguracionEnvio({ envio_activo: 'si' })).toThrow('true o false');
    expect(() => validarConfiguracionEnvio({ envio_radio_km: 0.05 })).toThrow('0.1 y 50');
    expect(() => validarConfiguracionEnvio({ envio_radio_km: 50.1 })).toThrow('0.1 y 50');
    expect(() => validarConfiguracionEnvio({ envio_costo: -1 })).toThrow('0 y 1000');
    expect(() => validarConfiguracionEnvio({ envio_costo: 1000.01 })).toThrow('0 y 1000');
    expect(() => validarConfiguracionEnvio({ envio_minimo: -0.01 })).toThrow('0 y 1000');
    expect(() => validarConfiguracionEnvio({ envio_minutos_extra: 181 })).toThrow('0 y 180');
    expect(() => validarConfiguracionEnvio({ envio_minutos_extra: 10.5 })).toThrow('entero');

    expect(resumenEnvioPublico({ ...SUCURSAL_QUITO, envio_activo: false })).toBeNull();
    expect(resumenEnvioPublico(SUCURSAL_QUITO)).toEqual({
      radio_km: 5,
      costo: 2.25,
      minimo: 10,
      minutos_extra: 20
    });
  });

  it('oculta dirección, direccion_id y teléfono del cliente cuando no hay permiso (RN-93)', () => {
    const pedido = {
      id: 1,
      modalidad: 'domicilio',
      distancia_km: 1.5,
      costo_envio: 2,
      direccion_id: 9,
      direccion_entrega: DIR_CERCA,
      cliente: { id: 3, nombres: 'Ana', telefono: '0991234567' }
    };
    const oculto = aplicarPrivacidadDireccion(pedido, { puedeVerDireccion: false });
    expect(oculto).not.toHaveProperty('direccion_entrega');
    expect(oculto).not.toHaveProperty('direccion_id');
    expect(oculto.cliente).not.toHaveProperty('telefono');
    expect(oculto).toMatchObject({ distancia_km: 1.5, costo_envio: 2, cliente: { id: 3, nombres: 'Ana' } });

    const visible = aplicarPrivacidadDireccion(pedido, { puedeVerDireccion: true });
    expect(visible.direccion_entrega).toEqual(DIR_CERCA);
    expect(visible.cliente.telefono).toBe('0991234567');

    // En un pedido para retirar, el local sigue viendo el teléfono de contacto.
    const paraRetirar = aplicarPrivacidadDireccion({ ...pedido, modalidad: 'en línea' }, { puedeVerDireccion: false });
    expect(paraRetirar.cliente.telefono).toBe('0991234567');
  });
});

describe('Transiciones y permisos para envíos a domicilio', () => {
  it('incluye modalidad domicilio y estado en camino', () => {
    expect(MODALIDADES).toContain('domicilio');
    expect(ESTADOS).toContain('en camino');
    expect(() => validarModalidad('domicilio')).not.toThrow();
    expect(() => validarModalidad('dron')).toThrow();
  });

  it('en domicilio exige listo → en camino → entregado y prohíbe listo → entregado', () => {
    expect(() => validarTransicion('solicitado', 'confirmado', 'cajero', 'domicilio')).not.toThrow();
    expect(() => validarTransicion('confirmado', 'en preparación', 'cocinero', 'domicilio')).not.toThrow();
    expect(() => validarTransicion('en preparación', 'listo', 'cocinero', 'domicilio')).not.toThrow();
    expect(() => validarTransicion('listo', 'en camino', 'repartidor', 'domicilio')).not.toThrow();
    expect(() => validarTransicion('en camino', 'entregado', 'repartidor', 'domicilio')).not.toThrow();

    expect(() => validarTransicion('listo', 'entregado', 'admin', 'domicilio')).toThrow(/Transiciones válidas/);
    expect(() => validarTransicion('entregado', 'cancelado', 'admin', 'domicilio')).toThrow(/estado final/);
  });

  it('en presencial y en línea nunca pasan por en camino y conservan listo → entregado', () => {
    for (const modalidad of ['presencial', 'en línea']) {
      expect(() => validarTransicion('listo', 'en camino', 'admin', modalidad)).toThrow(/Transiciones válidas/);
      expect(() => validarTransicion('listo', 'entregado', 'cajero', modalidad)).not.toThrow();
    }
  });

  it('un pedido en camino solo lo cancela un admin', () => {
    expect(() => validarTransicion('en camino', 'cancelado', 'admin', 'domicilio')).not.toThrow();
    for (const rol of ['cajero', 'empleado', 'mesero', 'cocinero', 'repartidor']) {
      expect(() => validarTransicion('en camino', 'cancelado', rol, 'domicilio')).toThrow(
        expect.objectContaining({ status: 403 })
      );
    }
  });

  it('rol repartidor tiene nivel sucursal, grupo REPARTO y no entra en PERSONAL', () => {
    expect(rolDeCargo('repartidor')).toBe(ROL.REPARTIDOR);
    expect(rolDeCargo('Repartidor')).toBe(ROL.REPARTIDOR);
    expect(nivelDeCargo('repartidor')).toBe('sucursal');
    expect(GRUPO.REPARTO).toEqual(['repartidor']);
    expect(GRUPO.PERSONAL).not.toContain('repartidor');
  });

  it('políticas de privacidad de dirección y operación de entrega (RN-91, RN-93)', () => {
    const cliente = { id: 10, rol: 'cliente' };
    const otroCliente = { id: 11, rol: 'cliente' };
    const repA = { id: 20, rol: 'repartidor' };
    const repB = { id: 21, rol: 'repartidor' };
    const admin = { id: 1, rol: 'admin', nivel: 'plataforma' };

    const ctxListo = { clienteId: 10, repartidorId: 20, estado: 'listo' };
    const ctxEnCamino = { clienteId: 10, repartidorId: 20, estado: 'en camino' };
    const ctxEntregado = { clienteId: 10, repartidorId: 20, estado: 'entregado' };

    expect(politicas.puede(cliente, 'pedido.ver_direccion', ctxListo)).toBe(true);
    expect(politicas.puede(cliente, 'pedido.ver_direccion', ctxEntregado)).toBe(true);
    expect(politicas.puede(otroCliente, 'pedido.ver_direccion', ctxListo)).toBe(false);
    expect(politicas.puede(repA, 'pedido.ver_direccion', ctxListo)).toBe(true);
    expect(politicas.puede(repA, 'pedido.ver_direccion', ctxEnCamino)).toBe(true);
    expect(politicas.puede(repA, 'pedido.ver_direccion', ctxEntregado)).toBe(false);
    expect(politicas.puede(repB, 'pedido.ver_direccion', ctxListo)).toBe(false);
    expect(politicas.puede(admin, 'pedido.ver_direccion', ctxEnCamino)).toBe(false);

    expect(politicas.puede(repA, 'entrega.operar', { repartidorId: 20 })).toBe(true);
    expect(politicas.puede(repB, 'entrega.operar', { repartidorId: 20 })).toBe(false);
    expect(politicas.puede(admin, 'entrega.operar', { repartidorId: 20 })).toBe(false);

    // presentarPedido marca requiere_codigo para domicilio y oculta dirección al personal.
    const vistaPersonal = presentarPedido(
      {
        id: 5,
        modalidad: 'domicilio',
        codigo_retiro: '1234',
        intentos_codigo: 0,
        direccion_id: 2,
        direccion_entrega: DIR_CERCA,
        distancia_km: 1.1,
        costo_envio: 2,
        cliente: { id: 10, nombres: 'Ana', telefono: '0991112223' }
      },
      { paraCliente: false }
    );
    expect(vistaPersonal.requiere_codigo).toBe(true);
    expect(vistaPersonal).not.toHaveProperty('codigo_retiro');
    expect(vistaPersonal).not.toHaveProperty('direccion_entrega');
    expect(vistaPersonal).not.toHaveProperty('direccion_id');
    expect(vistaPersonal.cliente).not.toHaveProperty('telefono');
    expect(vistaPersonal).toMatchObject({ distancia_km: 1.1, costo_envio: 2 });
  });
});
