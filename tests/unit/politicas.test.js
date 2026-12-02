import { POLITICAS, crearPoliticas, politicas } from '../../src/services/politicas.js';

const admin = { id: 1, rol: 'admin', nivel: 'sucursal' };
const superadmin = { id: 2, rol: 'admin', nivel: 'plataforma' };
const cajero = { id: 3, rol: 'cajero', nivel: 'sucursal' };
const mesero = { id: 4, rol: 'mesero', nivel: 'sucursal' };
const cocinero = { id: 5, rol: 'cocinero', nivel: 'sucursal' };
const cliente = { id: 9, rol: 'cliente', nivel: null };
const { puede } = politicas;

describe('políticas de permisos', () => {
  it('una acción sin política es un error de programación', () => {
    expect(() => puede(admin, 'no.existe')).toThrow('Acción sin política: no.existe');
  });

  it('cuenta.modificar: el admin o el propio usuario (RN-16)', () => {
    expect(puede(admin, 'cuenta.modificar', { id: 77 })).toBe(true);
    expect(puede(cajero, 'cuenta.modificar', { id: '3' })).toBe(true);
    expect(puede(cajero, 'cuenta.modificar', { id: 77 })).toBe(false);
  });

  it('cuenta.contrasenia_sin_otp: solo el admin y solo sobre otra cuenta', () => {
    expect(puede(admin, 'cuenta.contrasenia_sin_otp', { id: 77 })).toBe(true);
    expect(puede(admin, 'cuenta.contrasenia_sin_otp', { id: 1 })).toBe(false);
    expect(puede(cajero, 'cuenta.contrasenia_sin_otp', { id: 77 })).toBe(false);
  });

  it('empleado.ver y empleado.cambiar_cargo_o_turno', () => {
    expect(puede(admin, 'empleado.ver', { id: 77 })).toBe(true);
    expect(puede(mesero, 'empleado.ver', { id: 4 })).toBe(true);
    expect(puede(mesero, 'empleado.ver', { id: 77 })).toBe(false);
    expect(puede(admin, 'empleado.cambiar_cargo_o_turno')).toBe(true);
    expect(puede(cajero, 'empleado.cambiar_cargo_o_turno')).toBe(false);
  });

  it('cliente.ver: el cliente solo el suyo; el personal pasa (su alcance se filtra aparte)', () => {
    expect(puede(cliente, 'cliente.ver', { id: '9' })).toBe(true);
    expect(puede(cliente, 'cliente.ver', { id: 10 })).toBe(false);
    expect(puede(mesero, 'cliente.ver', { id: 10 })).toBe(true);
  });

  it('cliente.administrar_cuenta: solo el superadmin (RN-28)', () => {
    expect(puede(superadmin, 'cliente.administrar_cuenta')).toBe(true);
    expect(puede(admin, 'cliente.administrar_cuenta')).toBe(false);
    expect(puede(null, 'cliente.administrar_cuenta')).toBe(false);
  });

  it('pedidos: el mesero tiene restricciones y el cocinero no cancela (RN-03, RN-40)', () => {
    expect(puede(mesero, 'pedido.modificar_sin_restricciones')).toBe(false);
    expect(puede(cajero, 'pedido.modificar_sin_restricciones')).toBe(true);
    expect(puede(cocinero, 'pedido.cancelar')).toBe(false);
    expect(puede(cajero, 'pedido.cancelar')).toBe(true);
    expect(puede({ rol: undefined }, 'pedido.cancelar')).toBe(true);
  });

  it('pagos: el cliente solo los de sus pedidos y no fija el estado', () => {
    expect(puede(cliente, 'pago.del_pedido', { clienteId: 9 })).toBe(true);
    expect(puede(cliente, 'pago.del_pedido', { clienteId: 10 })).toBe(false);
    expect(puede(cajero, 'pago.del_pedido', { clienteId: 10 })).toBe(true);
    expect(puede(cliente, 'pago.fijar_estado')).toBe(false);
    expect(puede(cajero, 'pago.fijar_estado')).toBe(true);
  });

  it('se puede ampliar con otra tabla sin tocar los servicios (abierto/cerrado)', () => {
    const propias = crearPoliticas({ ...POLITICAS, 'reporte.ver': (u) => u?.nivel === 'plataforma' });
    expect(propias.puede(superadmin, 'reporte.ver')).toBe(true);
    expect(propias.puede(admin, 'reporte.ver')).toBe(false);
  });
});
