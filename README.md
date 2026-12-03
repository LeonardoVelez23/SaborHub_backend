# SaborHub — Backend (API)

**Una plataforma de pedidos anticipados multi-restaurante para retiro y consumo en el local, que integra la operación del restaurante (mesas, cocina y caja).**

Este repo es la **API** (Express + Sequelize) que usan la app móvil y el panel web del personal.

Backend API del proyecto Logrod, construida con Express.js y preparada para servir como punto de entrada principal de la aplicación.

## Descripción

Este proyecto proporciona una base sólida para exponer servicios REST mediante una arquitectura simple y escalable. Actualmente incluye:

- Servidor Express configurado con seguridad básica
- Middleware para manejo de errores y rutas no encontradas
- Endpoint de health check
- Configuración de entorno con variables externas

## Requisitos

- Node.js 18 o superior
- npm 9 o superior

## Instalación

1. Clona el repositorio y entra a la carpeta del proyecto.
2. Instala las dependencias:

```bash
npm install
```

3. Copia el archivo de ejemplo de variables de entorno:

```bash
copy .env.example .env
```

4. Ajusta los valores según tu entorno.

## Variables de entorno

El archivo `.env` acepta las siguientes variables:

```env
PORT=3000
NODE_ENV=development
JWT_SECRET=<cadena aleatoria larga>
DATABASE_URL=postgresql://...
CORS_ORIGIN=https://admin.saborpolitecnico.com
APP_TIMEZONE=America/Guayaquil
```

- `PORT`: puerto donde correrá la API
- `NODE_ENV`: entorno de ejecución (`development`, `production`, etc.)
- `JWT_SECRET`: obligatorio; sin él la API no arranca
- `JWT_EXPIRES_CLIENTE` (por defecto `20m`) y `JWT_EXPIRES_PERSONAL` (por defecto `8h`): duración de la sesión, fija desde el login. Al vencer, el cliente vuelve a iniciar sesión (la app además la cierra tras unos minutos sin uso).
- `CORS_ORIGIN`: dominio(s) del módulo de administración web (`SaborpolitecnicoAdmin`), separados por coma. Vacío: cualquiera en desarrollo y ninguno en producción. La app móvil no lo necesita.
- `APP_TIMEZONE`: zona horaria de la fecha y hora de los pedidos (por defecto `America/Guayaquil`)

Ver `.env.example` para el correo (Brevo/SMTP).

## Versiones y releases

Al fusionar un PR de `develop` en `main`, el workflow `.github/workflows/release.yml`:

1. Corre los tests contra un PostgreSQL temporal. Si fallan, no se publica nada.
2. Calcula la versión a partir de la última etiqueta `vX.Y.Z` (la primera vez usa la de `package.json`).
3. Crea la etiqueta anotada `vX.Y.Z` en el commit fusionado y un GitHub Release con las notas generadas a partir de los PRs.

El nivel del salto se elige con etiquetas (labels) en el PR:

| Label del PR | Resultado (desde v1.2.3) |
|---|---|
| (ninguna) | `v1.2.4` |
| `release:minor` | `v1.3.0` |
| `release:major` | `v2.0.0` |
| `release:skip` | No se publica |

También se puede lanzar a mano en Actions → Release → Run workflow (sobre `main`), eligiendo patch, minor o major. La versión vigente es la última etiqueta de git; el workflow no modifica `package.json` ni hace commits en `main`.

## Base de datos local (desarrollo)

Para trabajar sin Supabase hay un PostgreSQL en `compose.yaml`:

```bash
podman compose up -d        # o: docker compose up -d
```

En `.env`:

```
DATABASE_URL=postgres://logrod:logrod@localhost:5432/logrod
```

Luego crear las tablas y los datos de prueba:

```bash
npx sequelize-cli db:migrate
npm run seed
```

Usuarios del seed: `cliente@logrod.com` / `cliente123`, `admin@logrod.com` / `admin123`, empleados con `empleado123`.
Con una URL que no es de Supabase la conexión va sin SSL.

`JWT_SECRET` es **obligatorio**: sin él el servidor no arranca (ver `.env.example`). En el servidor de producción debe configurarse antes de desplegar.

