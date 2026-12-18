# Suspensión automática por membresía vencida

Un restaurante `activo` cuyo `membresia_vence_en` es anterior a **hoy − `MEMBRESIA_DIAS_GRACIA`** (0 a 30, por defecto 3; fecha de America/Guayaquil) pasa a `suspendido` con `motivo_suspension = 'Membresía vencida'`, `suspendido_en = ahora` y `suspension_origen = 'membresia'`. Sin fecha de vencimiento nunca se suspende. Es un `UPDATE ... WHERE estado = 'activo' ... RETURNING id` atómico y se avisa el cambio al catálogo (`avisos.restaurante`).

**Reactivación**: renovar (`POST /restaurantes/:id/membresia/renovar`) o cambiar `membresia_vence_en` (`PUT /restaurantes/:id`) a una fecha igual o posterior a hoy reactiva solo si `suspension_origen = 'membresia'`; borra motivo, `suspendido_en` y origen. Una suspensión `manual` nunca se levanta sola. Suspender a mano fija `manual`; reactivar a mano lo deja en null.

## Disparos

1. **Interno**: `src/tareasProgramadas.js` revisa al arrancar y cada hora.
2. **Externo**: `POST /api/v1/tareas/membresias` con `x-cron-secret: <CRON_SECRET>` (mismas respuestas que `pedidos-demorados`: 503 `cron_no_configurado`, 401, 200 `{"success":true,"data":{"suspendidos":n}}`).

## Supabase: pg_cron + pg_net (diario)

Reutiliza el secreto del Vault de `docs/pedidos-demorados.md` (`cron_secret_saborhub`; si no existe, crearlo con el mismo valor que `CRON_SECRET`). Llama solo si hay algún restaurante por suspender (el umbral de 3 días debe coincidir con `MEMBRESIA_DIAS_GRACIA`). No se ejecuta desde este repositorio: copiarlo al editor SQL de Supabase.

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Una vez al día a las 06:00 UTC (01:00 en Ecuador)
select cron.schedule(
  'saborhub-membresias',
  '0 6 * * *',
  $$
  select net.http_post(
    url := 'https://restaurantespambackend-production.up.railway.app/api/v1/tareas/membresias',
    headers := jsonb_build_object(
      'x-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret_saborhub')
    ),
    timeout_milliseconds := 30000
  )
  where exists (
    select 1 from "Restaurantes"
     where estado = 'activo'
       and membresia_vence_en is not null
       and membresia_vence_en < (now() at time zone 'America/Guayaquil')::date - 3
  );
  $$
);

-- Para quitarlo:
-- select cron.unschedule('saborhub-membresias');
```
