import { ErrorNegocio } from '../errors/ErrorNegocio.js';

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** MIME soportados y su extensión de archivo. */
export const EXTENSION_POR_TIPO = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
});

/** Tipo de imagen según sus primeros bytes (no se confía en lo que diga el cliente). */
export const tipoDeImagen = (bytes) => {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(FIRMA_PNG)) return 'image/png';
  if (
    bytes.length > 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
};

/** Extensión (sin punto) para un tipo MIME de imagen soportado. */
export const extensionDeTipo = (tipo) => EXTENSION_POR_TIPO[tipo] ?? null;

/**
 * Decodifica una imagen en base64 y valida su tamaño y tipo por firma de bytes.
 * Si se envía `tipoDeclarado`, también comprueba que sea soportado y coincida
 * con el tipo real de los bytes.
 */
export const decodificarImagenBase64 = ({
  imagen,
  tipoDeclarado,
  maxBytes,
  statusTamano = 400,
  mensajeTamano
}) => {
  if (typeof imagen !== 'string' || imagen.length === 0 || !BASE64.test(imagen)) {
    throw new ErrorNegocio('Envía la imagen en base64');
  }
  const contenido = Buffer.from(imagen, 'base64');
  if (contenido.length === 0) {
    throw new ErrorNegocio('Envía la imagen en base64');
  }
  if (contenido.length > maxBytes) {
    throw new ErrorNegocio(mensajeTamano, statusTamano);
  }
  const tipo = tipoDeImagen(contenido);
  if (!tipo) {
    throw new ErrorNegocio('La imagen debe ser JPEG, PNG o WebP');
  }
  if (tipoDeclarado !== undefined && tipoDeclarado !== null && String(tipoDeclarado).trim() !== '') {
    const declarado = String(tipoDeclarado).trim().toLowerCase();
    if (!EXTENSION_POR_TIPO[declarado]) {
      throw new ErrorNegocio('La imagen debe ser JPEG, PNG o WebP');
    }
    if (declarado !== tipo) {
      throw new ErrorNegocio('El tipo indicado no coincide con el contenido de la imagen');
    }
  }
  return { contenido, tipo, extension: EXTENSION_POR_TIPO[tipo] };
};
