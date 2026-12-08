import { COCINAS, normalizar } from '../utils/cocinas.js';

/**
 * Recomendador de locales (fase 1): funciones puras, sin base de datos ni
 * reloj. El servicio (recomendadorService.js) les entrega los datos.
 *
 * PUNTAJE (0 a 1) = Σ peso × componente, con pesos:
 *   nota         0.45  nota bayesiana normalizada: ((v·R + m·C) / (v + m)) / 5
 *                      v = calificaciones de la sucursal, R = su promedio,
 *                      m = 5 (peso del promedio global), C = promedio de todas
 *                      las calificaciones (4.0 si no hay ninguna)
 *   coincidencia 0.30  etiqueta = 1, producto = 0.7, nombre = 0.5 (el mayor)
 *   cercania     0.15  1 / (1 + km / 3), solo con ubicación
 *   abierta      0.10  1 si atiende ahora, 0 si no
 * Sin ubicación, el peso de la cercanía se reparte entre nota y coincidencia
 * en proporción a sus pesos (nota 0.54, coincidencia 0.36).
 */
export const PESOS = Object.freeze({ nota: 0.45, coincidencia: 0.3, cercania: 0.15, abierta: 0.1 });
export const M_BAYES = 5;
export const PROMEDIO_POR_DEFECTO = 4.0;
export const FUERZA = Object.freeze({ etiqueta: 1, producto: 0.7, nombre: 0.5 });
export const MAX_RESULTADOS = 10;
export const MAX_COINCIDENCIAS = 3;
const KM_MEDIO = 3;

/** ¿El texto buscado `q` coincide con `termino`? (ambos ya normalizados) */
export const coincideTexto = (q, termino) => {
  if (!q || !termino) return false;
  if (q === termino) return true;
  if (q.length >= 3 && termino.includes(q)) return true;
  return termino.length >= 3 && q.includes(termino);
};

/** Términos de una etiqueta: clave, nombre legible y sinónimos, normalizados. */
export const terminosDeEtiqueta = (clave, catalogo = COCINAS) => {
  const e = catalogo[clave];
  if (!e) return [];
  return [...new Set([normalizar(clave.replace(/_/g, ' ')), normalizar(e.nombre), ...e.sinonimos.map(normalizar)])];
};

/** Etiquetas del catálogo a las que se refiere el texto buscado. */
export const etiquetasDelTexto = (q, catalogo = COCINAS) =>
  Object.keys(catalogo).filter((clave) => terminosDeEtiqueta(clave, catalogo).some((t) => coincideTexto(q, t)));

/** Términos con los que se busca en productos: el texto y los sinónimos de las etiquetas a las que alude. */
export const terminosDeBusqueda = (q, catalogo = COCINAS) => [
  ...new Set([q, ...etiquetasDelTexto(q, catalogo).flatMap((c) => terminosDeEtiqueta(c, catalogo))])
];

/**
 * Cómo coincide una sucursal con el texto: `fuerza` (0 si no coincide) y los
 * `motivos` legibles (máx. 3). `productos` son {nombre, descripcion}.
 */
export const coincidenciasDe = (q, sucursal, productos = [], catalogo = COCINAS) => {
  const motivos = [];
  const fuerzas = [];

  const etiquetas = (sucursal.etiquetas_cocina ?? []).filter(
    (clave) => catalogo[clave] && terminosDeEtiqueta(clave, catalogo).some((t) => coincideTexto(q, t))
  );
  for (const clave of etiquetas) {
    fuerzas.push(FUERZA.etiqueta);
    motivos.push(`Etiqueta: ${catalogo[clave].nombre}`);
  }

  const terminos = terminosDeBusqueda(q, catalogo);
  const dePlato = productos.filter((p) => {
    const texto = normalizar(`${p.nombre} ${p.descripcion ?? ''}`);
    return terminos.some((t) => t.length >= 3 && texto.includes(t));
  });
  for (const p of dePlato) {
    fuerzas.push(FUERZA.producto);
    motivos.push(`Producto: ${p.nombre}`);
  }

  const nombres = [sucursal.restaurante?.nombre, sucursal.nombre].filter(Boolean);
  const dePlace = nombres.filter((n) => coincideTexto(q, normalizar(n)));
  if (dePlace.length) {
    fuerzas.push(FUERZA.nombre);
    motivos.push(`Nombre: ${dePlace[0]}`);
  }

  return { fuerza: Math.max(0, ...fuerzas), motivos: motivos.slice(0, MAX_COINCIDENCIAS) };
};