## Tests

Usan una base aparte, `logrod_test`, que se recrea con las migraciones en cada ejecución:

```bash
podman exec logrod-postgres createdb -U logrod logrod_test   # solo la primera vez
npm test
```

Otra base: `TEST_DATABASE_URL=postgres://.../algo_test npm test` (el nombre debe terminar en `_test`).

## Superadmin de la plataforma

Solo la dueña de la plataforma es superadmin (una o más cuentas suyas). La API nunca asigna, quita ni elimina ese cargo (403): se hace desde el servidor, con el correo como argumento:

```bash
railway run -- npm run superadmin -- <correo>
```

Si el correo es de un empleado, le pone el cargo `superadmin` (sin restaurante ni sucursal); si no existe, lo crea pidiendo nombres, apellidos, identificación y contraseña (sin eco). Lista los superadmins actuales y pide confirmación (s/N) antes de escribir. Si ya hay otro, no toca a nadie: con `--adicional` suma este y los dos quedan como superadmin (otra cuenta de la misma dueña); con `--unico` lo pasa al cargo `admin` sin sucursal (queda sin acceso a datos hasta que se reubique). `--si` omite la confirmación.

## Control de acceso (RBAC multi-tenant)

RBAC jerárquico multi-tenant con reglas contextuales (DERCAS 7.4, RN-21, RN-24, RN-44, RN-58):

- **Rol**: cada ruta declara sus roles con `restrictTo(GRUPO.X)` (`src/utils/roles.js`); `tests/unit/rutasRoles.test.js` compara las rutas con `tests/unit/__fixtures__/rutas-roles.json` y falla si un permiso cambia.
- **Reglas finas**: `puede(usuario, acción, contexto)` en `src/services/politicas.js` (mesero solo entrega listos, cliente solo ve lo suyo, etc.); un permiso nuevo es una fila de la tabla.
- **Alcance**: el cargo fija el nivel (plataforma, restaurante o sucursal) y `src/repositories/alcance.js` lo aplica en un solo lugar; fuera del alcance, 404. Rol y cargo se leen de la base en cada petición.
- **Suspensión de restaurantes**: el superadmin suspende con `PUT /restaurantes/{id}` (`estado` + `motivo_suspension` opcional, 1–500 caracteres; guarda `suspendido_en`); reactivar borra ambos. El personal ve el aviso con `GET /restaurantes/mio/estado`; `GET /sucursales` nunca expone el motivo.
- **Membresía de restaurantes**: `membresia_vence_en` (fecha, hora de Ecuador) la fija el superadmin con `PUT /restaurantes/{id}` o la renueva con `POST /restaurantes/{id}/membresia/renovar {meses}` (meses de calendario; desde el vencimiento si sigue vigente, desde hoy si venció). Las respuestas traen `membresia_estado` (`sin_fecha`, `al_dia`, `por_vencer` a 7 días o menos, `vencida`), `membresia_dias_restantes` y `sucursales_total`; `GET /restaurantes?membresia=` filtra. Reglas puras en `services/membresia.js`; no hay suspensión automática y `GET /sucursales` no la expone.
- **Superadmin único**: solo con `npm run superadmin -- <correo>` (sección anterior); la API nunca lo asigna.
- Pruebas: `tests/aislamiento.test.js`, `tests/unit/politicas.test.js`, `tests/unit/superadminService.test.js`.

## Ejecutar el proyecto

### Modo desarrollo

```bash
npm run dev
```

### Modo producción

```bash
npm start
```

## Endpoints disponibles

**Contrato completo (OpenAPI 3.1):** `src/docs/openapi.js`, servido en `GET /api/v1/openapi.json`. Para verlo, abrir https://editor.swagger.io → *File → Import URL* con `<servidor>/api/v1/openapi.json`. Incluye cuerpos, respuestas, roles (`x-roles`) y reglas de negocio (`x-reglas`). `tests/openapi.test.js` falla si una ruta de `src/routes` falta en el contrato o si el contrato tiene rutas que no existen: **al agregar o quitar un endpoint, actualizar `openapi.js`.**

