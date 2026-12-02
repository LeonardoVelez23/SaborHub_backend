import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { crearAvisoCatalogoService, ESPERA_AVISO_MS } from '../../src/services/avisoCatalogoService.js';
import { crearProductoService } from '../../src/services/productoService.js';
import { crearPedidoService } from '../../src/services/pedidoService.js';
import { crearEnviadorFcm } from '../../src/services/push/enviadorFcm.js';

const send = vi.fn(async () => 'projects/x/messages/1');
vi.mock('firebase-admin/messaging', () => ({ getMessaging: () => ({ send }) }));

const silencioso = () => ({ warn: vi.fn(), error: vi.fn() });

/** Enviador falso: guarda lo que se envió a cada topic. */
const enviadorFalso = () => {
  const enviados = [];
  return { enviados, enviarATopic: vi.fn(async (mensaje) => void enviados.push(mensaje)) };
};

describe('Aviso de catálogo al topic sucursal_<id>', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('envía un mensaje de datos con tipo catalogo y el id en texto, a los 10 s', async () => {
    const enviador = enviadorFalso();
    const avisos = crearAvisoCatalogoService({ enviador });

    avisos.sucursal(3);
    await vi.advanceTimersByTimeAsync(ESPERA_AVISO_MS - 1);
    expect(enviador.enviados).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(enviador.enviados).toEqual([{ topic: 'sucursal_3', datos: { tipo: 'catalogo', sucursal_id: '3' } }]);
  });

  it('agrupa los cambios de 10 s en un solo aviso por sucursal', async () => {
    const enviador = enviadorFalso();
    const avisos = crearAvisoCatalogoService({ enviador });

    avisos.sucursal(3);
    await vi.advanceTimersByTimeAsync(4_000);
    avisos.sucursal(3);
    avisos.sucursal('3');
    avisos.sucursal(5);
    await vi.advanceTimersByTimeAsync(ESPERA_AVISO_MS);

    expect(enviador.enviados.map((m) => m.topic)).toEqual(['sucursal_3', 'sucursal_5']);

    // Pasado el envío, un cambio nuevo programa otro aviso.
    avisos.sucursal(3);
    await vi.advanceTimersByTimeAsync(ESPERA_AVISO_MS);
    expect(enviador.enviados.map((m) => m.topic)).toEqual(['sucursal_3', 'sucursal_5', 'sucursal_3']);
  });

  it('ignora ids inválidos', async () => {
    const enviador = enviadorFalso();
    const avisos = crearAvisoCatalogoService({ enviador });
    for (const id of [null, undefined, 0, -1, 'abc', 2.5]) avisos.sucursal(id);
    await vi.advanceTimersByTimeAsync(ESPERA_AVISO_MS);
    expect(enviador.enviarATopic).not.toHaveBeenCalled();
  });

  it('un fallo de FCM solo queda en el log', async () => {
    const registro = silencioso();
    const enviador = { enviarATopic: vi.fn(async () => Promise.reject(new Error('FCM caído'))) };
    const avisos = crearAvisoCatalogoService({ enviador, registro });

    avisos.sucursal(7);
    await vi.advanceTimersByTimeAsync(ESPERA_AVISO_MS);

    expect(registro.error).toHaveBeenCalledWith(expect.stringContaining('sucursal 7'));
    expect(avisos.pendientes()).toEqual([]);
  });

  it('un cambio del restaurante avisa a todas sus sucursales', async () => {
    const enviador = enviadorFalso();
    const sucursalesDeRestaurante = vi.fn(async () => [1, 2]);
    const avisos = crearAvisoCatalogoService({ enviador, sucursalesDeRestaurante });

    avisos.restaurante(9);
    await vi.advanceTimersByTimeAsync(ESPERA_AVISO_MS);

    expect(sucursalesDeRestaurante).toHaveBeenCalledWith(9);
    expect(enviador.enviados.map((m) => m.topic)).toEqual(['sucursal_1', 'sucursal_2']);
  });
});

