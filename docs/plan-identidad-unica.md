# Plan: identidad única (una cuenta, varios perfiles)

Estado: **propuesta**, no implementada (02-12-2026). Documento de diseño; no hay cambios de código, migraciones ni base asociados. La especificación de referencia es `DERCAS.md` (raíz): sección 7.2 (datos), 7.4 (control de acceso), 12.1 (clientes por restaurante) y 14 (futuras ampliaciones, subsección "Identidad única").

Cada afirmación sobre el estado actual se verificó en el código (archivo entre paréntesis). Lo que no se leyó completo se marca "revisar".

## 1. Problema y motivación

Hoy las personas viven en dos tablas independientes: `Clientes` y `Empleados` (`src/models/Cliente.js`, `src/models/Empleado.js`). Cada una tiene su propia identificación, correo, contraseña, OTP y contadores de intentos, y ambas declaran `identificacion` y `correo_electronico` como únicos **solo dentro de su tabla**.

Consecuencias comprobadas:

1. **Una persona no puede ser cliente y empleado con el mismo correo.** `cuentaRepository.paraIngresar` busca primero en `Clientes` (con `es_consumidor_final = false`) y, si no encuentra, en `Empleados`. Si el mismo correo existe en ambas, el cliente "tapa" al empleado: el empleado nunca ingresa como personal con ese correo. Hoy nada impide crear ambos, porque las unicidades no cruzan tablas.
2. **Una persona no puede trabajar en dos restaurantes con una cuenta.** `Empleados` tiene un solo `restaurante_id`/`sucursal_id` y un solo `cargo`. Un mesero que cubre dos sucursales o un administrador de dos restaurantes necesita dos correos.
3. **Lógica duplicada** por tabla: login, recuperación con OTP (`otpService`, `cuentaRepository.sumarIntentoOtp`), política de contraseñas (`services/cuentas.js`), foto de perfil (`FotosPerfil.cliente_id`), biometría (`CredencialesBiometricas.cliente_id`), Google (`IdentidadesExternas.cliente_id`), dispositivos FCM (`Dispositivos.cliente_id`), privacidad y "Mis datos" (`privacidadService`, solo cliente).
4. **El personal no tiene derechos LOPDP equivalentes**: no hay "Mis datos" ni eliminación para `Empleados`, y la foto, la huella y Google no existen para ellos.
5. **El superadmin es un empleado con cargo reservado** (`scripts/asignar-superadmin.js`, `services/superadminService.js`): para pedir comida necesita otra cuenta.

Meta: **una identidad (`Cuentas`) con varios perfiles**: `PerfilesCliente` (lo que se necesita para pedir comida) y `Membresias` (cada puesto de trabajo en un restaurante o sucursal, y el nivel plataforma).

### Decisión actual y cuándo ejecutarlo

Mientras el proyecto sea académico se mantienen las dos tablas. **Si el proyecto pasa a comercial, este cambio se hace primero, antes de tener datos reales de producción**: con la base casi vacía la migración es trivial y el riesgo de duplicados es nulo. Cada semana de datos reales encarece la migración (duplicados, consentimientos, pedidos y pagos históricos que referencian ids).

## 2. Modelo de datos propuesto

Convenciones: PostgreSQL, migraciones Sequelize versionadas (RNF-17), RLS activado **sin políticas públicas** en todas las tablas nuevas (igual que `20261112000001-habilitar-rls.cjs`), claves foráneas indexadas, correo siempre en minúsculas.

### 2.1 Tablas

**`Cuentas`** (credenciales y datos de la persona; una por persona)

| Columna | Tipo | Nota |
|---|---|---|
| `id` | serial PK | |
| `identificacion` | varchar(20) | NOT NULL, único |
| `correo_electronico` | varchar(150) | NOT NULL, único sobre `lower(correo_electronico)` |
| `nombres`, `apellidos`, `telefono` | | datos personales, **una sola copia** |
| `contrasenia` | varchar(255) | NOT NULL (hash; inutilizable al eliminar) |
| `clave_propia` | boolean | false si se creó con Google y nunca puso contraseña (como hoy en `Cliente`) |
| `debe_cambiar_contrasenia` | boolean | para cuentas creadas por un administrador con clave temporal |
| `reset_password_token/expires/attempts` | | OTP único por persona (hoy duplicado en dos tablas) |
| `eliminado_en` | timestamptz | anonimización de la cuenta |
| `createdAt`, `updatedAt` | | |

**`PerfilesCliente`** (lo que hoy es `Clientes` menos las credenciales)

| Columna | Tipo | Nota |
|---|---|---|
| `id` | serial PK | **conserva el id de `Clientes`** al migrar (ver 6) |
| `cuenta_id` | FK `Cuentas`, **nullable**, único (parcial: `WHERE cuenta_id IS NOT NULL`) | `NULL` = perfil anónimo (eliminado) o consumidor final |
| `estado` | enum `activo`, `eliminado` | |
| `es_consumidor_final` | boolean | true solo en el perfil técnico de pedidos presenciales sin cliente (RN-38); sin cuenta, nunca ingresa |
| `legal_version`, `legal_aceptado_en` | | consentimiento **del perfil** (RF-01) |
| `tipo_cliente` | enum nullable | obsoleto, se migra tal cual |
| `eliminado_en` | timestamptz | |

Cuelgan de `PerfilesCliente`: `CarritoItems` (`perfil_cliente_id`), `ClientesRestaurantes` (afiliaciones, bloqueos) y `Pedidos.cliente_id`. El resto de columnas de `ClientesRestaurantes` no cambia.

**`Membresias`** (un puesto de trabajo; varias por cuenta)

| Columna | Tipo | Nota |
|---|---|---|
| `id` | serial PK | **conserva el id de `Empleados`** al migrar |
| `cuenta_id` | FK `Cuentas` NOT NULL | |
| `restaurante_id` | FK `Restaurantes` nullable | `NULL` solo en nivel plataforma |
| `sucursal_id` | FK `Sucursales` nullable | `NULL` en nivel plataforma y restaurante (y en personal sin asignar, como hoy) |
| `cargo` | varchar(100) | mismo catálogo que hoy (`utils/roles.js`): `superadmin`, `admin_restaurante`, `admin`, `empleado`, `cajero`, `mesero`, `cocinero` |
| `turno_trabajo` | varchar(50) | |
| `estado` | enum `invitada`, `activa`, `suspendida`, `retirada` | `retirada` conserva la auditoría (pedidos atendidos) |
| `invitada_por` | FK `Membresias` nullable | quién la creó |
| `aceptada_en`, `retirada_en` | timestamptz | |

Restricciones:

