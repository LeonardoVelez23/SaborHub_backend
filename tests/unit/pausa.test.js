import { describe, expect, it } from 'vitest';
import {
  estadoDePausa,
  mensajeDePausa,
  motivoDe,
  pausaBloqueaPedido,
  pausaDe,
  pausaVigente
} from '../../src/services/pausa.js';
import { ahoraLocal } from '../../src/utils/reloj.js';

const ahora = new Date('2026-12-09T17:00:00Z');
const en = (min) => new Date(ahora.getTime() + min * 60_000);

describe('pausaDe', () => {
  it('acepta 10, 20, 30 y 60 minutos y calcula el fin', () => {
    for (const minutos of [10, 20, 30, 60]) {
      expect(pausaDe({ minutos }, ahora).pausada_hasta).toEqual(en(minutos));
    }
  });

  it('rechaza otros minutos o ausentes', () => {
    for (const minutos of [5, 15, 90, '10', undefined, 0, -10]) {
      expect(() => pausaDe({ minutos }, ahora), String(minutos)).toThrow('minutos debe ser');
    }
  });

  it('minutos null reanuda y borra el motivo', () => {
    expect(pausaDe({ minutos: null, motivo: 'x' }, ahora)).toEqual({ pausada_hasta: null, motivo_pausa: null });
  });
});

describe('motivoDe', () => {
  it('recorta, deja el texto sin escapar y vacío es null', () => {
    expect(motivoDe('  Se acabó el gas & <b>leña</b> ')).toBe('Se acabó el gas & <b>leña</b>');
    expect(motivoDe('   ')).toBeNull();
    expect(motivoDe(undefined)).toBeNull();
  });

  it('admite 80 caracteres y rechaza 81 o un no-texto', () => {
    expect(motivoDe('a'.repeat(80))).toHaveLength(80);
    expect(() => motivoDe('a'.repeat(81))).toThrow('80');
    expect(() => motivoDe(5)).toThrow('texto');
  });
});

describe('vigencia', () => {
  it('vigente solo si el fin es futuro', () => {
    expect(pausaVigente(en(5), ahora)).toEqual(en(5));
    expect(pausaVigente(en(-1), ahora)).toBeNull();
    expect(pausaVigente(ahora, ahora)).toBeNull();
    expect(pausaVigente(null, ahora)).toBeNull();
  });

  it('una pausa vencida se publica como null, también el motivo', () => {
    expect(estadoDePausa({ pausada_hasta: en(-1), motivo_pausa: 'x' }, ahora)).toEqual({
      pausada_hasta: null,
      motivo_pausa: null
    });
    expect(estadoDePausa({ pausada_hasta: en(10), motivo_pausa: 'x' }, ahora)).toEqual({
      pausada_hasta: en(10).toISOString(),
      motivo_pausa: 'x'
    });
  });
});

describe('pausaBloqueaPedido', () => {
  it('bloquea con pausa vigente y sin hora de retiro', () => {
    expect(pausaBloqueaPedido(en(10), ahora)).toBe(true);
    expect(pausaBloqueaPedido(en(10), ahora, en(5))).toBe(true);
  });

  it('acepta un programado posterior al fin de la pausa', () => {
    expect(pausaBloqueaPedido(en(10), ahora, en(30))).toBe(false);
  });

  it('no bloquea sin pausa o vencida', () => {
    expect(pausaBloqueaPedido(null, ahora)).toBe(false);
    expect(pausaBloqueaPedido(en(-5), ahora)).toBe(false);
  });
});

describe('mensajeDePausa', () => {
  it('usa la hora de Ecuador', () => {
    // 17:30 UTC = 12:30 en America/Guayaquil
    expect(mensajeDePausa('Centro', new Date('2026-12-09T17:30:00Z'), (f) => ahoraLocal(f))).toBe(
      'Centro no recibe pedidos hasta las 12:30'
    );
  });
});
