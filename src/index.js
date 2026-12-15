import app from './app.js';
import { config } from './config/env.js';
import { iniciarTareasProgramadas } from './tareasProgramadas.js';

app.listen(config.port, () => {
  console.log(`Servidor ejecutándose en http://localhost:${config.port}`);
  console.log(`Entorno: ${config.nodeEnv}`);
  iniciarTareasProgramadas();
});