- Única por persona y lugar: `UNIQUE NULLS NOT DISTINCT (cuenta_id, restaurante_id, sucursal_id)` (PostgreSQL 15 o superior; en versiones anteriores, índice único sobre `COALESCE`).
- Una sola membresía de plataforma por cuenta y **un solo superadmin activo** salvo `--adicional` (hoy lo decide el script): índice único parcial `WHERE cargo = 'superadmin' AND estado = 'activa'` queda como política, no como restricción dura, porque `--adicional` existe.
- `CHECK` de coherencia por nivel (`nivelDeCargo`, `utils/roles.js`): `superadmin` ⇒ `restaurante_id IS NULL AND sucursal_id IS NULL`; `admin_restaurante` ⇒ `restaurante_id IS NOT NULL AND sucursal_id IS NULL`; el resto ⇒ `restaurante_id IS NOT NULL`.
- La sucursal debe pertenecer al restaurante: FK compuesta `(sucursal_id, restaurante_id)` hacia `Sucursales` (requiere `UNIQUE (id, restaurante_id)` allí), o un disparador. Hoy esto se confía a la aplicación.

**Tablas que pasan de `cliente_id` a `cuenta_id`** (son de la persona, no del perfil): `CredencialesBiometricas`, `Dispositivos`, `IdentidadesExternas`, `FotosPerfil`. Sus índices únicos actuales se mantienen sobre `cuenta_id`: `(proveedor, uid)` y `(cuenta_id, proveedor)` en identidades; `credencial` única en biometría.

**Tablas que cambian de FK**: `Pedidos.cliente_id` → `PerfilesCliente.id`; `Pedidos.empleado_id` y `Pedidos.empleado_preparacion_id` → `Membresias.id`; `ClientesRestaurantes.cliente_id` → `PerfilesCliente.id` (columna renombrada a `perfil_cliente_id` al final); `ClientesRestaurantes.bloqueado_por` → `Membresias.id`.

**Tabla temporal `_MapaIdentidad`** (solo durante la migración, con RLS): `origen` (`cliente`/`empleado`), `origen_id`, `cuenta_id`, `perfil_cliente_id`, `membresia_id`, `datos_origen` jsonb (fila original completa, base del rollback) y `conflicto` (texto). Se borra al cerrar la fase 5.

### 2.2 Diagrama ER

```mermaid
erDiagram
  Cuentas ||--o| PerfilesCliente : "tiene (0..1)"
  Cuentas ||--o{ Membresias : "trabaja (0..n)"
  Cuentas ||--o| FotosPerfil : foto
  Cuentas ||--o{ CredencialesBiometricas : huella
  Cuentas ||--o{ Dispositivos : "tokens FCM"
  Cuentas ||--o{ IdentidadesExternas : "Google, Apple"
  PerfilesCliente ||--o{ CarritoItems : carrito
  PerfilesCliente ||--o{ ClientesRestaurantes : afiliaciones
  PerfilesCliente ||--o{ Pedidos : "cliente_id"
  Restaurantes ||--o{ ClientesRestaurantes : afilia
  Restaurantes ||--o{ Sucursales : tiene
  Restaurantes ||--o{ Membresias : emplea
  Sucursales ||--o{ Membresias : asigna
  Membresias ||--o{ Pedidos : "empleado_id / empleado_preparacion_id"
  Membresias ||--o{ ClientesRestaurantes : "bloqueado_por"
  Sucursales ||--o{ Pedidos : recibe

  Cuentas {
    int id PK
    string identificacion UK
    string correo_electronico UK
    string contrasenia
    bool clave_propia
    timestamp eliminado_en
  }
  PerfilesCliente {
    int id PK
    int cuenta_id FK "nullable, unico"
    enum estado
    bool es_consumidor_final
    string legal_version
    timestamp legal_aceptado_en
  }
  Membresias {
    int id PK
    int cuenta_id FK
    int restaurante_id FK "null = plataforma"
    int sucursal_id FK "null = plataforma o restaurante"
    string cargo
    string turno_trabajo
    enum estado
  }
```

### 2.3 Decisiones de diseño

- **Ids conservados.** `PerfilesCliente.id = Clientes.id` y `Membresias.id = Empleados.id` al copiar (con `setval` de la secuencia al máximo). Así `Pedidos`, `Pagos`, `ClientesRestaurantes` y `CarritoItems` **no necesitan reescribir datos**: solo se cambia la restricción de la FK. Es lo que hace el cambio reversible y barato. `Cuentas.id` sí es nuevo (por eso existe `_MapaIdentidad`).
- **Consumidor final**: perfil sin cuenta (`cuenta_id NULL`, `es_consumidor_final = true`). Nunca ingresa (RN-38) porque no tiene credenciales; `cuentaRepository.paraIngresar` deja de necesitar el filtro `es_consumidor_final`.
- **Perfil de cliente perezoso**: una cuenta creada como personal no tiene `PerfilesCliente` hasta que acepta los términos y la política vigentes y pide el primer perfil (`POST /perfil-cliente`). El consentimiento LOPDP es del perfil de cliente, no de la persona en general.
- **Superadmin = membresía de plataforma** (`cargo = 'superadmin'`, restaurante y sucursal nulos). Se sigue asignando solo con el script del servidor; el script pasa a crear o promover una membresía en vez de un empleado.
- **RLS**: `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` y `REVOKE` a `anon`/`authenticated` en las tres tablas y en `_MapaIdentidad`, como el resto del esquema (el backend usa el rol propietario y no depende de políticas).

## 3. Sesión, JWT y RBAC

### 3.1 Hoy

`utils/sesion.js` firma `{ id, identificacion, nombres, apellidos, correo_electronico, rol }` con vigencia por rol (cliente 20 min, personal 8 h, fijos desde el login). `middlewares/authMiddleware.js` verifica el JWT y llama a `sesionService.vigente({ id, rol })`, que lee de la base: para `cliente`, `Clientes.eliminado_en`; para el resto, `Empleados.cargo/restaurante_id/sucursal_id`, y devuelve `{ rol, nivel, restaurante_id, sucursal_id }`. `req.user = { ...decoded, ...vigente }`. Los servicios y `services/politicas.js` usan `req.user.id` como id del cliente o del empleado según el rol (`mismoId`, `c.clienteId === u.id`).

### 3.2 Propuesta: cuenta + contexto activo

El token identifica a la **cuenta** y al **contexto activo**:

```json
{
  "sub": 812,                       // cuenta_id
  "ctx": { "tipo": "membresia", "id": 37 },   // o { "tipo": "cliente", "id": 120 }
  "auth_time": 1796200000,          // momento del login (base de la vigencia)
  "id": 37, "rol": "mesero",        // compatibilidad: campos actuales
  "identificacion": "...", "nombres": "...", "apellidos": "...", "correo_electronico": "..."
}
```