describe('Mensaje FCM al topic', () => {
  it('es silencioso: solo data, prioridad normal en Android y segundo plano en iOS', async () => {
    send.mockClear();
    const firebase = { configurado: () => true, app: async () => ({}) };
    const enviador = crearEnviadorFcm({ firebase });

    await enviador.enviarATopic({ topic: 'sucursal_3', datos: { tipo: 'catalogo', sucursal_id: '3' } });

    const mensaje = send.mock.calls[0][0];
    expect(mensaje).toEqual({
      topic: 'sucursal_3',
      data: { tipo: 'catalogo', sucursal_id: '3' },
      android: { priority: 'normal' },
      apns: {
        headers: { 'apns-priority': '5', 'apns-push-type': 'background' },
        payload: { aps: { 'content-available': 1 } }
      }
    });
    expect(mensaje.notification).toBeUndefined();
  });

  it('sin credenciales no envía nada', async () => {
    send.mockClear();
    const enviador = crearEnviadorFcm({ firebase: { configurado: () => false, app: async () => ({}) } });
    expect(await enviador.enviarATopic({ topic: 'sucursal_3', datos: {} })).toEqual({ enviado: false });
    expect(send).not.toHaveBeenCalled();
  });
});

describe('Los servicios avisan después de escribir', () => {
  const admin = { id: 1, rol: 'admin', nivel: 'plataforma' };

  it('producto: avisa a su sucursal al crear, editar y eliminar; no si la escritura falla', async () => {
    const avisos = { sucursal: vi.fn(), restaurante: vi.fn() };
    const fila = { id: 10, sucursal_id: 4, codigo: 'P1', nombre: 'Seco', precio: 3, estado: 'disponible' };
    const productos = {
      crear: vi.fn(async () => fila),
      buscar: vi.fn(async () => fila),
      buscarConCategoria: vi.fn(async () => fila),
      actualizar: vi.fn(async () => fila),
      eliminar: vi.fn(async () => {})
    };
    const categorias = { buscar: vi.fn(async () => ({ id: 2, sucursal_id: 4 })) };
    const sucursales = { buscar: vi.fn(async () => ({ id: 4 })) };
    const servicio = crearProductoService({ productos, categorias, sucursales, avisos });

    await servicio.crear(admin, { codigo: 'P1', nombre: 'Seco', precio: 3, categoria_id: 2, sucursal_id: 4 });
    await servicio.actualizar(10, admin, { precio: 4 });
    await servicio.eliminar(10, admin);
    expect(avisos.sucursal.mock.calls).toEqual([[4], [4], [4]]);

    productos.actualizar.mockRejectedValueOnce(new Error('BD caída'));
    await expect(servicio.actualizar(10, admin, { precio: 5 })).rejects.toThrow('BD caída');
    expect(avisos.sucursal).toHaveBeenCalledTimes(3);
  });

  it('pedido: avisa del stock devuelto solo después del commit', async () => {
    const eventos = [];
    const transacciones = {
      ejecutar: async (trabajo) => {
        const resultado = await trabajo('t');
        eventos.push('commit');
        return resultado;
      }
    };
    const servicio = crearPedidoService({
      pedidos: {
        bloquear: async () => ({ id: 8, estado: 'solicitado', sucursal_id: 4 }),
        detalles: async () => [],
        eliminar: async () => eventos.push('eliminar')
      },
      productos: {},
      pagos: { contarDelPedido: async () => 0 },
      personas: {},
      sucursales: {},
      afiliacion: {},
      transacciones,
      reloj: () => ({}),
      avisos: { sucursal: (id) => eventos.push(`aviso ${id}`), restaurante: () => {} }
    });

    await servicio.eliminar(8, admin);
    expect(eventos).toEqual(['eliminar', 'commit', 'aviso 4']);
  });

  it('pedido: si la transacción se deshace, no avisa', async () => {
    const avisos = { sucursal: vi.fn(), restaurante: vi.fn() };
    const servicio = crearPedidoService({
      pedidos: { bloquear: async () => ({ id: 8, estado: 'entregado', sucursal_id: 4 }) },
      productos: {},
      pagos: {},
      personas: {},
      sucursales: {},
      afiliacion: {},
      transacciones: { ejecutar: (trabajo) => trabajo('t') },
      reloj: () => ({}),
      avisos
    });

    await expect(servicio.eliminar(8, admin)).rejects.toThrow();
    expect(avisos.sucursal).not.toHaveBeenCalled();
  });
});
