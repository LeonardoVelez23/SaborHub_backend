import { Op, QueryTypes, literal } from 'sequelize';
import { filtroSucursal, porId } from './alcance.js';

const ATRIBUTOS_CLIENTE = [
  'id',
  'nombres',
  'apellidos',
  'identificacion',
  'correo_electronico',
  'telefono',
  'es_consumidor_final'
];
const ATRIBUTOS_EMPLEADO = ['id', 'nombres', 'apellidos', 'cargo'];
const ATRIBUTOS_PRODUCTO = ['id', 'codigo', 'nombre', 'precio', 'imagen_codigo', 'imagen_url'];
const ATRIBUTOS_PAGO = ['id', 'fecha', 'valor', 'metodo_pago', 'numero_referencia', 'estado'];

/** Filtro por fecha del pedido: {desde?, hasta?} en AAAA-MM-DD. */
const filtroFechas = ({ desde, hasta } = {}) => {
  if (desde && hasta) return { fecha: { [Op.between]: [desde, hasta] } };
  if (desde) return { fecha: { [Op.gte]: desde } };
  if (hasta) return { fecha: { [Op.lte]: hasta } };
  return {};
};

/** Pedidos del rango de fechas dentro del alcance (estadísticas). */
const filtroPeriodo = ({ alcance, ...rango }) => ({ ...filtroFechas(rango), ...filtroSucursal(alcance) });

/**
 * Acceso a Pedidos y DetallePedidos. Único lugar que conoce sus consultas:
 * aquí irá el filtro por restaurante y sucursal (DERCAS 12).
 */