### Health check

```http
GET /api/v1/health
```

Respuesta de ejemplo:

```json
{
  "success": true,
  "message": "Backend API operando correctamente",
  "timestamp": "2026-07-28T00:00:00.000Z",
  "uptime": 12.34
}
```

### Términos y política de datos (LOPDP)

```http
GET /api/v1/legal              # versión vigente y documentos
GET /api/v1/legal/terminos     # términos y condiciones
GET /api/v1/legal/privacidad   # política de protección de datos
```

Públicos, en JSON (`{tipo, titulo, version, secciones: [{titulo, parrafos}]}`); la app los muestra con sus estilos. Los textos están en `src/legal/documentos.js`: al cambiarlos, sube `VERSION_LEGAL`.

El registro (`POST /clientes` sin token de personal) exige `acepta_terminos: true` y `version_legal` igual a la vigente, y guarda `legal_version` y `legal_aceptado_en` en el cliente. Los clientes que crea el personal desde el panel no la llevan; con `consentimiento_presencial: true` quedan afiliados a su restaurante.

### Privacidad del cliente

```http
GET    /api/v1/privacidad/mis-datos   # (cliente) sus datos, aceptación legal y pedidos, para descargar
DELETE /api/v1/privacidad/mi-cuenta   # (cliente) body {contrasenia}: elimina su cuenta
```

Eliminar la cuenta reemplaza identificación, nombres, correo, teléfono y contraseña, y marca `eliminado_en`; los pedidos y pagos se conservan anónimos. No se permite con pedidos en curso. El token deja de servir en la siguiente petición.

### Ingreso con huella o rostro (app móvil)

| Método | Ruta | Acceso |
| --- | --- | --- |
| POST | `/auth/biometrico/activar` `{dispositivo}` | cliente: devuelve `data.credencial` (`<id>.<secreto>`) |
| POST | `/auth/biometrico` `{credencial}` | público (con límite): devuelve `token`, `user` y una `credencial` nueva |
| DELETE | `/auth/biometrico` `{credencial}` | cliente: desactiva ese dispositivo |

La huella la verifica el teléfono; el backend nunca la recibe. Solo se guarda el SHA-256 del secreto (`CredencialesBiometricas`), que cambia en cada ingreso. La credencial vence tras 30 días sin usarse, se revoca al cambiar la contraseña o eliminar la cuenta, y hay como máximo 5 dispositivos por cliente.

### Perfil del cliente (app móvil)

```http
GET    /api/v1/perfil          # (cliente) sus datos + foto_actualizada_en
PUT    /api/v1/perfil          # (cliente) mismas reglas que PUT /clientes/:id (contraseña con OTP)
GET    /api/v1/perfil/foto     # {tipo, imagen (base64), actualizada_en} o 404
PUT    /api/v1/perfil/foto     # body {imagen: base64} — JPEG, PNG o WebP, máx. 600 KB
DELETE /api/v1/perfil/foto
```

La foto se guarda en la tabla `FotosPerfil` (una por cliente, con RLS), se incluye en `GET /privacidad/mis-datos` y se borra al eliminar la cuenta. El tipo se detecta por los bytes, no por lo que diga el cliente.

### Carrito del cliente (app móvil, RF-13)

