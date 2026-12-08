# Índices satelitales (Sentinel-2)

> **Deshabilitado por ahora** (dic-2026): pestaña Satélite y bloque NDVI de la ficha ocultos (`SATELITE_ON = false`
> en `dashboard.html`) y job de pg_cron `ndvi-tri-diario` pausado (`cron.alter_job(1, active := false)`).
> Datos y función siguen en Supabase. Para volver: `SATELITE_ON = true`, sacar el `hidden` del botón y
> `select cron.alter_job(1, active := true);`.

- **Fuente**: Copernicus Data Space (Sentinel Hub Statistical / Process API), Sentinel-2 L2A.
- **Índices**: NDVI = vigor (B08/B04, 10 m), NDRE = clorofila/nitrógeno (B8A/B05, 20 m),
  NDMI = agua en la hoja (B8A/B11, 20 m).
- **Credenciales**: secretos `SH_CLIENT_ID` / `SH_CLIENT_SECRET` de las Edge Functions del proyecto
  Supabase (OAuth client "InstaTRI", sin vencimiento). Nunca en el repo.
- **Función** `ndvi-tri` (código en `supabase/functions/ndvi-tri/`):
  - `{"accion":"actualizar"}` guarda en `tri_ndvi` los tres índices por lote (`tri_lotes.geom`) desde la
    siembra (`tri_proyeccion.siembra`), o desde 10 días antes del último dato. Opcional `proyecto`, `desde`.
  - Los números se calculan **sin los 10 m del borde** (buffer −10 m: cabecera, camino, alambrado);
    si el lote queda muy chico se usa entero.
  - `{"accion":"imagen","proyecto":"ITR001","fecha":"2026-11-28","indice":"ndvi|ndre|ndmi"}` devuelve el PNG
    del lote (nubes en gris). Con `"formato":"base64"` devuelve JSON `{png, bbox, lotes}`; `res` = m por píxel
    de salida (2 a 20; la pestaña Satélite usa 10 = una celda por píxel real).
  - Acceso: operarios activos (JWT, no invitado) o la corrida automática (header `x-ndvi-token`,
    valor en Vault `ndvi_cron_token`, validado con `public.ndvi_token_ok`, solo `service_role`).
- **Corrida automática**: `pg_cron` job `ndvi-tri-diario`, 10:40 UTC (07:40 ART), vía `pg_net`.
- **Tabla** `tri_ndvi` (proyecto, fecha): media, p10, p50, p90 de cada índice y `pct_valido` (% del lote
  visible: solo píxeles SCL 4 vegetación y 5 suelo; nubes y sombras afuera). El dashboard muestra fechas
  con `pct_valido >= 60`. Lectura: authenticated sin invitado.
- **Dashboard**:
  - Pestaña **Satélite** (`dashboard.html#satelite`): por lote y fecha, NDVI/NDRE/NDMI con mapa de celdas,
    promedio vs lotes sembrados la misma semana (±7 días, a la misma edad ±4 días), uniformidad (p10–p90),
    tendencia, cuándo mirar cada índice, qué hacer, curva por días desde la siembra y ranking de lotes.
  - Ficha del lote → "NDVI satelital" (curva y mapa NDVI).
