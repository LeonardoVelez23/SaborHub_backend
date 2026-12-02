import { describe, expect, it, vi } from 'vitest';
import { crearEstadisticasService } from '../../src/services/estadisticasService.js';

/** Dashboard (RF-29 a RF-33) con repositorios en memoria. */
const armar = () => {
  const pedidos = {
    contar: vi.fn(async () => 7),
    ingresos: vi.fn(async () => 120.5),
    contarClientes: vi.fn(async () => 3),
    contarPorColumna: vi.fn(async (columna) =>
      columna === 'estado'
        ? [{ valor: 'entregado', cantidad: 5 }, { valor: 'cancelado', cantidad: 2 }]
        : [{ valor: 'presencial', cantidad: 4 }, { valor: 'en línea', cantidad: 2 }, { valor: null, cantidad: 1 }]
    ),
    masVendidos: vi.fn(async () => [{ nombre: 'Seco de pollo', cantidad: 9 }])
  };
  const clientes = { contarRegistrados: vi.fn(async () => 40) };
  return { servicio: crearEstadisticasService({ pedidos, clientes }), pedidos, clientes };
};

const superadmin = { id: 1, rol: 'admin', nivel: 'plataforma', restaurante_id: null, sucursal_id: null };
const deSucursal = { id: 2, rol: 'admin', nivel: 'sucursal', restaurante_id: 1, sucursal_id: 4 };

describe('estadisticasService', () => {
  it('arma el resumen con totales, distribuciones y más vendidos', async () => {
    const { servicio } = armar();
    const resumen = await servicio.resumen(deSucursal, { desde: '2026-12-01', hasta: '2026-12-02' });
    expect(resumen).toMatchObject({
      totalOrders: 7,
      totalRevenue: 120.5,
      totalClients: 3,
      modalityDistribution: { presencial: 4, 'en línea': 2, desconocida: 1 },
      popularProducts: [{ nombre: 'Seco de pollo', cantidad: 9 }]
    });
    expect(resumen.orderStatusDistribution).toMatchObject({ entregado: 5, cancelado: 2, solicitado: 0 });
  });

  it('el superadmin cuenta los clientes de la plataforma; el resto, los de su alcance', async () => {
    const plataforma = armar();
    expect((await plataforma.servicio.resumen(superadmin)).totalClients).toBe(40);
    expect(plataforma.pedidos.contarClientes).not.toHaveBeenCalled();

    const sucursal = armar();
    await sucursal.servicio.resumen(deSucursal);
    expect(sucursal.clientes.contarRegistrados).not.toHaveBeenCalled();
  });

  it('rechaza fechas con formato inválido', async () => {
    const { servicio } = armar();
    await expect(servicio.resumen(deSucursal, { desde: '01/12/2026' })).rejects.toThrow('Parámetros de fecha inválidos');
  });
});