/** Promedio de todas las calificaciones: Σ suma / Σ total, o 4.0 si no hay. */
export const promedioGlobal = (resumenes) => {
  const total = resumenes.reduce((a, r) => a + r.total, 0);
  return total > 0 ? resumenes.reduce((a, r) => a + r.suma, 0) / total : PROMEDIO_POR_DEFECTO;
};

/** Nota bayesiana (0 a 5): ((v·R + m·C) / (v + m)); sin calificaciones, C. */
export const notaBayesiana = ({ total = 0, suma = 0 }, global, m = M_BAYES) => {
  const promedio = total > 0 ? suma / total : 0;
  return (total * promedio + m * global) / (total + m);
};

/** Distancia en km entre dos puntos (haversine). */
export const distanciaKm = (a, b) => {
  const rad = (g) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
};

/**
 * Puntaje 0–1 (ver la fórmula arriba). `sinUbicacion`: la consulta no trae
 * lat/lng (se reparte el peso de la cercanía). Con ubicación pero `km` null
 * (sucursal sin coordenadas), la cercanía aporta 0 y los pesos no cambian.
 */
export const puntaje = ({ nota, fuerza, km = null, abierta, sinUbicacion = km === null }) => {
  const sinCercania = sinUbicacion;
  const resto = PESOS.nota + PESOS.coincidencia;
  const pesoNota = sinCercania ? PESOS.nota + (PESOS.cercania * PESOS.nota) / resto : PESOS.nota;
  const pesoCoincidencia = sinCercania
    ? PESOS.coincidencia + (PESOS.cercania * PESOS.coincidencia) / resto
    : PESOS.coincidencia;
  return (
    pesoNota * (nota / 5) +
    pesoCoincidencia * fuerza +
    (km === null ? 0 : PESOS.cercania * (1 / (1 + km / KM_MEDIO))) +
    PESOS.abierta * (abierta ? 1 : 0)
  );
};

const aDecimales = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * Sucursales (ya públicas: con `abierta`, `etiquetas_cocina`, restaurante)
 * que coinciden con `q`, ordenadas por puntaje, hasta 10.
 * - `q`: texto ya normalizado.
 * - `productosPorSucursal`: Map(sucursal_id → [{nombre, descripcion}]).
 * - `resumenes`: [{sucursal_id, total, suma}] de todas las sucursales.
 * - `ubicacion`: {lat, lng} o null.
 */
export const recomendar = ({ q, sucursales, productosPorSucursal, resumenes, ubicacion = null, catalogo = COCINAS }) => {
  const global = promedioGlobal(resumenes);
  const porSucursal = new Map(resumenes.map((r) => [r.sucursal_id, r]));

  return sucursales
    .map((sucursal) => {
      const { fuerza, motivos } = coincidenciasDe(q, sucursal, productosPorSucursal.get(sucursal.id) ?? [], catalogo);
      if (fuerza === 0) return null;
      const tieneCoordenadas = ubicacion && sucursal.latitud != null && sucursal.longitud != null;
      const km = tieneCoordenadas ? distanciaKm(ubicacion, { lat: sucursal.latitud, lng: sucursal.longitud }) : null;
      const nota = notaBayesiana(porSucursal.get(sucursal.id) ?? {}, global);
      const exacto = puntaje({ nota, fuerza, km, abierta: sucursal.abierta, sinUbicacion: !ubicacion });
      return {
        ...sucursal,
        puntaje: aDecimales(exacto, 2),
        distancia_km: km === null ? null : aDecimales(km, 1),
        coincidencias: motivos,
        _orden: exacto
      };
    })
    .filter(Boolean)
    .sort((a, b) => b._orden - a._orden || a.id - b.id)
    .slice(0, MAX_RESULTADOS)
    .map(({ _orden, ...resto }) => resto);
};