El carrito se guarda en el servidor (tabla `CarritoItems`): no se pierde al cerrar la app ni al cambiar de teléfono. Solo para el rol `cliente`.

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/v1/carrito` | `{items: [{producto_id, cantidad, producto: {id, nombre, precio, cantidad_disponible, estado, imagen_codigo}}]}` en el orden en que se agregaron |
| PUT | `/api/v1/carrito` | Reemplaza el carrito completo: `{items: [{producto_id, cantidad}]}` (cantidad entera 1–50, sin repetir productos, máx. 100). Los productos que ya no existen se ignoran |

El stock y la disponibilidad se validan al crear el pedido, no al guardar el carrito. `POST /pedidos` hecho por el cliente vacía su carrito en la misma transacción (un pedido del personal a su nombre no lo toca). El carrito aparece en `GET /privacidad/mis-datos` y se borra al eliminar la cuenta.

### Mis pagos (app móvil)

`GET /api/v1/pagos/mios` (solo cliente): sus pagos registrados, del más reciente al más antiguo, con el pedido (`id`, `fecha`, `hora`, `estado`, `valor_total`). No incluye los intentos con tarjeta cancelados o rechazados.

### Pago con tarjeta por Payphone (RF-22)

Flujo (botón de pago por redirección de Payphone, ambiente de **pruebas**: no hay cobros reales):

1. La app llama `POST /api/v1/pagos/payphone/preparar` `{pedido_id}` (solo cliente, pedido propio no cancelado y sin pago cerrado; se puede pagar desde que está `solicitado`). Responde `{url}`: el formulario de tarjeta de Payphone, que vence a los 10 minutos.
2. `url` es una página intermedia del backend (`GET /pagos/payphone/ir?u=<payWithCard>`, solo redirige a `*.payphonetodoesposible.com`): Payphone rechaza ("No autorizado") los pagos cuyo `Referer` no es el *Dominio web* registrado, así que esa página los abre desde nuestro dominio con `Referrer-Policy: origin`. La app abre `url` en una pestaña del navegador (Custom Tabs / SFSafariViewController; Payphone no permite webviews).
3. Payphone devuelve al navegador a `GET /pagos/payphone/retorno?id=&clientTransactionId=` (fuera de `/api/v1`). El backend confirma con Payphone (`/api/button/V2/Confirm`, antes de 5 minutos o Payphone lo revierte), verifica el monto y registra el `Pago` como `aprobado` (`tarjeta`, referencia `Payphone <id>`). Si el pedido se canceló mientras pagaba, queda `reembolsado`.
4. La página tiene el botón "Volver a la app" (`saborpolitecnico://app/pedidos/<id>/pago`), que abre en la app el resultado del pago: monto, referencia y estado.

Configuración (`.env`): `PAYPHONE_TOKEN` y `PAYPHONE_RESPONSE_URL` (sin ellos `preparar` responde 503) y, opcional, `PAYPHONE_STORE_ID` (sin él, Payphone usa la tienda del token). Ver `.env.example`.

En Payphone Developer: aplicación **WEB** en ambiente **PRUEBAS**, con el dominio público del backend y la URL de respuesta `<dominio>/pagos/payphone/retorno`. En desarrollo el backend local se expone con ngrok:

```bash
ngrok http --url=<tu-dominio>.ngrok-free.app 3000
```

Los intentos se guardan en `TransaccionesPayphone` (sin datos de la tarjeta ni del titular).

### Páginas públicas (para Google Play y App Store)

```http
GET /legal/terminos
GET /legal/privacidad        # URL de la política de privacidad en las tiendas
GET /legal/eliminar-cuenta   # enlace web para pedir la eliminación (Google Play)
```

HTML con los colores de marca, generado con los mismos textos de `src/legal/documentos.js`. Van fuera de `/api/v1`.

### Imágenes de producto

Cada restaurante puede subir una foto propia para sus productos desde el panel de administración; `imagen_codigo` se conserva para compatibilidad con los assets locales de la app móvil. Los `GET` de productos incluyen `imagen_url` (nullable).

```http
PUT    /api/v1/productos/:id/imagen   # (admin, cajero, empleado) body {imagen: base64, tipo?} — JPEG, PNG o WebP, máx. 1 MB
DELETE /api/v1/productos/:id/imagen   # (admin, cajero, empleado) quita imagen_url e intenta borrar el archivo
```

- Respeta el alcance de sucursal/restaurante del usuario (fuera de alcance responde **404**).
- El tipo real se valida por firma de bytes (JPEG, PNG o WebP); si se envía `tipo`, debe coincidir. Tamaño máximo: **1 MB** tras decodificar (cuerpo JSON hasta 2 MB; mayor responde **413**).
- El archivo se guarda en `restaurante_<r>/sucursal_<s>/producto_<id>-<timestamp>.<ext>` a través del contrato `AlmacenImagenes` (`src/services/almacen/almacenImagenes.js`), implementado sobre la API REST de Supabase Storage (`src/services/almacen/supabaseStorage.js`, vía `fetch`).
- Al reemplazar la foto se intenta borrar la anterior (un fallo al borrar solo se registra en el log). Tanto al subir como al quitar la foto se dispara el aviso de catálogo de la sucursal (`avisoCatalogoService`).
- Si faltan variables de Supabase Storage, `configurado()` devuelve `false` y `PUT /productos/:id/imagen` responde **503**.

