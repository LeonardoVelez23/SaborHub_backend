/**
 * Contrato de almacenamiento de imágenes (principio abierto/cerrado:
 * otro proveedor —S3, Cloudflare R2, local— se agrega implementándolo,
 * sin tocar productoImagenService).
 *
 * Un almacén es un objeto con:
 *
 * - `configurado()`: boolean. Si es false, la subida no está disponible
 *   y el endpoint responde 503.
 * - `subir({ ruta, contenido, tipo })` → Promise<string>: sube `contenido`
 *   (Buffer) con Content-Type `tipo` en `ruta` y devuelve su URL pública.
 * - `borrar(ruta)` → Promise<void>: elimina el objeto en `ruta`.
 *
 * Opcionalmente puede exponer `rutaDeUrl(url)` para extraer la ruta relativa
 * a partir de una URL generada por ese almacén; si no la define, se usa
 * `extraerRutaDeUrl(url)`.
 */
const METODOS = ['configurado', 'subir', 'borrar'];

const PATRON_OBJECT_PUBLICO = /\/storage\/v1\/object\/public\/[^/]+\/(.+)$/;
const PATRON_RUTA_PRODUCTO = /(restaurante_\d+\/sucursal_\d+\/producto_\d+-[A-Za-z0-9_-]+\.[a-z0-9]+)$/;

/** Falla al arrancar si `almacen` no cumple el contrato AlmacenImagenes. */
export const comprobarAlmacen = (almacen) => {
  const faltan = METODOS.filter((m) => typeof almacen?.[m] !== 'function');
  if (faltan.length) {
    throw new TypeError(`El almacén no cumple el contrato AlmacenImagenes (falta: ${faltan.join(', ')})`);
  }
  return almacen;
};

/**
 * Extrae la ruta del objeto a partir de su URL pública.
 * Si el almacén define `rutaDeUrl`, delega en él; si no, intenta reconocer
 * el formato de Supabase Storage público o el prefijo restaurante/sucursal/producto.
 */
export const extraerRutaDeUrl = (url, almacen = null) => {
  if (typeof url !== 'string' || !url.trim()) return null;
  if (typeof almacen?.rutaDeUrl === 'function') return almacen.rutaDeUrl(url);
  try {
    const pathname = decodeURIComponent(new URL(url).pathname);
    const publico = pathname.match(PATRON_OBJECT_PUBLICO);
    if (publico) return publico[1];
    const producto = pathname.match(PATRON_RUTA_PRODUCTO);
    if (producto) return producto[1];
    const limpia = pathname.replace(/^\/+/, '');
    return limpia || null;
  } catch {
    return null;
  }
};
