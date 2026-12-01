/**
 * Verifica los tokens de ID de Firebase Authentication con los que la app
 * entra con Google o Apple (RN-32): firma, proyecto, emisor, vencimiento y
 * que no esté revocado (`verifyIdToken(token, true)`).
 *
 * Contrato que usa socialService:
 * - `configurado()`: true si hay credenciales de Firebase.
 * - `verificar(idToken)` → las afirmaciones del token decodificado
 *   (`uid`, `email`, `email_verified`, `name`, `auth_time`, `firebase`...).
 *   Lanza si el token no es válido; socialService lo convierte en 401.
 */
export const crearVerificadorIdentidad = ({ firebase }) => {
  let auth = null;

  const obtenerAuth = async () => {
    if (auth) return auth;
    const { getAuth } = await import('firebase-admin/auth');
    auth = getAuth(await firebase.app());
    return auth;
  };

  return {
    configurado: () => firebase.configurado(),
    verificar: async (idToken) => (await obtenerAuth()).verifyIdToken(idToken, true)
  };
};
