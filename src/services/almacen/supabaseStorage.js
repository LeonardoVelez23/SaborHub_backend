/**
 * Almacén de imágenes sobre Supabase Storage vía API REST (fetch, sin SDK).
 *
 * Implementa el contrato de ./almacenImagenes.js. `ajustes` es
 * `config.supabaseStorage` ({ url, serviceRoleKey, bucketProductos }); se lee
 * en cada llamada para permitir cambios en pruebas sin reiniciar el módulo.
 */

export class ErrorAlmacen extends Error {
  constructor(message, { status } = {}) {
    super(message);
    this.name = 'ErrorAlmacen';
    this.status = status;
  }
}

const limpiarRuta = (ruta) => String(ruta || '').replace(/^\/+/, '');

const codificarRuta = (ruta) =>
  limpiarRuta(ruta)
    .split('/')
    .map((segmento) => encodeURIComponent(segmento))
    .join('/');

export const crearAlmacenSupabase = (
  ajustes,
  { fetch: llamarHttp = (...a) => globalThis.fetch(...a) } = {}
) => {
  const baseUrl = () => String(ajustes?.url || '').trim().replace(/\/+$/, '');
  const clave = () => String(ajustes?.serviceRoleKey || '').trim();
  const bucket = () => String(ajustes?.bucketProductos || 'productos').trim();

  // Claves antiguas (`service_role`, un JWT): van en `apikey` y como Bearer.
  // Claves nuevas (`sb_secret_…`, no son JWT): solo en `apikey`; el gateway
  // de Supabase emite el JWT y rechaza un Bearer que no lo sea.
  const esJwt = (valor) => valor.split('.').length === 3;
  const cabecerasAuth = () => (esJwt(clave())
    ? { Authorization: `Bearer ${clave()}`, apikey: clave() }
    : { apikey: clave() });

  const prefijoPublico = () => `${baseUrl()}/storage/v1/object/public/${encodeURIComponent(bucket())}/`;

  return {
    configurado: () => Boolean(baseUrl() && clave() && bucket()),

    subir: async ({ ruta, contenido, tipo }) => {
      const rutaLimpia = limpiarRuta(ruta);
      const endpoint = `${baseUrl()}/storage/v1/object/${encodeURIComponent(bucket())}/${codificarRuta(rutaLimpia)}`;
      let res;
      try {
        res = await llamarHttp(endpoint, {
          method: 'POST',
          headers: {
            ...cabecerasAuth(),
            'Content-Type': tipo,
            'x-upsert': 'true'
          },
          body: contenido,
          signal: AbortSignal.timeout(15000)
        });
      } catch (error) {
        throw new ErrorAlmacen(`Sin conexión con Supabase Storage: ${error.message}`);
      }
      if (!res.ok) {
        const detalle = await res.text().catch(() => '');
        throw new ErrorAlmacen(detalle || `Supabase Storage respondió ${res.status}`, { status: res.status });
      }
      return `${prefijoPublico()}${codificarRuta(rutaLimpia)}`;
    },

    borrar: async (ruta) => {
      const rutaLimpia = limpiarRuta(ruta);
      if (!rutaLimpia) return;
      const endpoint = `${baseUrl()}/storage/v1/object/${encodeURIComponent(bucket())}/${codificarRuta(rutaLimpia)}`;
      let res;
      try {
        res = await llamarHttp(endpoint, {
          method: 'DELETE',
          headers: cabecerasAuth(),
          signal: AbortSignal.timeout(15000)
        });
      } catch (error) {
        throw new ErrorAlmacen(`Sin conexión con Supabase Storage: ${error.message}`);
      }
      // Si el objeto ya no existe en el bucket, el borrado es idempotente.
      if (res.status === 404) return;
      if (!res.ok) {
        const detalle = await res.text().catch(() => '');
        throw new ErrorAlmacen(detalle || `Supabase Storage respondió ${res.status}`, { status: res.status });
      }
    },

    rutaDeUrl: (url) => {
      const prefijo = prefijoPublico();
      if (!baseUrl() || typeof url !== 'string' || !url.startsWith(prefijo)) return null;
      const resto = url.slice(prefijo.length).split('?')[0];
      return resto ? decodeURIComponent(resto) : null;
    }
  };
};