**Variables de entorno:**

```env
SUPABASE_URL=https://<tu-proyecto>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service_role_key>
SUPABASE_BUCKET_PRODUCTOS=productos
```

- `SUPABASE_URL`: URL del proyecto en Supabase (Project Settings → API → Project URL).
- `SUPABASE_SERVICE_ROLE_KEY`: clave `service_role` del proyecto (solo en el backend; nunca exponerla en la app ni en el panel).
- `SUPABASE_BUCKET_PRODUCTOS`: nombre del bucket público donde se guardan las fotos (opcional; por defecto `productos`).

**Configuración manual del bucket público en Supabase:**

1. Abre el panel de Supabase del proyecto y ve a **Storage → New bucket**.
2. Crea un bucket llamado `productos` (o el nombre elegido en `SUPABASE_BUCKET_PRODUCTOS`) y marca **Public bucket** para que las URLs `/storage/v1/object/public/<bucket>/...` se puedan descargar directamente desde la app móvil y el panel.
3. En las opciones del bucket, se recomienda fijar un límite de archivo de **1 MB** y restringir los tipos MIME a `image/jpeg`, `image/png` e `image/webp`.
4. No habilites escritura para `anon` ni `authenticated` en `storage.objects`: el backend sube y borra archivos con `SUPABASE_SERVICE_ROLE_KEY`; al ser un bucket público, la lectura pública queda disponible sin token.
5. Copia `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` desde **Project Settings → API** a tu `.env` local (si pruebas contra Storage) y a las variables del servicio en Railway.

### Caché y aviso de catálogo (app móvil)

**HTTP.** Sin caché en el servidor: solo cabeceras (`src/middlewares/cache.js`).

| Rutas | `Cache-Control` | Revalidación |
|---|---|---|
| `GET /legal`, `/legal/{tipo}`, `/sucursales`, `/sucursales/{id}`, `/categorias`, `/categorias/{id}`, `/productos`, `/productos/{id}` | `no-cache` | `ETag` débil; con `If-None-Match` igual responde **304** sin cuerpo |
| Todo lo demás de `/api/v1` (auth, perfil, carrito, pedidos, pagos, clientes, afiliaciones, empleados, mesas, gestión, etc.) | `no-store` | — |

**Aviso FCM.** Cuando cambia el menú de una sucursal, el backend envía un mensaje de datos silencioso (sin `notification`) al topic `sucursal_<id>`:

```json
{ "tipo": "catalogo", "sucursal_id": "3" }
```

- Android: `priority: normal`. iOS: `content-available: 1`, `apns-priority: 5`, `apns-push-type: background`.
- Lo disparan: crear, editar o eliminar productos y categorías (incluido subir o quitar la foto de un producto); el stock que cambia por pedidos (crear, cancelar o eliminar un pedido no cancelado); editar la sucursal; editar el restaurante (avisa a todas sus sucursales).
- Agrupado: como mucho un aviso cada 10 s por sucursal (`services/avisoCatalogoService.js`). Se programa después del commit y un fallo de FCM solo queda en el log.
- La app se suscribe al topic de la sucursal elegida (y se da de baja de la anterior) y, al recibirlo, recarga con `If-None-Match`.

## Estructura del proyecto

