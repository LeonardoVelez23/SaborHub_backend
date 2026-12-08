import { describe, expect, it } from 'vitest';
import {
  coincideTexto,
  coincidenciasDe,
  distanciaKm,
  etiquetasDelTexto,
  notaBayesiana,
  promedioGlobal,
  puntaje,
  recomendar
} from '../../src/services/recomendador.js';
import { normalizar } from '../../src/utils/cocinas.js';

const sucursal = (id, extra = {}) => ({
  id,
  nombre: `Sucursal ${id}`,
  restaurante: { id, nombre: `Rest ${id}` },
  etiquetas_cocina: [],
  latitud: null,
  longitud: null,
  abierta: true,
  ...extra
});

describe('recomendador: texto', () => {
  it('normaliza sin tildes ni mayúsculas', () => {
    expect(normalizar('  Camarón   TÍPICA ')).toBe('camaron tipica');
  });

  it('una etiqueta se reconoce por clave, nombre legible o sinónimo', () => {
    expect(etiquetasDelTexto('mariscos')).toContain('mariscos');
    expect(etiquetasDelTexto(normalizar('comida típica'))).toContain('comida_tipica');
    expect(etiquetasDelTexto('comida tipica')).toContain('comida_tipica');
    expect(etiquetasDelTexto(normalizar('Camarón'))).toContain('mariscos');
    expect(etiquetasDelTexto('capuchino')).toContain('cafeteria');
    expect(etiquetasDelTexto('helado')).toContain('postres');
    expect(etiquetasDelTexto('zzzz')).toEqual([]);
  });

  it('dos letras solo coinciden si son iguales', () => {
    expect(coincideTexto('ce', 'ceviche')).toBe(false);
    expect(coincideTexto('cev', 'ceviche')).toBe(true);
  });
});

describe('recomendador: coincidencias', () => {
  it('etiqueta = 1, producto = 0.7, nombre = 0.5 (gana la mayor)', () => {
    const conEtiqueta = sucursal(1, { etiquetas_cocina: ['mariscos'] });
    expect(coincidenciasDe('mariscos', conEtiqueta)).toEqual({ fuerza: 1, motivos: ['Etiqueta: Mariscos'] });

    const prod = coincidenciasDe('ceviche', sucursal(2), [{ nombre: 'Ceviche de camarón', descripcion: null }]);
    expect(prod).toEqual({ fuerza: 0.7, motivos: ['Producto: Ceviche de camarón'] });

    const nombre = coincidenciasDe('pizzeria', sucursal(3, { restaurante: { id: 3, nombre: 'Pizzería Don Luis' } }));
    expect(nombre).toEqual({ fuerza: 0.5, motivos: ['Nombre: Pizzería Don Luis'] });
  });

  it('un sinónimo alcanza la etiqueta y amplía la búsqueda en productos', () => {
    const r = sucursal(1, { etiquetas_cocina: ['mariscos'] });
    expect(coincidenciasDe('ceviche', r).fuerza).toBe(1);
    // "mariscos" encuentra un producto que solo usa un sinónimo.
    const solo = coincidenciasDe('mariscos', sucursal(2), [{ nombre: 'Encebollado', descripcion: '' }]);
    expect(solo.fuerza).toBe(0.7);
  });

  it('también busca en la descripción, sin tildes', () => {
    const r = coincidenciasDe('camaron', sucursal(1), [{ nombre: 'Arroz', descripcion: 'Con CAMARÓN fresco' }]);
    expect(r.fuerza).toBe(0.7);
  });

  it('sin coincidencia, fuerza 0; máximo 3 motivos', () => {
    expect(coincidenciasDe('sushi', sucursal(1)).fuerza).toBe(0);
    const muchos = Array.from({ length: 6 }, (_, i) => ({ nombre: `Ceviche ${i}`, descripcion: null }));
    const r = coincidenciasDe('ceviche', sucursal(1, { etiquetas_cocina: ['mariscos'] }), muchos);
    expect(r.motivos).toHaveLength(3);
    expect(r.motivos[0]).toBe('Etiqueta: Mariscos');
  });
});

