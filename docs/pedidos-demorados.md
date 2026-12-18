# Aviso de pedidos demorados (RF-102, RN-86, RN-87)

Si un pedido sigue en estado `solicitado` más de `PEDIDO_DEMORA_MINUTOS` (1 a 60, por defecto 5) sin que el personal lo confirme, se envía **una** push al personal de gestión de esa sucursal (admin de sucursal, cajero y empleado; no cocineros, meseros, admin de restaurante ni superadmin) y **una** al cliente, si el pedido tiene cliente.

Cuenta desde la creación del pedido; si es programado, desde `hora_retiro - 30 min` (lo que sea más tarde). El pedido se marca con `Pedidos.aviso_demora_en` mediante un `UPDATE ... WHERE aviso_demora_en IS NULL RETURNING`, así dos ejecuciones simultáneas no avisan dos veces. Sin Firebase configurado no se marca nada.

## Dos disparos

Railway está en Serverless: el proceso se apaga sin tráfico, así que hay dos disparos (ambos ejecutan el mismo `pedidoDemoradoService.revisar()`):

1. **Interno**: al arrancar el servidor (`src/index.js`) un `setInterval` revisa cada 60 s. No corre en los tests ni al importar `app.js`.
2. **Externo**: `POST /api/v1/tareas/pedidos-demorados` con la cabecera `x-cron-secret: <CRON_SECRET>`.
   - Sin `CRON_SECRET` en el servidor: 503 `{"success":false,"codigo":"cron_no_configurado"}`.
   - Secreto ausente o incorrecto: 401.
   - Correcto: 200 `{"success":true,"data":{"avisados":n}}`.

Variables: `PEDIDO_DEMORA_MINUTOS` y `CRON_SECRET` (ver `.env.example`). Generar el secreto con `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

## Supabase: pg_cron + pg_net

Cada minuto llama al endpoint **solo si existe algún pedido demorado**, para no despertar Railway sin necesidad. El umbral del SQL (5 min) debe coincidir con `PEDIDO_DEMORA_MINUTOS`; la regla fina (pedidos programados) la aplica el backend. No se ejecuta desde este repositorio: copiarlo al editor SQL de Supabase.

```sql
-- 1. Extensiones (Database > Extensions)
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 2. Secreto en Vault (el mismo valor que CRON_SECRET en Railway)
select vault.create_secret('<CRON_SECRET>', 'cron_secret_saborhub');

-- 3. Trabajo cada minuto
select cron.schedule(
  'saborhub-pedidos-demorados',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://restaurantespambackend-production.up.railway.app/api/v1/tareas/pedidos-demorados',
    headers := jsonb_build_object(
      'x-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret_saborhub')
    ),
    timeout_milliseconds := 30000
  )
  where exists (
    select 1 from "Pedidos"
     where estado = 'solicitado'
       and aviso_demora_en is null
       and "createdAt" <= now() - interval '5 minutes'
       and (hora_retiro is null or hora_retiro <= now() + interval '25 minutes')
  );
  $$
);

-- Para quitarlo:
-- select cron.unschedule('saborhub-pedidos-demorados');
```

El `exists` replica la regla (RN-86) con 5 minutos: un pedido programado solo cuenta desde `hora_retiro − 30 min`, así que la condición `hora_retiro <= now() + 25 min` equivale a «la referencia más 5 minutos ya pasó». Si cambias `PEDIDO_DEMORA_MINUTOS`, ajusta los dos intervalos (N y 30 − N). La llamada es idempotente.