```text
src/
  app.js          # Express: middlewares, rutas y manejo de errores
  index.js        # Arranque del servidor
  config/         # Variables de entorno y conexión a la base
  dependencias.js # Raíz de composición: une servicios con repositorios y pasarela
  controllers/    # Solo HTTP: leen la petición y responden
  errors/         # ErrorNegocio (regla incumplida con su código HTTP) y RegistroDuplicado
  legal/          # Textos legales y páginas HTML públicas
  middlewares/    # Token, roles, límites de peticiones, errores
  migrations/     # Esquema versionado (sequelize-cli)
  models/         # Modelos Sequelize y relaciones
  routes/         # Rutas y permisos por rol
  seeders/        # Datos de prueba
  repositories/   # Único lugar que consulta Sequelize (pedidos, pagos, productos...)
  services/       # Reglas de negocio y transacciones; pasarelas/ (contrato PasarelaPago y Payphone)
  utils/
tests/            # Vitest + Supertest
```

## Principios SOLID

El backend separa rutas, controladores, modelos, middlewares y servicios (RNF-16) en capas:

```text
Ruta (permisos) → Controlador (HTTP) → Servicio (reglas de negocio) → Repositorio (base de datos)
```

| Principio | Cómo se aplica |
|---|---|
| **S** — Responsabilidad única | El **controlador** solo traduce HTTP (lee `req`, responde `res`). El **servicio** aplica las reglas (RN-01 a RN-19) y abre las transacciones. El **repositorio** es el único que usa Sequelize. Las reglas sin base de datos (transiciones, stock, totales, fechas) son funciones puras en `services/reglasPedido.js`. Las estadísticas del dashboard están en su propio `estadisticasService` (solo lectura), no en el de pedidos. |
| **O** — Abierto/cerrado | `services/pasarelas/pasarelaPago.js` define el contrato `PasarelaPago` (`nombre`, `configurada`, `preparar`, `confirmar`). Payphone (`pasarelas/payphone.js`) es una implementación; otra pasarela se agrega sin tocar `pagoTarjetaService`. Los permisos tampoco se escriben como `if (rol === …)`: las rutas usan los grupos con nombre de `utils/roles.js` (`GRUPO.ADMIN`, `GESTION`, `ATENCION`, `PERSONAL`, `CLIENTE`, `CLIENTE_O_ADMIN`) y los servicios preguntan a `services/politicas.js` con `politicas.puede(usuario, accion, contexto)`, una tabla `acción → condición` inyectada desde `dependencias.js`. Un rol o permiso nuevo es una línea en esos dos archivos; `tests/unit/rutasRoles.test.js` comprueba que ninguna ruta cambie de roles sin querer. |
| **L** — Sustitución de Liskov | Cualquier pasarela o repositorio que cumpla el contrato es intercambiable: los tests de `tests/unit/pagoTarjetaService.test.js` usan una pasarela falsa y repositorios en memoria. |
| **I** — Segregación de interfaces | Repositorios pequeños por entidad (`pedidoRepository`, `pagoRepository`, `productoRepository`, `categoriaRepository`, `clienteRepository`, `empleadoRepository`, `fotoPerfilRepository`, `privacidadRepository`, `transaccionPagoRepository`, `cuentaRepository`, `credencialRepository`, `carritoRepository`, `sucursalRepository`, `restauranteRepository`, `afiliacionRepository`, `mesaRepository`, `dispositivoRepository`, `identidadRepository`), no uno genérico; los pedidos leen clientes, mesas, empleados y carrito desde el repositorio de cada entidad. La pasarela expone solo lo que el resto necesita (`esUrlPermitida`), así el controlador de Payphone no importa la implementación. |
| **D** — Inversión de dependencias | Cada servicio se crea solo con los repositorios que usa, por nombre (`crearPedidoService({pedidos, productos, pagos, clientes, mesas, empleados, carritos, sucursales, transacciones, reloj, …})`), nunca con todos. Solo `src/dependencias.js` conoce las implementaciones reales; `nivelDeCargo`, las políticas y el correo (`crearEmailService`) también se inyectan. |

En los tests de rutas con modelos simulados, la sesión se simula con `vi.mock('../../src/services/sesionService.js', () => ({ crearSesionService: () => ({ vigente: async ({ rol }) => ({ rol, restaurante_id: 1, sucursal_id: 1 }) }) }))`, y `tests/integration/alcanceMock.js` hace que `findOne({where: {id}})` responda lo de `findByPk`.