describe('recomendador: puntaje', () => {
  it('nota bayesiana: sin calificaciones, el promedio global; con muchas, el propio', () => {
    expect(notaBayesiana({}, 4)).toBe(4);
    expect(notaBayesiana({ total: 5, suma: 25 }, 4)).toBeCloseTo((5 * 5 + 5 * 4) / 10);
    expect(notaBayesiana({ total: 1000, suma: 5000 }, 3)).toBeCloseTo(4.99, 1);
  });

  it('promedio global: 4.0 sin calificaciones', () => {
    expect(promedioGlobal([])).toBe(4);
    expect(promedioGlobal([{ total: 2, suma: 6 }, { total: 2, suma: 10 }])).toBe(4);
    expect(promedioGlobal([{ total: 1, suma: 2 }])).toBe(2);
  });

  it('con ubicación suma los cuatro pesos', () => {
    // nota 5, coincidencia 1, a 0 km, abierta: 0.45 + 0.30 + 0.15 + 0.10
    expect(puntaje({ nota: 5, fuerza: 1, km: 0, abierta: true })).toBeCloseTo(1);
    expect(puntaje({ nota: 0, fuerza: 0, km: 3, abierta: false })).toBeCloseTo(0.075);
  });

  it('sin ubicación reparte el peso de la cercanía entre nota y coincidencia', () => {
    expect(puntaje({ nota: 5, fuerza: 1, km: null, abierta: true })).toBeCloseTo(1);
    expect(puntaje({ nota: 5, fuerza: 0, km: null, abierta: false })).toBeCloseTo(0.54);
    expect(puntaje({ nota: 0, fuerza: 1, km: null, abierta: false })).toBeCloseTo(0.36);
  });

  it('distancia haversine', () => {
    expect(distanciaKm({ lat: -0.18, lng: -78.47 }, { lat: -0.18, lng: -78.47 })).toBe(0);
    expect(distanciaKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111.19, 1);
  });
});

describe('recomendar', () => {
  const base = { productosPorSucursal: new Map(), resumenes: [], ubicacion: null };

  it('descarta sucursales sin coincidencia y nunca pasa de 10', () => {
    const sucursales = Array.from({ length: 12 }, (_, i) => sucursal(i + 1, { etiquetas_cocina: ['pizza'] }));
    sucursales.push(sucursal(99, { etiquetas_cocina: ['postres'] }));
    const r = recomendar({ ...base, q: 'pizza', sucursales });
    expect(r).toHaveLength(10);
    expect(r.find((s) => s.id === 99)).toBeUndefined();
  });

  it('ordena por puntaje: mejor nota primero, y abierta antes que cerrada', () => {
    const sucursales = [
      sucursal(1, { etiquetas_cocina: ['pizza'] }),
      sucursal(2, { etiquetas_cocina: ['pizza'] }),
      sucursal(3, { etiquetas_cocina: ['pizza'], abierta: false })
    ];
    const resumenes = [
      { sucursal_id: 1, total: 20, suma: 60 },
      { sucursal_id: 2, total: 20, suma: 95 },
      { sucursal_id: 3, total: 20, suma: 100 }
    ];
    const r = recomendar({ ...base, q: 'pizza', sucursales, resumenes });
    expect(r.map((s) => s.id)).toEqual([2, 3, 1]);
    expect(r[0]).toMatchObject({ distancia_km: null, coincidencias: ['Etiqueta: Pizza'] });
    expect(r[0].puntaje).toBeGreaterThan(r[1].puntaje);
    expect(Object.keys(r[0])).not.toContain('_orden');
  });

  it('con ubicación, la más cercana sube y se informa la distancia', () => {
    const sucursales = [
      sucursal(1, { etiquetas_cocina: ['pizza'], latitud: 0, longitud: 0.5 }),
      sucursal(2, { etiquetas_cocina: ['pizza'], latitud: 0, longitud: 0.01 }),
      sucursal(3, { etiquetas_cocina: ['pizza'] })
    ];
    const r = recomendar({ ...base, q: 'pizza', sucursales, ubicacion: { lat: 0, lng: 0 } });
    expect(r[0].id).toBe(2);
    expect(r[0].distancia_km).toBe(1.1);
    expect(r.find((s) => s.id === 3).distancia_km).toBeNull();
  });

  it('puntaje con 2 decimales', () => {
    const r = recomendar({ ...base, q: 'pizza', sucursales: [sucursal(1, { etiquetas_cocina: ['pizza'] })] });
    expect(r[0].puntaje).toBe(Math.round(r[0].puntaje * 100) / 100);
  });
});
