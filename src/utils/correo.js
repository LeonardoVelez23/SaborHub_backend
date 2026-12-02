/**
 * Correo para los registros (logs): deja la primera letra y el dominio,
 * p. ej. `ana.perez@gmail.com` → `a***@gmail.com`. Así el log sirve para
 * saber a qué tipo de cuenta se envió sin guardar el dato personal completo.
 */
export const ocultarCorreo = (correo) => {
  const texto = String(correo ?? '');
  const arroba = texto.lastIndexOf('@');
  if (arroba < 1) return '***';
  return `${texto[0]}***${texto.slice(arroba)}`;
};
