/**
 * Caché HTTP de la API (sin caché en memoria del servidor).
 *
 * - `sinAlmacenar` (por defecto en todo /api/v1): `Cache-Control: no-store`.
 *   Datos personales o de gestión: ni el teléfono ni un proxy los guardan.
 * - `revalidar` (GET públicos del catálogo y textos legales):
 *   `Cache-Control: no-cache`. El cliente puede guardar la respuesta, pero
 *   la revalida siempre con `If-None-Match`; si no cambió, Express responde
 *   304 sin cuerpo gracias al ETag que calcula sobre el JSON (`app.set('etag')`).
 */

export const sinAlmacenar = (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

export const revalidar = (req, res, next) => {
  res.set('Cache-Control', 'no-cache');
  next();
};