Errores: un servicio lanza `ErrorNegocio(mensaje, status)` y el `errorHandler` responde `{success: false, message}` con ese código (también 502/503, cuyo mensaje sí se muestra). Un valor único repetido llega de los repositorios como `RegistroDuplicado` (nunca el error de Sequelize) y cada servicio lo convierte en su mensaje ("Ya existe un producto con ese código").

### Plan de migración

Módulo por módulo y **sin cambiar la API** (rutas, permisos y respuestas iguales; la app y el módulo de administración no lo notan). Los tests de integración existentes deben seguir en verde en cada paso.

1. Pedidos y pagos (lo más complejo; incluye `PasarelaPago`). **Hecho.**
2. Productos y categorías. **Hecho.**
3. Clientes, empleados, perfil y privacidad. **Hecho.** Las reglas comunes de las cuentas (política de contraseña, OTP, quién edita qué perfil) están en `services/cuentas.js`; bcrypt y el OTP se inyectan (`services/contrasenias.js`).
4. Inicio de sesión, recuperación con OTP, sesión vigente, ingreso biométrico y carrito. **Hecho.** Ningún controlador, servicio ni middleware importa los modelos ni Sequelize: solo `src/repositories/` y `src/dependencias.js`.

### Restaurantes y sucursales (alcance del personal, RN-21)

Cada empleado tiene `restaurante_id` y `sucursal_id`; el **nivel** sale del cargo (`utils/roles.js`): `superadmin` → plataforma, `admin_restaurante` → todas las sucursales de su restaurante (ambos con rol `admin`), cualquier otro → solo su sucursal. `verifyToken` lee rol, nivel, restaurante y sucursal de la base en cada petición (`sesionService.vigente`).

- `services/alcance.js` convierte el usuario en un **alcance** (`alcanceDe`) y decide en qué sucursal escribe (`sucursalParaEscribir`: la suya, o la indicada en `sucursal_id` si su nivel es mayor y está en su alcance).
- `repositories/alcance.js` convierte el alcance en el `where` de Sequelize (`filtroSucursal`, `filtroDeSucursales`, `filtroEmpleados`). Es el **único** lugar que filtra; una consulta sin alcance lanza error. Lo público (menú) y lo del propio cliente pasan `SIN_FILTRO` a propósito.
- Fuera del alcance todo responde **404**, como si no existiera (CA-32, CA-33). Un empleado sin sucursal no ve nada.
- Nadie asigna un cargo con más alcance que el suyo (RN-24). Una sucursal inactiva o un restaurante suspendido no reciben pedidos (RN-22).
- Un `where` por id dentro del alcance se arma con `porId(id, filtro)` (AND aparte), nunca `{ id, ...filtro }`: el filtro de la propia sucursal también usa `id` y reemplazaría el id pedido.
- Gestión (RF-35, RF-36): `/restaurantes` (crear y suspender: solo superadmin; editar datos: también su admin_restaurante) y `/sucursales` (crear: admin_restaurante en el suyo o superadmin con `restaurante_id`; el admin de una sucursal solo cambia teléfono y horario). `GET /sucursales` es público: las activas de restaurantes activos con `abierta` (RF-37); `GET /sucursales/gestion`, las del alcance.
- Horario (`services/horario.js`): `{"lunes": [["07:00","16:00"]]}` en hora local; día sin entrada = cerrado; `null` = sin restricción por hora. Fuera de horario no se reciben pedidos (RN-22).
- Tests: `tests/aislamiento.test.js` (restaurante X con sucursales A y B, restaurante Y con C), `tests/sucursales.test.js`, `tests/restaurantes.test.js` y `tests/unit/horario.test.js`.

### Clientes por restaurante (afiliación, RN-26 a RN-28)

La cuenta del cliente es de la **plataforma**; cada restaurante tiene una **afiliación** por cliente (`ClientesRestaurantes`: `activo`, `bloqueado` o `retirado`, origen `app` o `presencial`, versión legal aceptada). Reglas en `services/afiliacionService.js`, consultas en `repositories/afiliacionRepository.js`.

