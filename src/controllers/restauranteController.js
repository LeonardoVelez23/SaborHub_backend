import { restauranteService, sucursalService, recomendadorService } from '../dependencias.js';

/** Restaurantes y sucursales: solo HTTP (reglas en services/restauranteService.js). */

const manejar = (accion, { status = 200, message } = {}) => async (req, res, next) => {
  try {
    const data = await accion(req);
    res.status(status).json({ success: true, ...(message && { message }), data });
  } catch (error) {
    next(error);
  }
};

export const getRestaurantes = manejar((req) => restauranteService.listar(req.user, req.query.membresia));
export const getRestaurante = manejar((req) => restauranteService.obtener(req.params.id, req.user));
export const getEstadoPropio = manejar((req) => restauranteService.estadoPropio(req.user));
export const createRestaurante = manejar((req) => restauranteService.crear(req.user, req.body ?? {}), {
  status: 201,
  message: 'Restaurante creado correctamente'
});
export const updateRestaurante = manejar(
  (req) => restauranteService.actualizar(req.params.id, req.user, req.body ?? {}),
  { message: 'Restaurante actualizado correctamente' }
);

export const renovarMembresia = manejar(
  (req) => restauranteService.renovarMembresia(req.params.id, req.user, req.body ?? {}),
  { message: 'Membresía renovada correctamente' }
);

export const getSucursalesPublicas = manejar(() => sucursalService.listarPublicas());
export const getSucursalesRecomendadas = manejar((req) => recomendadorService.recomendadas(req.query));
export const getSucursalPublica = manejar((req) => sucursalService.obtenerPublica(req.params.id));
export const getSucursalesGestion = manejar((req) => sucursalService.listar(req.user));
export const createSucursal = manejar((req) => sucursalService.crear(req.user, req.body ?? {}), {
  status: 201,
  message: 'Sucursal creada correctamente'
});
export const pausarSucursal = manejar((req) => sucursalService.pausar(req.params.id, req.user, req.body ?? {}), {
  message: 'Pausa de pedidos actualizada correctamente'
});
export const reanudarSucursal = manejar((req) => sucursalService.reanudar(req.params.id, req.user), {
  message: 'Pedidos reanudados correctamente'
});
export const updateSucursal = manejar((req) => sucursalService.actualizar(req.params.id, req.user, req.body ?? {}), {
  message: 'Sucursal actualizada correctamente'
});
