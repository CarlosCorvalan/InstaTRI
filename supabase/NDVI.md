# NDVI satelital (Sentinel-2)

- **Fuente**: Copernicus Data Space (Sentinel Hub Statistical / Process API), Sentinel-2 L2A, 10 m.
- **Credenciales**: secretos `SH_CLIENT_ID` / `SH_CLIENT_SECRET` de las Edge Functions del proyecto
  Supabase (OAuth client "InstaTRI", sin vencimiento). Nunca en el repo.
- **Función** `ndvi-tri` (código en `supabase/functions/ndvi-tri/`):
  - `{"accion":"actualizar"}` guarda en `tri_ndvi` el NDVI por lote (`tri_lotes.geom`) desde la siembra
    (`tri_proyeccion.siembra`), o desde 10 días antes del último dato. Opcional `proyecto`, `desde`.
  - `{"accion":"imagen","proyecto":"ITR001","fecha":"2026-11-28"}` devuelve el PNG del NDVI del lote.
  - Acceso: operarios activos (JWT, no invitado) o la corrida automática (header `x-ndvi-token`,
    valor en Vault `ndvi_cron_token`, validado con `public.ndvi_token_ok`, solo `service_role`).
- **Corrida automática**: `pg_cron` job `ndvi-tri-diario`, 10:40 UTC (07:40 ART), vía `pg_net`.
- **Tabla** `tri_ndvi` (proyecto, fecha): media, p10, p50, p90 y `pct_valido` (% del lote visible:
  solo píxeles SCL 4 vegetación y 5 suelo; nubes y sombras afuera). El dashboard muestra fechas con
  `pct_valido >= 60`. Lectura: authenticated sin invitado.
- **Dashboard**: ficha del lote → "NDVI satelital" (curva media con franja p10–p90 y mapa por fecha).
