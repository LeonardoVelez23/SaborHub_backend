/**
 * Verifica los tokens de Firebase App Check (RNF-24): prueban que la petición
 * viene de la app original (Play Integrity en Android).
 *
 * Contrato que usa el middleware `crearExigirAppCheck`:
 * - `configurado()`: true si hay credenciales de Firebase.
 * - `verificar(token)`: lanza si el token no es válido, venció o es de otro
 *   proyecto.
 */
export const crearVerificadorAppCheck = ({ firebase }) => {
  let appCheck = null;

  const obtener = async () => {
    if (appCheck) return appCheck;
    const { getAppCheck } = await import('firebase-admin/app-check');
    appCheck = getAppCheck(await firebase.app());
    return appCheck;
  };

  return {
    configurado: () => firebase.configurado(),
    verificar: async (token) => (await obtener()).verifyToken(token)
  };
};
