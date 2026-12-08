import { ErrorNegocio } from '../errors/ErrorNegocio.js';
import { normalizar } from '../utils/cocinas.js';
import { recomendar } from './recomendador.js';

const numero = (valor, campo, limite) => {
  const n = typeof valor === 'string' && valor.trim() !== '' ? Number(valor) : NaN;
  if (!Number.isFinite(n) || Math.abs(n) > limite) {
    throw new ErrorNegocio(`${campo} debe ser un número entre -${limite} y ${limite}`);
  }
  return n;
};

/** Valida la consulta: q de 2 a 60 caracteres; lat y lng van juntas (opcionales). */
export const consultaDe = ({ q, lat, lng } = {}) => {
  const texto = typeof q === 'string' ? q.trim() : '';
  if (texto.length < 2 || texto.length > 60) throw new ErrorNegocio('q es obligatorio: de 2 a 60 caracteres');
  const sinLat = lat === undefined || lat === '';
  const sinLng = lng === undefined || lng === '';
  if (sinLat !== sinLng) throw new ErrorNegocio('lat y lng se envían juntas');
  return {
    q: normalizar(texto),
    ubicacion: sinLat ? null : { lat: numero(lat, 'lat', 90), lng: numero(lng, 'lng', 180) }
  };
};

/**
 * GET /sucursales/recomendadas: busca entre las sucursales públicas
 * (`catalogo.listarPublicas`, ya con abierta, etiquetas y calificación) las
 * que coinciden con el texto y las ordena (ver recomendador.js). Nunca
 * entrega datos de clientes: solo agregados.
 */
export const crearRecomendadorService = ({ catalogo, productos, calificaciones }) => ({
  recomendadas: async (consulta) => {
    const { q, ubicacion } = consultaDe(consulta);
    const sucursales = await catalogo.listarPublicas();
    if (!sucursales.length) return [];
    const textos = await productos.textosDeSucursales(sucursales.map((s) => s.id));
    const productosPorSucursal = new Map();
    for (const { sucursal_id, nombre, descripcion } of textos) {
      productosPorSucursal.set(sucursal_id, [...(productosPorSucursal.get(sucursal_id) ?? []), { nombre, descripcion }]);
    }
    const resumenes = await calificaciones.resumenPorSucursal();
    return recomendar({ q, sucursales, productosPorSucursal, resumenes, ubicacion });
  }
});
