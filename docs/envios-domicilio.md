# Envíos a domicilio (M14, fase 1): especificación del backend

Fuente: DERCAS 14.9 (RF-103 a RF-108, RN-89 a RN-93, CA-120 a CA-124). El seguimiento en vivo (RF-109, RN-94) queda fuera. Cada restaurante entrega con sus propios repartidores.

## 1. Valores nuevos

- `Pedidos.modalidad`: se agrega `domicilio` (siguen `presencial` y `en línea`).
- `Pedidos.estado`: se agrega `en camino` (con espacio, como `en preparación`).
- Cargo y rol `repartidor`, con nivel `sucursal`.

## 2. Datos (una migración, `20261229000001-envios-domicilio.cjs`)

- `Sucursales`: `envio_activo` boolean! default false; `envio_radio_km` numeric(5,2); `envio_costo` numeric(10,2)! default 0; `envio_minimo` numeric(10,2)! default 0; `envio_minutos_extra` smallint! default 0.
- `DireccionesCliente`: `id`, `cliente_id`! → Clientes (índice), `alias` varchar(40)!, `calle` varchar(200)!, `referencia` varchar(200), `latitud` numeric(9,6)!, `longitud` numeric(9,6)!, timestamps. Con RLS habilitado, como las demás tablas.
- `Pedidos`: `direccion_id` (→ DireccionesCliente, ON DELETE SET NULL), `direccion_entrega` jsonb (copia: alias, calle, referencia, latitud, longitud), `distancia_km` numeric(5,2), `costo_envio` numeric(10,2)! default 0, `repartidor_id` (→ Empleados, con índice), `en_camino_en` timestamptz.
- El `down` debe funcionar: los tests ejecutan `db:migrate:undo:all`. PostgreSQL no quita valores de un ENUM: hay que recrear el tipo. `ALTER TYPE ... ADD VALUE` no se puede usar dentro de la misma transacción que usa el valor nuevo.

## 3. Reglas

