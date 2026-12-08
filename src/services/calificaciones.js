/** Promedio de estrellas con 1 decimal, o null si no hay calificaciones. */
export const promedioDe = (suma, total) => (total > 0 ? Math.round((suma / total) * 10) / 10 : null);