- Pedir exige afiliación activa al restaurante de la sucursal (RN-27): sin ella, **409** con `codigo: "afiliacion_requerida"` y `data: {restaurante_id, restaurante}`; la app pide aceptar con `POST /afiliaciones` y reintenta. En un pedido asistido, `consentimiento_presencial: true` la crea. Bloqueado: 403.
- El personal lista solo a los afiliados de su restaurante (`GET /clientes`) y busca a otros solo por identificación o correo exactos (`GET /clientes/buscar?q=`, devuelve id y nombre). El superadmin ve a todos.
- `PUT /clientes/:id/bloqueo` `{bloqueado, motivo}` (admin): bloqueo solo en su restaurante. Editar o eliminar la cuenta: el propio cliente o el superadmin (RN-28).
- El cliente: `GET /afiliaciones` (Mis restaurantes), `POST /afiliaciones` `{restaurante_id, acepta_compartir: true, version_legal}` y `DELETE /afiliaciones/:restauranteId` (retira el consentimiento; no levanta un bloqueo). Eliminar la cuenta borra sus afiliaciones; Mis datos las incluye.
- `ErrorNegocio(mensaje, status, {codigo, datos})`: `codigo` y `data` llegan en la respuesta para que la app reaccione sin depender del texto.
- Tests: `tests/afiliaciones.test.js` (CA-39 a CA-42).

### Reglas para el código nuevo

- Nada de reglas de negocio ni consultas Sequelize nuevas en los controladores.
- Las transacciones se abren en los servicios.
- Servicios y repositorios reciben sus dependencias; no leen `process.env` (usar `config`).
- Cada regla de negocio nueva lleva su test.

## Despliegue en Railway

El backend corre en Railway y usa la base de datos de Supabase (Supabase solo guarda los datos). `railway.json` define el arranque (`npm start`) y el health check (`/api/v1/health`).

1. En el proyecto de Railway: **New → GitHub Repo → `logrod_backend`**, rama `main` (producción: se despliega cada versión publicada al fusionar `develop` en `main`).
2. **Variables** del servicio:
   - `NODE_ENV=production`
   - `DATABASE_URL`: la misma de Supabase del `.env` (pooler, puerto 5432).
   - `JWT_SECRET`: uno nuevo y largo (no el de desarrollo).
   - `CORS_ORIGIN`: dominio(s) del módulo de administración separados por coma (la app móvil no lo necesita).
   - Correo: `BREVO_API_KEY` o `SMTP_*`, y `EMAIL_FROM`.
   - Payphone: `PAYPHONE_TOKEN`, `PAYPHONE_STORE_ID` y `PAYPHONE_RESPONSE_URL=https://<dominio-railway>/pagos/payphone/retorno`.
   - Firebase: `FIREBASE_SERVICE_ACCOUNT` con el JSON de la cuenta de servicio de Firebase (en una línea o en base64: `base64 -w0 cuenta.json`). La usan las notificaciones push y la verificación del ingreso con Google o Apple (`/auth/social*`). Sin ella no se envían notificaciones, las rutas sociales responden 503 `social_no_disponible` y todo lo demás funciona.
   - Imágenes de producto (Supabase Storage): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y opcionalmente `SUPABASE_BUCKET_PRODUCTOS` (por defecto `productos`). Sin ellas `PUT /api/v1/productos/:id/imagen` responde 503 y el resto de la API funciona normalmente.
   - `PORT` no se configura: lo pone Railway.
3. **Settings → Networking → Generate Domain**: da `https://<nombre>.up.railway.app`.
4. Las migraciones no corren al desplegar: se aplican a Supabase desde el PC con `npx sequelize-cli db:migrate` (el `.env` apunta a Supabase).
5. La app se compila con `--dart-define=API_BASE_URL=https://<nombre>.up.railway.app/api/v1`.

## Lanzamiento recomendado

Para lanzar el backend localmente:

```bash
npm install
copy .env.example .env
npm run dev
```

Luego abre en tu navegador o cliente HTTP la siguiente URL:

```text
http://localhost:3000/api/v1/health
```

## Notas

Este README está pensado para el lanzamiento inicial del proyecto y puede ampliarse con documentación adicional de autenticación, base de datos y despliegue cuando se agreguen esos módulos.