1. **Transiciones según la modalidad.** `domicilio`: `listo → en camino → entregado`; no se permite `listo → entregado`. Las demás modalidades no cambian y nunca pasan por `en camino`. Un pedido `en camino` solo lo cancela un admin.
2. **`en camino` y `entregado` de un pedido a domicilio solo se cambian por `/entregas`.** `PUT /pedidos/:id` los rechaza con 409, salvo la entrega sin código del admin (`entrega_sin_codigo`), con las condiciones actuales y solo desde `en camino`. Esa entrega también exige que el pedido esté pagado.
3. **`PUT /pedidos/:id` no cambia la modalidad** desde ni hacia `domicilio` (400).
4. **Crear (RN-89).** Solo el cliente crea pedidos a domicilio (el personal: 400). Exige `direccion_id` propia, envío activo, sucursal abierta y sin pausa, distancia haversine ≤ `envio_radio_km` y subtotal de productos ≥ `envio_minimo`. Los rechazos llevan `codigo`: `envio_no_disponible`, `fuera_de_cobertura`, `minimo_no_alcanzado`. Una dirección ajena o inexistente se responde 404. `hora_retiro` con `domicilio` se rechaza (400) en esta fase. `direccion_id` con otra modalidad: 400.
5. **Total (RN-90).** `valor_total` = subtotal + `costo_envio`, redondeado a centavos. El costo se congela en el pedido.
6. **Código.** Los pedidos a domicilio llevan `codigo_retiro`, con las reglas de RF-98. Los pedidos `en camino` cuentan como activos al generar códigos.
7. **Tomar (RN-91).** Solo un repartidor de la misma sucursal, pedido `domicilio` y `listo`. Bloqueo de fila: si ya lo tomó otro, 409. Fuera del alcance: 404. Tomarlo de nuevo el mismo repartidor es idempotente. Al tomarlo se fijan `repartidor_id` y, si falta, `empleado_id` (RN-02).
8. **Cobro (RF-108).** Entregar un pedido sin pago aprobado exige `cobro_efectivo: true`; en la **misma transacción** se guarda el pago `efectivo` aprobado por `valor_total` (o se aprueba el pendiente). Sin eso: 409 `codigo: cobro_requerido`. Con pago ya aprobado, `cobro_efectivo: true` responde 409 `codigo: ya_pagado`. Si el código de retiro es incorrecto, no se cobra nada y el intento queda guardado.
9. **Tarjeta.** `POST /pagos/payphone/preparar` responde 409 si el pedido a domicilio ya está `en camino` o `entregado`.
10. **Privacidad (RN-93).** `direccion_entrega`, `direccion_id` y el teléfono del cliente solo los ven el propio cliente y el repartidor asignado, y el repartidor solo mientras el pedido esté `listo` o `en camino`. El resto del personal, los admin y los repartidores no asignados ven `distancia_km` y `costo_envio`, nunca la dirección. Esto vale en **todas** las respuestas que incluyen un pedido (`/pedidos`, `/pagos`, `/entregas`, estadísticas).
11. **Cuenta.** `GET /privacidad/mis-datos` incluye las direcciones. Eliminar la cuenta borra las direcciones y pone en null `direccion_entrega` de sus pedidos. Un pedido `en camino` cuenta como pedido en curso.
12. **Avisos.** `en camino` envía push al cliente («Tu pedido #N va en camino»), después del commit, como los demás.
13. **Permisos.** El repartidor **no** entra en `GRUPO.PERSONAL` ni ve `/pedidos` o `/pagos`. Grupo nuevo `REPARTO`. Sí puede: ver y editar su propio perfil de empleado, `GET /restaurantes/mio/estado` y `PUT/DELETE /dispositivos`. Los admin lo crean con las reglas actuales de cargos (RN-24).
14. **Cancelar** devuelve stock y reembolsa como hoy; el valor del pago ya incluye el envío.

## 4. API (`/api/v1`)

| Método y ruta | Rol | Cuerpo → respuesta |
|---|---|---|
| GET /direcciones | cliente | lista propia |
| POST /direcciones | cliente | `{alias, calle, referencia?, latitud, longitud}` → 201; la sexta: 409 `limite_direcciones` |
| PUT /direcciones/:id | cliente | mismos campos, parciales; ajena: 404 |
| DELETE /direcciones/:id | cliente | los pedidos conservan su copia |
| POST /entregas/cotizar | cliente | `{sucursal_id, direccion_id, subtotal}` → `{disponible, motivo, distancia_km, costo_envio, minimo, minutos_extra}`; `motivo` es null o uno de los `codigo` del punto 3.4 |
| GET /entregas | repartidor | `{disponibles: [...], mias: [...]}`: listos sin repartidor de su sucursal y los suyos en `listo` o `en camino`; cada uno con productos, total, `costo_envio`, `distancia_km`, `pagado`; los suyos, además, dirección, nombre y teléfono del cliente |
| GET /entregas/cobros?desde&hasta | admin, cajero, empleado | cierre de caja (RF-108): `{desde, hasta, total, repartidores: [{repartidor, sucursal_id, cobros, total}]}`; solo efectivo cobrado al entregar (`Pagos.cobrado_por_id`); sin fechas, hoy |
| POST /entregas/:id/tomar | repartidor | regla 7 |
| POST /entregas/:id/en-camino | repartidor asignado | `listo → en camino`, fija `en_camino_en` |
| POST /entregas/:id/entregar | repartidor asignado | `{codigo_retiro, cobro_efectivo?}`; mismos mensajes y 429 que RF-98 |
| PUT /entregas/:id/repartidor | admin | `{repartidor_id}` (null lo libera, solo en `listo`); reasigna en `listo` o `en camino` a un repartidor de esa sucursal |

- `GET /sucursales` y `GET /sucursales/:id` agregan `envio`: null si está desactivado, o `{radio_km, costo, minimo, minutos_extra}`.
- `PUT /sucursales/:id` y `GET /sucursales/gestion` agregan los campos `envio_*`. También los edita el admin de sucursal en la suya. Activarlo exige coordenadas y radio entre 0,1 y 50 km. Costo y mínimo: 0 a 1000. Minutos: 0 a 180.
- `POST /pedidos` acepta `direccion_id`. `GET /pedidos/mios` agrega `costo_envio`, `direccion_entrega`, `en_camino_en` y, a domicilio, `llegada_estimada_en` (`listo_estimado_en` + `envio_minutos_extra`; null cuando ya no aplica).

## 5. Arquitectura (SOLID, README «Principios SOLID»)

- Ruta → controlador (solo HTTP) → servicio (reglas) → repositorio (único que usa Sequelize). Se conecta en `src/dependencias.js`.
- Archivos nuevos: `direccionService`, `entregaService`, `reglasEnvio.js` (funciones puras: haversine, cobertura, cotización, total), `direccionRepository`, y sus controladores y rutas. No engordar `pedidoService`: que delegue en `reglasEnvio`.
- Reutilizar la distancia haversine si ya existe (recomendador) y las funciones de `codigoRetiro.js`; no duplicarlas.
- Permisos en `utils/roles.js` y `services/politicas.js`, no con `if` sueltos.

## 6. Pruebas y documentos

- Unitarias de `reglasEnvio` y las transiciones; de integración contra la base para CA-120 a CA-124, dos repartidores que toman el mismo pedido a la vez, código incorrecto que no cobra, cobro en efectivo, privacidad de la dirección para cada rol, límite de 5 direcciones y aislamiento entre sucursales.
- OpenAPI (`src/docs/openapi.js`) con todas las rutas y campos; actualizar `tests/unit/__fixtures__/rutas-roles.json`.
- Textos legales: direcciones de entrega, su finalidad (LOPDP art. 7), quién las ve, que el traslado lo hace el restaurante, y `VERSION_LEGAL = '2026-12-29'`.
