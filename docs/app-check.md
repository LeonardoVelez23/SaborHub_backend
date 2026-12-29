# Firebase App Check (RNF-24, RN-36)

Comprueba que las peticiones a las rutas exclusivas de la app vienen de la app original, instalada desde Google Play. No es un WAF ni sustituye al login ni a los límites de peticiones.

**Rutas:** `POST /clientes` (salvo el personal con sesión), `/auth/social*`, `/auth/biometrico*`, `POST /pagos/payphone/preparar` y `/dispositivos`. El login, la recuperación de contraseña y el panel web no cambian.

**Modos** (`APP_CHECK_MODO`): `off` (por defecto), `monitor` (registra `[AppCheck]` y deja pasar) y `exigir` (401 con `codigo: app_check`).

## Activación, en este orden

1. Firebase → App Check → Apps → Android `app.saborhub.com`: registrar **Play Integrity**, con las huellas SHA-256 de Play App Signing y de la clave de subida.
2. Google Play Console → Integridad de la app: vincular el proyecto de Google Cloud `saborhub-74a63`.
3. Desplegar este backend y poner `APP_CHECK_MODO=monitor` en Railway.
4. Publicar una versión de la app que envíe el token.
5. Revisar los registros `[AppCheck]`. Cuando las versiones en uso envíen un token válido, exigir la actualización mínima con Remote Config y pasar a `exigir`.

**No pasar a `exigir` antes:** las versiones anteriores no envían el token; no podrían registrarse, entrar con Google o huella ni pagar con tarjeta, y además cerrarían la sesión ante el 401.

**Vuelta atrás:** `APP_CHECK_MODO=monitor` u `off` en Railway.

**Desarrollo:** la app en depuración imprime un token de depuración en el log de Android; se registra en Firebase → App Check → Administrar tokens de depuración. No se guarda en el repositorio.