- **`id` y `rol` legados se conservan** mientras haya apps y paneles antiguos: `id` = id del perfil de cliente o de la membresía (gracias a los ids conservados es el mismo número que hoy). Así `req.user.id`, `mismoId` y los repositorios siguen funcionando sin cambios en la primera fase. `req.user.cuenta_id` es lo nuevo.
- **Vigencia** fija desde el login, como hoy: `exp = auth_time + ttl(contexto)` (cliente 20 min, personal 8 h). Cambiar de contexto **no renueva `auth_time`**: la sesión nunca dura más que desde el login original. Se rechaza el cambio (401, volver a ingresar) si `auth_time + ttl(nuevo contexto)` ya pasó; por ejemplo, desde un contexto de cliente se puede pasar a personal solo mientras no hayan transcurrido 8 h del login.
- **`sesionService.vigente`** pasa a leer, en una sola consulta: `Cuentas.eliminado_en`, y según `ctx`: el perfil (`estado = 'activo'`) o la membresía (`estado = 'activa'`, restaurante y sucursal activos, restaurante no suspendido). Devuelve lo de hoy más `cuenta_id` y `contexto`. **El rol y el alcance siguen leyéndose de la base en cada petición** (RN-21): ni el rol ni la sucursal salen del token.

### 3.3 Selección de contexto

1. `POST /auth/login` valida la cuenta y calcula los contextos disponibles: `cliente` (si hay perfil activo, o es posible crearlo) y una entrada por cada membresía `activa`.
2. **Un solo contexto, o el cliente indicó `contexto`** en el cuerpo: devuelve el token final, igual que hoy.
3. **Varios contextos y ninguno pedido**: devuelve `seleccion_contexto: true`, `contextos: [...]` y un **token preliminar** (`scope: "seleccion"`, 5 minutos) que solo sirve para `GET /auth/contextos` y `POST /auth/contexto`. El middleware lo rechaza (401) en cualquier otra ruta.
4. `POST /auth/contexto { tipo, id }` valida que el contexto sea de esa cuenta y esté activo, y devuelve el token final.
5. **Cambiar de contexto** durante la sesión usa el mismo endpoint con el token vigente (sin contraseña), con las reglas de vigencia de 3.2. La app y el panel reinician su estado (carrito, cola de pedidos, sucursal) al cambiar.
6. **Ingreso con huella y con Google abre solo el contexto cliente** (RN-41 y la regla "la huella o rostro solo para clientes" se mantienen): el personal siempre entra con contraseña. Ingreso con Google crea cuenta y perfil de cliente, nunca una membresía.

### 3.4 RBAC por membresía

- El rol y el cargo **son atributos de la membresía**, no de la persona (`rolDeCargo`, `nivelDeCargo` no cambian: reciben el `cargo` de la membresía activa). Un mismo correo puede ser `mesero` en la sucursal A, `admin` en la B y `cliente`.
- `repositories/alcance.js` **no cambia de forma**: sigue recibiendo `{ nivel, restaurante_id, sucursal_id }`; ahora salen de la membresía activa del token. La diferencia es que `FILTROS_EMPLEADOS` filtra sobre `Membresias` (y la lista de "empleados" del panel pasa a ser la de membresías del alcance).
- **Aislamiento**: con una membresía en la sucursal A activa, nunca se ven datos de la B aunque la misma cuenta tenga membresía allí; hay que cambiar de contexto (CA-84). Se mantiene "fuera del alcance responde 404".
- **Políticas** (`services/politicas.js`): `cuenta.modificar`, `empleado.ver`, `cliente.ver`, `pago.del_pedido` siguen igual (usan `req.user.id`). Se agregan acciones (cada una es una fila en la tabla, no un `if`):
  - `cuenta.datos_personales_compartidos`: un administrador de restaurante **no edita nombre, identificación, correo ni contraseña de una cuenta que tenga otras membresías o un perfil de cliente**; solo la persona o el superadmin.
  - `membresia.invitar`, `membresia.retirar`, `membresia.cambiar_cargo` (hoy `empleado.cambiar_cargo_o_turno`): dentro del alcance y sin asignar un cargo de más alcance que el propio (RN-24).
- **Riesgo nuevo y cambio de regla**: hoy el administrador cambia la contraseña de un empleado sin OTP (`cuenta.contrasenia_sin_otp`). Con cuenta compartida eso sería **toma de cuenta** (un administrador del restaurante A podría cambiarle la clave a quien también trabaja en B o es cliente). Regla propuesta: el administrador crea la cuenta nueva con clave temporal y `debe_cambiar_contrasenia`; sobre una cuenta ya existente no puede fijar contraseña, solo disparar el envío del código de recuperación (RN-60).
- **Invitaciones**: crear personal con un correo que ya tiene cuenta **no revela que existe**: responde "invitación enviada" siempre; la membresía queda `invitada` y se activa cuando la persona la acepta (correo con enlace/código o desde su sesión). Sin aceptación, la membresía no concede acceso. Evita enumeración de correos y asignaciones no consentidas.

### 3.5 Jerarquía resultante

```text
Cuenta (persona)
 ├── PerfilCliente  → pide comida; afiliaciones por restaurante (RN-26 a RN-28)
 └── Membresías
      ├── plataforma (superadmin)
      ├── restaurante X (admin_restaurante)
      └── sucursal Y de X (admin, empleado, cajero, mesero, cocinero)
```

## 4. Mapa de impacto

Leyenda: **C** = cambia el código, **N** = nuevo, **R** = revisar (existe, no se leyó completo), **=** = sin cambios de lógica (solo el nombre de la FK).

### 4.1 Backend (`backend/`)