export const crearPedidoRepository = (m) => {
  /** Nombre de la sucursal y de su restaurante (Mis pedidos, Mis pagos). */
  const sucursalConRestaurante = () => ({
    model: m.Sucursal,
    as: 'sucursal',
    attributes: ['id', 'nombre', 'envio_minutos_extra'],
    include: { model: m.Restaurante, as: 'restaurante', attributes: ['id', 'nombre'] }
  });

  const includeCompleto = ({ conCategoria = false } = {}) => [
    { model: m.Cliente, as: 'cliente', attributes: ATRIBUTOS_CLIENTE },
    { model: m.Mesa, as: 'mesa', attributes: ['id', 'nombre'] },
    { model: m.Empleado, as: 'empleadoResponsable', attributes: ATRIBUTOS_EMPLEADO },
    { model: m.Empleado, as: 'empleadoPreparacion', attributes: ATRIBUTOS_EMPLEADO },
    { model: m.Empleado, as: 'repartidor', attributes: ATRIBUTOS_EMPLEADO },
    {
      model: m.DetallePedido,
      as: 'detalles',
      include: {
        model: m.Producto,
        as: 'producto',
        attributes: ATRIBUTOS_PRODUCTO,
        ...(conCategoria && {
          include: { model: m.Categoria, as: 'categoria', attributes: ['id', 'nombre'] }
        })
      }
    }
  ];

  const includeEntrega = () => [
    { model: m.Cliente, as: 'cliente', attributes: ['id', 'nombres', 'apellidos', 'telefono'] },
    { model: m.Empleado, as: 'repartidor', attributes: ATRIBUTOS_EMPLEADO },
    { model: m.Pago, as: 'pago', attributes: ATRIBUTOS_PAGO },
    {
      model: m.DetallePedido,
      as: 'detalles',
      include: { model: m.Producto, as: 'producto', attributes: ATRIBUTOS_PRODUCTO }
    }
  ];

  const contarPor = (columna, where) =>
    m.Pedido.findAll({
      attributes: [columna, [m.sequelize.fn('COUNT', m.sequelize.col('id')), 'count']],
      where,
      group: [columna]
    });

  return {
    /**
     * Con cliente, empleados y detalles. Cliente: del más reciente al más
     * antiguo. Personal (`cola`): por hora de retiro o, sin ella, de creación,
     * del más próximo al más lejano.
     */
    listar: ({ clienteId, alcance, cola = false }) =>
      m.Pedido.findAll({
        where: { ...(clienteId ? { cliente_id: clienteId } : {}), ...filtroSucursal(alcance) },
        include: includeCompleto(),
        order: cola
          ? [[literal('COALESCE("Pedido"."hora_retiro", "Pedido"."createdAt")'), 'ASC'], ['id', 'ASC']]
          : [['createdAt', 'DESC']]
      }),

    /**
     * Minutos entre creación y "listo" de los últimos 20 pedidos listos de
     * cada sucursal desde `desde` (una sola consulta).
     */
    minutosDePreparacion: (desde) =>
      m.sequelize.query(
        `SELECT sucursal_id, minutos FROM (
           SELECT sucursal_id,
                  EXTRACT(EPOCH FROM ("listo_en" - "createdAt")) / 60 AS minutos,
                  ROW_NUMBER() OVER (PARTITION BY sucursal_id ORDER BY "listo_en" DESC) AS posicion
             FROM "Pedidos"
            WHERE "listo_en" IS NOT NULL AND "listo_en" >= :desde AND estado <> 'cancelado'
         ) recientes
         WHERE posicion <= 20 AND minutos >= 0`,
        { replacements: { desde }, type: QueryTypes.SELECT }
      ),

    /** Pedidos en cola (antes de "listo") por sucursal. */
    contarActivosPorSucursal: () =>
      m.sequelize.query(
        `SELECT sucursal_id, COUNT(*) AS cantidad FROM "Pedidos"
          WHERE estado IN ('solicitado', 'confirmado', 'en preparación') GROUP BY sucursal_id`,
        { type: QueryTypes.SELECT }
      ),

    /**
     * Pedidos solicitados sin aviso de demora creados antes de `creadoAntes`
     * (condición necesaria: la referencia de un pedido programado es
     * posterior a su creación). La regla fina es `estaDemorado`.
     */
    candidatosADemora: (creadoAntes, retiroAntes = creadoAntes) =>
      m.Pedido.findAll({
        where: {
          estado: 'solicitado',
          aviso_demora_en: null,
          createdAt: { [Op.lte]: creadoAntes },
          // Un programado cuya referencia (hora_retiro − 30 min) aún no llega
          // no ocupa el límite de 500 ni llega a la regla.
          [Op.or]: [
            { hora_retiro: null },
            { hora_retiro: { [Op.lte]: retiroAntes } }
          ]
        },
        attributes: ['id', 'estado', 'aviso_demora_en', 'createdAt', 'hora_retiro', 'sucursal_id', 'cliente_id'],
        order: [['createdAt', 'ASC']],
        limit: 500
      }),

    /**
     * Marca de forma atómica los pedidos que aún no tenían aviso y siguen
     * solicitados; devuelve solo los que marcó esta llamada (dos ejecuciones
     * simultáneas no avisan dos veces).
     */
    marcarAvisoDemora: (ids, ahora) =>
      ids.length === 0
        ? []
        : m.sequelize.query(
            `UPDATE "Pedidos" SET aviso_demora_en = :ahora
              WHERE id IN (:ids) AND aviso_demora_en IS NULL AND estado = 'solicitado'
          RETURNING id, sucursal_id, cliente_id, "createdAt", hora_retiro`,
            { replacements: { ahora, ids }, type: QueryTypes.SELECT }
          ),

    /** Pedidos de un cliente con detalles y pago (GET /pedidos/mios). */
    listarDeCliente: (clienteId) =>
      m.Pedido.findAll({
        where: { cliente_id: clienteId },
        include: [
          {
            model: m.DetallePedido,
            as: 'detalles',
            include: { model: m.Producto, as: 'producto', attributes: ATRIBUTOS_PRODUCTO }
          },
          { model: m.Pago, as: 'pago', attributes: ATRIBUTOS_PAGO },
          { model: m.CalificacionPedido, as: 'calificacion', attributes: ['estrellas'], required: false },
          sucursalConRestaurante()
        ],
        order: [['id', 'DESC']]
      }),

    buscarCompleto: (id, alcance, { conCategoria = false } = {}) =>
      m.Pedido.findOne({ where: porId(id, filtroSucursal(alcance)), include: includeCompleto({ conCategoria }) }),

    /** Entregas a domicilio de la sucursal: disponibles (listos sin repartidor) y del repartidor (listo/en camino). */
    listarEntregas: async (alcance, repartidorId) => {
      const filtro = filtroSucursal(alcance);
      const orden = [['listo_en', 'ASC'], ['id', 'ASC']];
      const [disponibles, mias] = await Promise.all([
        m.Pedido.findAll({
          where: { ...filtro, modalidad: 'domicilio', estado: 'listo', repartidor_id: null },
          include: includeEntrega(),
          order: orden
        }),
        m.Pedido.findAll({
          where: {
            ...filtro,
            modalidad: 'domicilio',
            repartidor_id: repartidorId,
            estado: { [Op.in]: ['listo', 'en camino'] }
          },
          include: includeEntrega(),
          order: orden
        })
      ]);
      return { disponibles, mias };
    },

    buscarEntrega: (id, alcance) =>
      m.Pedido.findOne({ where: porId(id, filtroSucursal(alcance)), include: includeEntrega() }),

    buscar: (id, alcance, { atributos } = {}) =>
      m.Pedido.findOne({ where: porId(id, filtroSucursal(alcance)), ...(atributos && { attributes: atributos }) }),

    /** Pedido con su pago (o null) y su restaurante, sin bloquear. */
    buscarConPago: (id) =>
      m.Pedido.findByPk(id, { include: [{ model: m.Pago, as: 'pago' }, sucursalConRestaurante()] }),

    /** SELECT ... FOR UPDATE: nadie más lo cambia hasta terminar `t`. */
    bloquear: (id, t, alcance) =>
      m.Pedido.findOne({ where: porId(id, filtroSucursal(alcance)), lock: t.LOCK.UPDATE, transaction: t }),

    crear: (datos, t) => m.Pedido.create(datos, { transaction: t }),

    /** Códigos de retiro de los pedidos activos (ni entregados ni cancelados) de la sucursal. */
    codigosActivos: async (sucursalId, t) =>
      new Set(
        (
          await m.Pedido.findAll({
            where: { sucursal_id: sucursalId, codigo_retiro: { [Op.ne]: null }, estado: { [Op.notIn]: ['entregado', 'cancelado'] } },
            attributes: ['codigo_retiro'],
            raw: true,
            transaction: t
          })
        ).map((fila) => fila.codigo_retiro)
      ),

    actualizar: (pedido, datos, t) => pedido.update(datos, { transaction: t }),

    eliminar: async (pedido, t) => {
      await m.DetallePedido.destroy({ where: { pedido_id: pedido.id }, transaction: t });
      await pedido.destroy({ transaction: t });
    },

    crearDetalles: (pedidoId, lineas, t) =>
      m.DetallePedido.bulkCreate(
        lineas.map((linea) => ({ ...linea, pedido_id: pedidoId })),
        { transaction: t }
      ),

    detalles: (pedidoId, t) => m.DetallePedido.findAll({ where: { pedido_id: pedidoId }, transaction: t }),

    // ------------------------------------------------ Estadísticas (RF-29+)

    contar: (periodo) => m.Pedido.count({ where: filtroPeriodo(periodo) }),

    /** Clientes distintos con pedidos en el alcance (sin fechas ni el consumidor final). */
    contarClientes: (alcance) =>
      m.Pedido.count({
        distinct: true,
        col: 'cliente_id',
        where: {
          [Op.and]: [
            filtroSucursal(alcance),
            { cliente_id: { [Op.notIn]: literal('(SELECT id FROM "Clientes" WHERE es_consumidor_final)') } }
          ]
        }
      }),

    /** Suma de pagos aprobados de los pedidos del rango (RN-13). */
    ingresos: async (periodo) => {
      const where = filtroPeriodo(periodo);
      if (Reflect.ownKeys(where).length === 0) {
        return Number((await m.Pago.sum('valor', { where: { estado: 'aprobado' } })) || 0);
      }
      const ids = (await m.Pedido.findAll({ where, attributes: ['id'] })).map((p) => p.id);
      if (ids.length === 0) return 0;
      const suma = await m.Pago.sum('valor', { where: { estado: 'aprobado', pedido_id: { [Op.in]: ids } } });
      return Number(suma || 0);
    },

    /** [{valor, cantidad}] por estado o por modalidad. */
    contarPorColumna: async (columna, periodo) =>
      (await contarPor(columna, filtroPeriodo(periodo))).map((fila) => ({
        valor: fila[columna],
        cantidad: Number(fila.getDataValue('count'))
      })),

    /** Los más vendidos por unidades, sin pedidos cancelados. */
    masVendidos: async (periodo, limite) => {
      const filas = await m.DetallePedido.findAll({
        attributes: ['producto_id', [m.sequelize.fn('SUM', m.sequelize.col('cantidad')), 'total_vendido']],
        include: [
          { model: m.Producto, as: 'producto', attributes: ['nombre', 'precio'] },
          {
            model: m.Pedido,
            as: 'pedido',
            attributes: [],
            where: { ...filtroPeriodo(periodo), estado: { [Op.ne]: 'cancelado' } }
          }
        ],
        group: ['producto_id', 'producto.id'],
        order: [[m.sequelize.fn('SUM', m.sequelize.col('cantidad')), 'DESC']],
        limit: limite
      });
      return filas.map((fila) => ({
        id: fila.producto_id,
        nombre: fila.producto?.nombre || 'Producto Desconocido',
        precio: Number(fila.producto?.precio || 0),
        totalVendido: Number(fila.getDataValue('total_vendido'))
      }));
    }
  };
};
