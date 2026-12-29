import app from './app.js';
import { config } from './config/env.js';
import { verificadorAppCheck } from './dependencias.js';
import { iniciarTareasProgramadas } from './tareasProgramadas.js';

app.listen(config.port, () => {
  console.log(`Servidor ejecutándose en http://localhost:${config.port}`);
  console.log(`Entorno: ${config.nodeEnv}`);
  if (config.appCheckModo !== 'off' && !verificadorAppCheck.configurado()) {
    console.warn('[AppCheck] Falta FIREBASE_SERVICE_ACCOUNT: App Check queda desactivado');
  } else {
    console.log(`App Check: ${config.appCheckModo}`);
  }
  iniciarTareasProgramadas();
});