| Capa | Archivo | Cambio |
|---|---|---|
| Modelos | `src/models/Cliente.js`, `Empleado.js` | **C** → `Cuenta.js` (credenciales, OTP; `toJSON` oculta `contrasenia` y OTP como hoy), `PerfilCliente.js`, `Membresia.js`. Se conservan los viejos como solo lectura durante la transición |
| | `src/models/index.js` | **C** asociaciones; el hook `afterUpdate` que borra `CredencialBiometrica` al cambiar `contrasenia` pasa a `Cuenta`; el hook que fija `clave_propia` también |
| | `CredencialBiometrica.js`, `Dispositivo.js`, `IdentidadExterna.js`, `FotoPerfil.js` | **C** `cliente_id` → `cuenta_id` |
| | `CarritoItem.js`, `ClienteRestaurante.js`, `Pedido.js` | **C** FK a `PerfilesCliente`/`Membresias` (ids iguales) |
| Repositorios | `cuentaRepository.js` | **C** `paraIngresar` busca en `Cuentas`; `porCorreo` unificado; `clienteDeSesion`/`empleadoDeSesion` → `contextoDeSesion`; el filtro `es_consumidor_final` desaparece |
| | `clienteRepository.js`, `empleadoRepository.js` | **C** sobre `PerfilesCliente`+`Cuentas` y `Membresias`+`Cuentas`; `consumidorFinal` busca el perfil técnico |
| | `membresiaRepository.js`, `perfilClienteRepository.js` | **N** |
| | `alcance.js` | **C** `FILTROS_EMPLEADOS` → filtro de `Membresias`; resto sin cambios |
| | `credencialRepository.js`, `dispositivoRepository.js`, `identidadRepository.js`, `fotoPerfilRepository.js` | **C** `cuenta_id` |
| | `afiliacionRepository.js`, `carritoRepository.js`, `privacidadRepository.js`, `pedidoRepository.js`, `pagoRepository.js` | **C** (nombre de columna/join); `pedidoRepository` y `pagoRepository`: **R** (joins con `Cliente` y `Empleado` para nombres) |
| Servicios | `authService.js` | **C** login por cuenta, contextos, `seleccionarContexto`; mismo mensaje para cuenta inexistente y clave incorrecta (CA-03) |
| | `sesionService.js` | **C** `vigente` lee cuenta y contexto (3.2) |
| | `socialService.js` (302 líneas) | **C** crea/vincula `Cuenta` y `PerfilCliente`; vincular Google a una cuenta que ya es personal; nunca crea membresía |
| | `biometricoService.js` | **C** credencial por cuenta; abre solo contexto cliente |
| | `privacidadService.js` | **C** dos operaciones: `eliminarPerfilCliente` y `eliminarCuenta`; `misDatos` agrega cuenta y membresías (sección 7) |
| | `perfilService.js`, `clienteService.js`, `empleadoService.js` | **C** `perfilService` pasa a cuenta (+ perfil); `empleadoService` pasa a invitar/retirar membresías; `clienteService` sobre perfiles |
| | `afiliacionService.js`, `carritoService.js`, `dispositivoService.js` | **C** ids de perfil y de cuenta |
| | `cuentas.js`, `otpService.js`, `contrasenias.js` | **C** una sola política y un solo OTP por cuenta |
| | `superadminService.js` | **C** crea o promueve la membresía de plataforma |
| | `politicas.js`, `alcance.js` (servicios) | **C** acciones nuevas (3.4) |
| | `pedidoService.js`, `notificacionService.js`, `estadisticasService.js` | **R** el pedido toma el perfil de cliente y la membresía; el push va a los dispositivos de la **cuenta** del perfil; estadísticas cuentan perfiles y membresías |
| Sesión | `utils/sesion.js` | **C** `emitirToken(cuenta, contexto)` con `sub`, `ctx`, `auth_time` y los campos legados |
| | `utils/roles.js` | = `rolDeCargo`/`nivelDeCargo` no cambian; `restrictTo` sigue por rol |
| | `middlewares/authMiddleware.js` | **C** rechaza el token preliminar fuera de `/auth/contexto*`; `req.user.cuenta_id` |
| | `dependencias.js` | **C** cableado de repositorios y servicios nuevos (único lugar que conoce las implementaciones) |
| Rutas | `authRoutes.js` | **C** `GET /auth/contextos`, `POST /auth/contexto`, respuesta de login ampliada |
| | `empleadoRoutes.js`, `clienteRoutes.js`, `perfilRoutes.js`, `privacidadRoutes.js`, `afiliacionRoutes.js`, `dispositivoRoutes.js` | **C** mismas rutas, nuevos controladores internos; `perfilRoutes`: **N** `POST /perfil-cliente`, `GET /cuenta`; `privacidadRoutes`: **N** `DELETE /privacidad/mi-perfil-cliente`; **N** `POST /membresias/:id/aceptar` |
| Contrato | `src/docs/openapi.js` | **C** esquemas `Cuenta`, `PerfilCliente`, `Membresia`, `Contexto`; el test que compara rutas con OpenAPI obliga a documentarlo |
| Scripts y datos | `scripts/asignar-superadmin.js` | **C** |
| | `scripts/migrar-identidad.js`, `scripts/revertir-identidad.js`, `scripts/informe-duplicados.js` | **N** |
| | `src/migrations/*`, `src/seeders/*` | **N** migraciones 1 a 5 (sección 6); seeders crean cuentas, perfiles y membresías |
| Pruebas | `tests/helpers.js`, `tests/aislamiento.test.js`, `tests/sesion.test.js`, `tests/jwt-y-limites.test.js`, `tests/otp.test.js`, `tests/biometrico.test.js`, `tests/social.test.js`, `tests/privacidad.test.js`, `tests/perfil.test.js`, `tests/empleados.test.js`, `tests/afiliaciones.test.js`, `tests/notificaciones.test.js`, `tests/mesas.test.js`, `tests/esquema.test.js` | **C** los helpers que crean `Cliente`/`Empleado` y el token pasan a crear cuenta + perfil/membresía |
| | `tests/unit/rutasRoles.test.js` + `__fixtures__/rutas-roles.json`, `politicas.test.js`, `superadminService.test.js`, `tablasPorNivel.test.js`, `cuentasService.test.js`, `socialService.test.js` | **C**/**R**; el snapshot de roles crece con las rutas nuevas |
| | `tests/openapi.test.js` | = (debe pasar con el contrato nuevo) |

### 4.2 App Flutter (`SaborPolitecnico App/lib`, es `movil/`)

| Zona | Archivos | Cambio |
|---|---|---|
| Sesión | `core/session/session_user.dart`, `session_cubit.dart`, `session_controller.dart`, `jwt_expiry.dart`, `token_storage.dart` | **C** `SessionUser` suma `cuentaId`, `contexto` y la lista de contextos; `restore()` sigue sin restaurar al personal; `jwt_expiry` lee `exp` igual |
| Auth | `features/auth/data/datasources/auth_remote_datasource.dart`, `models/login_response_model.dart`, `user_model.dart`, `domain/entities/auth_session.dart`, `user.dart`, `user_role.dart`, `usecases/login_usecase.dart` | **C** respuesta con `contextos`/`seleccion_contexto`; `LoginUseCase` devuelve sesión o "elegir contexto" |
| | `presentation/viewmodels/login_viewmodel.dart` + `login_state.dart` | **C** estado nuevo `selectingContext` |
| | **N** `presentation/views/context_picker_view.dart`, `SelectContextUseCase` | pantalla "¿Cómo quieres ingresar?" (pedir comida / trabajar en X) y cambio de contexto desde Perfil |
| Biometría | `data/datasources/biometric_remote_datasource.dart`, `biometric_repository_impl.dart`, `biometric_credential_storage.dart`, `presentation/viewmodels/biometric_*`, `widgets/biometric_reset_tile.dart` | **C** la credencial es de la cuenta; el login biométrico abre solo el contexto cliente; en un contexto de personal no se ofrece (se mantiene) |
| Google | `core/auth/firebase_social_sign_in.dart`, `social_sign_in.dart`, `features/auth/data/datasources/social_auth_remote_datasource.dart`, `social_auth_repository_impl.dart`, `social_signup_viewmodels.dart`, `linked_providers_viewmodel.dart`, `complete_social_registration_view.dart`, `link_social_account_view.dart` | **C** el 409 `vincular_cuenta` ahora también ocurre con una cuenta de personal existente; "completar registro" solo crea el perfil de cliente si la cuenta ya existe |
| Registro | `register_viewmodel.dart`, `register_usecase.dart`, `legal_consent.dart` | **C** el consentimiento legal pasa a `POST /perfil-cliente` cuando la cuenta ya existe; correo o identificación repetidos entre tablas pasan a ser un solo caso (409) |
| Personal | `features/staff/*`, `app/shell/staff_shell.dart`, `app/router/app_router.dart` (`redirectFor`), `core/session/inactivity_watcher.dart` | **C** `redirectFor` además depende del contexto activo, no solo del rol; el `StaffRole` y `staffInactivityTimeout` (15 min) se mantienen por contexto; al cambiar de contexto se desechan `StaffOrdersViewModel`, `TablesViewModel`, `CartViewModel` y se rehace el shell |
| Perfil | `features/profile/*` (datos, foto, contraseña, privacidad) | **C** foto y contraseña son de la cuenta; "Eliminar mi perfil de cliente" separado de "Eliminar mi cuenta" (sección 7); lista de membresías en "Mis datos" |
| Push | `features/notifications/*`, `core/push/*` | **R** el token FCM es de la cuenta; al cerrar sesión o cambiar a un contexto sin perfil de cliente se desregistra (hoy `ProfileView.beforeLogout`) |
| Pruebas | `test/app/responsive_layout_test.dart` (pantalla nueva), `test/helpers/*` fakes, `test/features/auth`, `test/features/staff`, `test/features/profile`, `test/core/session` | **C** |

### 4.3 Panel (`admin/src/app`)

| Zona | Archivos | Cambio |
|---|---|---|
| Sesión | `core/auth/session-store.ts`, `jwt.ts`, `auth-api.ts`, `auth.interceptor.ts`, `auth.guards.ts` | **C** `StaffUser` pasa a cuenta + membresía activa (`restaurante_id`, `sucursal_id`, `cargo`); `sessionStorage` guarda además la lista de contextos; el interceptor envía el token del contexto activo |
| Roles | `core/auth/roles.ts` (`PERMISSIONS`, `can`, `scopeOf`) | = las reglas por rol no cambian; `scopeOf` lee la membresía activa |
| Acceso | `features/auth/login.ts`, `login.html`, `recover-password.ts` | **C** el panel envía `contexto: "personal"`; si hay varias membresías, selector de restaurante/sucursal; si la cuenta solo es cliente, mensaje "usa la app" (hoy: el personal no entra a la app de cliente y viceversa) |
| **N** | `features/auth/context-picker.*`, selector de contexto en `features/shell` | cambiar de restaurante/sucursal sin cerrar sesión |
| Usuarios | `features/users/users-api.ts`, `users-rules.ts`, `users-page.*`, `employee-dialog.*` | **C** "Usuarios" lista **membresías**; "Nuevo empleado" pasa a "Invitar": si el correo ya existe no se pide contraseña ni se revela que existe; estado `invitada` visible; retirar en vez de eliminar |
| Perfil | `features/profile/profile-api.ts`, `profile-rules.ts`, `profile-page.*` | **C** datos de la cuenta; sección "Mis datos y eliminación" (hoy el personal no tiene LOPDP, RF nuevo) |
| Clientes | `features/clients/*` | = lista perfiles afiliados del restaurante; la búsqueda exacta y el bloqueo (RN-27) siguen igual sobre `PerfilesCliente` |
| Otros | `features/orders`, `tables`, `dashboard`, `history`, `branches`, `restaurants`, `catalog` | **R** solo renombrados de campos (`empleado_id` → responsable) y el cambio de contexto al reiniciar datos |
| Pruebas | `*.spec.ts` de `core/auth`, `features/auth`, `features/users`, `features/profile` | **C** |

## 5. Compatibilidad de la API durante la transición

Principio: **cambios aditivos en `/api/v1`; no se crea `/api/v2`**. La app publicada en tiendas no se puede forzar a actualizar de golpe (aunque existe la actualización obligatoria por Remote Config, RN-35), así que el backend atiende a la versión vieja y a la nueva a la vez.

- **Bandera `IDENTIDAD_UNICA`** (variable de entorno, ver 6): `off` | `dual` | `sombra` | `on`.
- **Login**: la respuesta actual (`token`, `user` con `rol`) se mantiene; se **agregan** `cuenta`, `contexto_activo`, `contextos` y `seleccion_contexto`. Una app antigua que no envía `contexto` obtiene el contexto que el login actual habría elegido (**cliente primero, luego personal**), así no hay regresión; el panel nuevo envía `contexto: "personal"`.
- **Token**: conserva `id`, `rol`, `identificacion`, `nombres`, `apellidos` y `correo_electronico`; agrega `sub`, `ctx`, `auth_time`. Los ids de perfil y membresía son los antiguos.
- **Rutas existentes** (`/clientes/:id`, `/empleados/:id`, `/perfil`, `/perfil/foto`, `/privacidad/*`, `/dispositivos`, `/afiliaciones`, `/carrito`, `/auth/biometrico*`) siguen con el mismo contrato. `/empleados` sigue existiendo y devuelve membresías con los campos de empleado.
- **Nuevas**: `GET /auth/contextos`, `POST /auth/contexto`, `GET /cuenta`, `POST /perfil-cliente`, `DELETE /privacidad/mi-perfil-cliente`, `POST /membresias/:id/aceptar`.
- **Errores nuevos con `codigo`** (sin cerrar la sesión, igual que `reautenticacion_requerida` hoy): `contexto_requerido`, `perfil_cliente_requerido` (409 al intentar pedir sin perfil: la app muestra el consentimiento), `membresia_pendiente`.
- **Retiro**: cuando la versión mínima de la app (Remote Config) y del panel sean las nuevas, se marca como obsoleto el comportamiento "sin `contexto`" con la cabecera `Deprecation`/`Sunset` y se registra cuántas peticiones lo siguen usando antes de quitarlo.

## 6. Plan de migración de datos (pasos reversibles)

Antes de empezar: **respaldo completo** (`pg_dump`, como el de `ProyectosP/respaldos/`) y ensayo sobre una copia de Supabase. Cada paso es una migración Sequelize con `down` y se despliega por separado.

| Paso | Qué hace | Reversión |
|---|---|---|
| **0. Informe** | `scripts/informe-duplicados.js` (solo lectura) lista los conflictos entre `Clientes` y `Empleados` (6.1) | no escribe |
| **1. Crear** | Migración `identidad-1-crear`: `Cuentas`, `PerfilesCliente`, `Membresias`, `_MapaIdentidad`, índices y RLS; columnas **nulas** `cuenta_id` en `IdentidadesExternas`, `CredencialesBiometricas`, `Dispositivos`, `FotosPerfil` | `down`: borra lo creado (nadie lo usa aún) |
| **2. Copiar** | `scripts/migrar-identidad.js` (idempotente, con `--simular`): crea `Cuentas` fusionando duplicados, `PerfilesCliente` y `Membresias` con **los mismos ids** que `Clientes`/`Empleados`, rellena `cuenta_id` en las cuatro tablas y guarda `datos_origen` en `_MapaIdentidad`. Comprueba conteos y que ningún pedido quede huérfano | `down`: vaciar las tablas nuevas y poner `cuenta_id = NULL` (las tablas viejas no se tocaron) |
| **3. Doble escritura y doble lectura** | `IDENTIDAD_UNICA=dual`: los repositorios **escriben en ambos modelos** (alta, cambio de contraseña, OTP, cargo, foto, huella, token FCM, eliminación) y **leen del viejo**. Luego `sombra`: leen del nuevo y comparan con el viejo, registrando cada diferencia sin afectar la respuesta. Se sigue hasta cero diferencias durante un periodo definido (p. ej. 7 días con tráfico real) | bajar la bandera a `off`; el viejo siempre estuvo al día |
| **4. Cambiar FKs** | Migración `identidad-4-fks` en una transacción por tabla, con `ADD CONSTRAINT ... NOT VALID` y luego `VALIDATE CONSTRAINT` (bloqueo corto): `Pedidos.cliente_id` → `PerfilesCliente`; `Pedidos.empleado_id`/`empleado_preparacion_id` → `Membresias`; `ClientesRestaurantes.cliente_id`/`bloqueado_por`; `CarritoItems.cliente_id`; las cuatro tablas con `cuenta_id` pasan a `NOT NULL` y su FK a `Cuentas`. Como los ids se conservaron **no se reescribe ningún dato**. `IDENTIDAD_UNICA=on` | `down`: vuelve a apuntar las FKs a `Clientes`/`Empleados`; si la bandera estuvo en `on` y hubo altas nuevas, `scripts/revertir-identidad.js` las copia hacia atrás antes |
| **5. Retirar** | Tras un ciclo de versión sin incidentes: `Clientes`/`Empleados` pasan a `_legacy_Clientes`/`_legacy_Empleados` (solo lectura, RLS), se quitan la doble escritura, las columnas `cliente_id` y el código viejo. Un ciclo después se borran las `_legacy_*` y `_MapaIdentidad` | `down` de la fase de renombre: devolver los nombres. **Después del `DROP` solo queda el respaldo**: por eso el `DROP` se hace al final y con aprobación explícita |

### 6.1 Correos e identificaciones repetidos entre ambas tablas

Hoy nada lo impide, así que el informe del paso 0 clasifica cada caso:

| Caso | Resolución |
|---|---|
| Mismo correo **e** identificación en `Clientes` y `Empleados` (misma persona) | **Se fusionan** en una `Cuenta`: perfil con el id del cliente y membresía con el id del empleado |
| Mismo correo, identificación distinta | **Conflicto manual**: no se fusiona automáticamente (podría ser un error de digitación o una persona distinta). El informe lo lista y la migración se detiene hasta resolverlo (corregir la identificación en origen, o separar con un correo nuevo) |
| Misma identificación, correo distinto | **Conflicto manual**: la cuenta conserva un solo correo; se elige cuál y se avisa por ambos |
| Cliente `ELIMINADO-n` (anonimizado) | Cada uno pasa a un `PerfilCliente` **sin cuenta** (`cuenta_id NULL`, estado `eliminado`), sin crear `Cuentas` |
| Consumidor final | `PerfilCliente` técnico sin cuenta (`es_consumidor_final = true`) |
| Empleado sin duplicado | `Cuenta` + `Membresia` (sin perfil de cliente) |
| Cliente sin duplicado | `Cuenta` + `PerfilCliente` |

**Contraseñas en una fusión**: si los dos hashes bcrypt verifican la misma clave no se puede saber sin conocerla; el criterio es **prevalece la contraseña cambiada más recientemente** (`updatedAt`) y la cuenta queda marcada para **forzar restablecer con OTP en el primer ingreso**, con aviso por correo. Se conservan los dos hashes en `datos_origen` solo para el rollback.

**Otros datos de la fusión**: `Cuentas.telefono` y nombres: prevalece el del empleado si el cliente no tiene aceptación legal reciente; en caso contrario el del cliente (el que dio su consentimiento). Foto, huellas, Google y FCM son del cliente (el empleado no los tiene hoy): pasan sin conflicto.

### 6.2 Rollback

- **Hasta el paso 3**: bajar la bandera a `off`; las tablas viejas están completas y vigentes (se escribió en ambas). Las nuevas se pueden vaciar o borrar con los `down`.
- **Paso 4 en adelante**: `down` de `identidad-4-fks` restaura las FKs a `Clientes`/`Empleados` (los ids coinciden). Si ya hubo registros nuevos con `on`, `scripts/revertir-identidad.js` los reconstruye en las tablas viejas desde las nuevas; las cuentas fusionadas se separan usando `datos_origen` de `_MapaIdentidad` (por eso esa tabla se conserva hasta cerrar la fase 5). Una persona **creada ya unificada** (sin fila previa en una de las dos tablas) se materializa en la tabla que corresponda; si tiene perfil **y** membresía con el mismo correo, el script duplica el registro con el correo del empleado sufijado (`+empleado`) y lo reporta, porque las tablas viejas no admiten el mismo correo dos veces.
- **Después del `DROP` de las tablas `_legacy_*`**: solo el respaldo `pg_dump` (por eso el borrado es el último paso y se hace con un ciclo de espera).
- El rollback se **ensaya en una copia** antes de la fase 3 y antes de la 5 (CA-96).

## 7. LOPDP: eliminación, anonimización y "Mis datos"

Hoy `privacidadService.eliminarCuenta` anonimiza el `Cliente` (fila conservada, datos personales reemplazados, `eliminado_en`), borra foto, carrito, afiliaciones, dispositivos FCM e identidades externas, revoca la huella (hook al cambiar la contraseña) y no permite eliminar con pedidos en curso. Con identidad única hay **dos derechos distintos**:

| Operación | Efecto | Condiciones |
|---|---|---|
| **Eliminar mi perfil de cliente** (`DELETE /privacidad/mi-perfil-cliente`) | El perfil queda `eliminado` y **desvinculado**: `cuenta_id = NULL`, sin consentimiento, sin carrito ni afiliaciones. Los pedidos y pagos se conservan **anónimos** (el perfil ya no apunta a ninguna persona). **La cuenta, la foto, Google y las membresías siguen**. Si después vuelve a pedir, se crea un perfil nuevo con consentimiento nuevo | confirmar con contraseña (o Google si `clave_propia = false`); sin pedidos en curso |
| **Eliminar mi cuenta** (`DELETE /privacidad/mi-cuenta`) | Hace lo anterior y además anonimiza la `Cuenta` (identificación `ELIMINADO-n`, correo `eliminado-n@eliminado.invalid`, clave inutilizable, `eliminado_en`), borra foto, huellas, dispositivos e identidades | **sin membresías activas ni invitadas** (hay que retirarlas antes: las revoca un administrador del restaurante o la propia persona renunciando; se avisa a quien la contrató) y sin pedidos en curso |

Puntos a resolver:

- **Datos laborales**: la membresía `retirada` conserva el registro mínimo (cargo, restaurante, fechas, quién atendió qué pedido) por obligación contable y de auditoría; al anonimizar la cuenta, esa fila queda referida a una cuenta anónima. Debe constar en la política de datos (`VERSION_LEGAL` sube).
- **Historial con nombre**: como `Pedidos` apunta al perfil y el nombre vive en `Cuentas`, un pedido solo muestra el nombre mientras el perfil esté vinculado; al desvincularse, la API devuelve "Cliente eliminado" (misma salida que hoy para clientes eliminados).
- **"Mis datos"** (`GET /privacidad/mis-datos`) agrega: `cuenta` (datos personales, proveedores, huellas, dispositivos, foto), `perfil_cliente` (consentimiento, carrito, afiliaciones, pedidos) y `membresias` (restaurante, sucursal, cargo, estado, fechas). Un empleado que no es cliente **por primera vez tiene derecho de acceso y portabilidad** (RF nuevo).
- **Aceptación legal**: la `legal_version` es del perfil de cliente. Para la membresía, la persona acepta las condiciones de uso del panel o la app al aceptar la invitación (a definir con el asesor legal; los textos de `src/legal/documentos.js` deberán incluir el tratamiento de datos del personal).
- **Retención y anonimización diferida**: sin cambios (plazos del texto legal vigente).

## 8. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| **Toma de cuenta entre restaurantes** (un administrador cambia la clave de una cuenta compartida) | RN-60: no fija contraseñas de cuentas existentes; solo clave temporal en altas nuevas, o envía el código de recuperación; datos compartidos solo los edita la persona o el superadmin |
| **Enumeración de correos** al invitar personal | Respuesta idéntica exista o no; invitación con aceptación |
| **Fusión errónea de dos personas distintas** | Solo se fusiona si coinciden correo **e** identificación; el resto es conflicto manual; informe previo y `--simular` |
| **Contraseñas distintas en los duplicados** | Gana la más reciente y se fuerza restablecer con OTP; aviso por correo |
| **Ids de pedidos/pagos rotos** | Ids conservados; conteos y huérfanos verificados en el paso 2; FKs con `NOT VALID` + `VALIDATE` |
| **Apps y panel antiguos fallan** | Compatibilidad aditiva (sección 5), contexto por defecto igual al login actual, token con campos legados; Remote Config exige la versión mínima antes de retirar lo viejo |
| **Token de selección usado para otras rutas** | `scope: "seleccion"` rechazado por el middleware fuera de `/auth/contexto*`, 5 minutos (CA-82) |
| **Escalada por cambio de contexto** | El rol y el alcance se leen de la membresía en cada petición; el token solo dice **qué** contexto pidió, no qué puede hacer |
| **Sesión de personal sobre un dispositivo compartido de cliente** | Vigencia fija desde el login (cambiar de contexto no la renueva), inactividad por contexto (10 min cliente, 15 min personal), biometría y Google nunca abren personal |
| **Push de pedidos al contexto equivocado** | El token FCM es de la cuenta; la app lo registra solo con contexto de cliente y lo borra al cambiar a personal; el backend no envía a cuentas sin perfil activo |
| **Doble escritura con diferencias** | Modo `sombra` con registro de discrepancias; no se pasa a `on` con diferencias abiertas |
| **Consumidor final y `paraIngresar`** | Perfil sin cuenta: no hay credenciales con que ingresar (CA-97) |
| **Pérdida del superadmin** | El script sigue siendo la única vía; prueba de que el último superadmin no se puede retirar por la API (RN-58 se mantiene) |
| **Datos personales en `_MapaIdentidad`** (hashes y filas originales) | RLS, sin acceso desde la API, acceso solo del rol propietario, borrado al cerrar la fase 5 y mención en el registro de tratamiento |

## 9. Reglas y criterios nuevos propuestos

Numeración a continuación de los máximos actuales de `DERCAS.md`: RF-74, RN-58, CA-79.

### Requerimientos funcionales

- **RF-75** Una persona tiene una sola cuenta (correo, identificación, contraseña) con un perfil de cliente opcional y cero o más membresías.
- **RF-76** El ingreso lista los contextos disponibles (pedir comida o trabajar en un restaurante o sucursal) y permite elegir y cambiar de contexto.
- **RF-77** Un administrador invita a una persona con su correo; la membresía se activa cuando la persona acepta.
- **RF-78** La persona elimina su perfil de cliente sin perder la cuenta, o elimina la cuenta completa.
- **RF-79** El personal ve y descarga sus datos ("Mis datos") y puede eliminar su cuenta.
- **RF-80** El superadmin es una membresía de nivel plataforma asignada solo por el servidor.

### Reglas de negocio

- **RN-59** El correo y la identificación son únicos en toda la plataforma (`Cuentas`), no por tabla.
- **RN-60** Un administrador de restaurante no cambia la contraseña ni los datos personales de una cuenta que tenga otras membresías o un perfil de cliente; sobre una cuenta existente solo invita y puede enviar el código de recuperación.
- **RN-61** El rol, el alcance y el estado se leen de la membresía o perfil activo en cada petición; el token solo identifica la cuenta y el contexto elegido.
- **RN-62** Cambiar de contexto no renueva la vigencia de la sesión (fija desde el login).
- **RN-63** El ingreso con huella o Google abre únicamente el contexto de cliente.
- **RN-64** La cuenta con membresías activas o invitadas no se elimina hasta retirarlas; un perfil de cliente sí puede eliminarse y sus pedidos quedan anónimos.
- **RN-65** El consentimiento legal es del perfil de cliente y se pide al crearlo; no se exige a quien solo trabaja.
- **RN-66** Una invitación a un correo ya registrado no revela que existe.

### Criterios de aceptación

| Id | Criterio |
|---|---|
| CA-80 | Una persona con el mismo correo es cliente y empleado con una sola cuenta y una sola contraseña, y puede ingresar a ambos contextos |
| CA-81 | Registrar un correo o identificación ya existentes (como cliente o como personal) se rechaza con un mensaje que no revela de cuál rol |
| CA-82 | Con varias membresías y sin contexto, el login devuelve la lista y un token preliminar que solo sirve para elegir; en cualquier otra ruta responde 401 |
| CA-83 | Cambiar de contexto devuelve un token del nuevo contexto sin pedir contraseña y sin extender la vigencia más allá de `auth_time + ttl`; si ya venció, 401 |
| CA-84 | Con la membresía de la sucursal A activa, no se ven pedidos, productos ni empleados de la B (404) aunque la misma cuenta tenga membresía en B; tras cambiar de contexto, sí |
| CA-85 | Un token de contexto cliente no accede a rutas del personal (403) y uno de personal no accede a las de cliente |
| CA-86 | Retirar o suspender una membresía quita su acceso en la siguiente petición; las demás membresías y el perfil de cliente siguen funcionando |
| CA-87 | La API no crea, modifica ni retira membresías `superadmin`; solo el script del servidor (403 en la API, como RN-58) |
| CA-88 | Invitar a un correo existente responde igual que a uno nuevo; la membresía `invitada` no da acceso hasta aceptarla; el administrador no puede fijar la contraseña de una cuenta compartida |
| CA-89 | Eliminar el perfil de cliente conserva la cuenta y las membresías; los pedidos quedan anónimos y la cuenta puede crear un perfil nuevo con consentimiento nuevo |
| CA-90 | Eliminar la cuenta con membresías activas o pedidos en curso se rechaza; sin ellos, anonimiza la cuenta, el perfil, la foto, huellas, dispositivos e identidades externas |
| CA-91 | "Mis datos" incluye cuenta, perfil de cliente, membresías, dispositivos y proveedores, también para quien solo es personal |
| CA-92 | Cambiar la contraseña revoca las huellas y la sesión de todos los contextos de la cuenta |
| CA-93 | El ingreso con huella o con Google abre solo el contexto cliente; con una cuenta de personal sin perfil de cliente, ofrece crear el perfil con consentimiento |
| CA-94 | La migración en modo `--simular` no escribe; con datos reales conserva los conteos de clientes, empleados y pedidos, mantiene los ids, deja cero huérfanos y lista los conflictos |
| CA-95 | Con `IDENTIDAD_UNICA` en `dual`, `sombra` y `on`, la app y el panel de la versión anterior siguen funcionando (login, pedidos, pagos, panel) con los mismos campos |
| CA-96 | El rollback se ejecutó y verificó sobre una copia con datos fusionados (conteos y pedidos iguales a los previos) |
| CA-97 | El consumidor final no ingresa, no tiene cuenta y los pedidos presenciales sin cliente siguen funcionando (RN-38) |

### Pruebas a escribir

- **Unitarias**: `contextos` de una cuenta (cliente, N membresías, ninguna); `emitirToken` con `ctx`, `auth_time` y vigencia por contexto; `sesionService.vigente` por contexto y por estado (retirada, suspendida, restaurante suspendido, perfil eliminado); políticas nuevas (`cuenta.datos_personales_compartidos`, invitar/retirar); `rutasRoles` con las rutas nuevas; reglas de fusión y de conflictos del informe.
- **Integración** (Vitest + Supertest, base `logrod_test`): login con uno y con varios contextos, selección y cambio; token preliminar rechazado; aislamiento A/B (ampliar `aislamiento.test.js`); invitación y aceptación; eliminación de perfil y de cuenta; "Mis datos"; Google y huella abren solo cliente; superadmin solo por script; contrato OpenAPI al día.
- **Migración**: test con una base sembrada con duplicados de cada tipo (mismo correo/misma identificación/ambos distintos/eliminados/consumidor final), `--simular`, ejecución, doble lectura sin diferencias, cambio de FKs y rollback.
- **Compatibilidad**: pruebas con el cliente "antiguo" (sin `contexto`, usando `user.rol` y el token legado) contra cada valor de la bandera.
- **Panel y app**: selector de contexto, `redirectFor` por contexto, reinicio de estado al cambiar, pantalla nueva en `responsive_layout_test.dart`, `*.spec.ts` de sesión y usuarios.

## 10. Qué NO cambia

- El **catálogo de roles y cargos** (`utils/roles.js`), `rolDeCargo`, `nivelDeCargo`, los grupos de `restrictTo` y el snapshot `rutas-roles.json` para las rutas existentes.
- El **alcance multi-restaurante** (RN-21): `repositories/alcance.js` sigue aplicándose en un solo lugar, una consulta sin alcance falla, lo fuera de alcance responde 404.
- **Pedidos, pagos, mesas, catálogo, Payphone y la máquina de estados** (sección 5.1 de DERCAS): solo cambia el nombre de la FK hacia perfil/membresía; los ids son los mismos.
- **Afiliación por restaurante, bloqueos y consentimiento por restaurante** (RN-26 a RN-28): pasan a colgar de `PerfilesCliente` sin cambio de reglas.
- La **vigencia fija** de la sesión (cliente 20 min, personal 8 h), la inactividad (10/15 min), que cerrar la app cierra la sesión del personal y que el personal no usa huella (RN-41).
- Las **reglas del superadmin**: único por defecto, se asigna solo desde el servidor, la API nunca lo asigna ni lo retira (RN-58).
- La **política de contraseñas**, el OTP (HMAC, 5 intentos) y la respuesta genérica de `forgot-password` (RNF-06).
- El **contrato público** de `/api/v1` para las rutas actuales (solo se agregan campos y rutas).
- El **consumidor final** y los pedidos presenciales sin cliente (RN-38).
- La **arquitectura en capas y SOLID**: ruta → controlador → servicio → repositorio, y solo `dependencias.js` conoce las implementaciones.
- Supabase solo guarda datos; Railway sigue ejecutando el backend.

## 11. Estimación y orden

Personas-día de un desarrollador que conoce el código; rango incluye revisión y correcciones.

| Fase | Contenido | Estimación |
|---|---|---|
| **F0** Decisiones y respaldo | cerrar RN-60 a RN-66 con la dueña y el asesor legal; informe de duplicados; ensayo en copia | 2-3 d |
| **F1** Backend: modelo y doble escritura | migración 1, modelos, repositorios, bandera `IDENTIDAD_UNICA`, scripts de copia y reversa | 8-10 d |
| **F2** Backend: sesión, contextos y RBAC | token con `ctx`, `/auth/contexto*`, `sesionService`, middleware, políticas, invitaciones, social y biometría por cuenta, superadmin | 8-10 d |
| **F3** Backend: privacidad y contrato | eliminación de perfil y de cuenta, "Mis datos", OpenAPI, textos legales (`VERSION_LEGAL`) | 4-5 d |
| **F4** Migración de datos | copia, modo sombra, cambio de FKs, rollback ensayado | 4-6 d |
| **F5** App Flutter | sesión, selector y cambio de contexto, auth/biometría/Google, perfil y privacidad, reinicio de estado | 7-9 d |
| **F6** Panel Angular | sesión, selector, usuarios como membresías e invitaciones, perfil con LOPDP | 5-6 d |
| **F7** Pruebas y cierre | integración, compatibilidad, migración, aceptación CA-80 a CA-97, retiro de lo legado | 6-8 d |
| **Total** | | **44-57 d**, aprox. 9 a 11 semanas con una persona; 6 a 7 si app y panel van en paralelo con el backend |

Orden: F0 → F1 → F2 (el panel y la app pueden empezar contra F2 en cuanto exista `/auth/contexto`) → F3 → F4 (con F5 y F6 en paralelo) → F7. `design`/`ux-ui` intervienen en el selector de contexto y en la eliminación por separado (perfil frente a cuenta) antes de F5 y F6. El **backend va primero** y avisa del contrato; los repos se commitean por separado, un commit por tarea en cada repo afectado.
