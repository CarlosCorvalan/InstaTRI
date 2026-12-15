-- Inicio de floración = 50 GDU antes del GDU de floración (gdu_objetivo = 50% de flor de la hembra).
-- Se agregan flor_ini_est / flor_ini_min / flor_ini_max al final de tri_proyeccion (mismo cálculo que flor_est).
create or replace view public.tri_proyeccion with (security_invoker = on) as
 WITH sem AS (
         SELECT p.id AS proyecto_id, p.proyecto, p.campo_id, c_1.nombre AS campo, p.grower,
            p.gdu_objetivo AS gdu_flor, p.gdu_total_cosecha AS gdu_total,
            p.fecha_flor_est AS flor_plan, p.fecha_cosecha_est AS cosecha_plan, p.fecha_siembra_plan,
            min(e.fecha) FILTER (WHERE et.nombre = 'Siembra Hembra'::text) AS siembra_real
           FROM tri_proyectos p
             JOIN tri_campos c_1 ON c_1.id = p.campo_id
             LEFT JOIN tri_evidencias e ON e.proyecto_id = p.id
             LEFT JOIN tri_etapas et ON et.id = e.etapa_id
          WHERE p.gdu_total_cosecha IS NOT NULL AND p.gdu_objetivo IS NOT NULL
          GROUP BY p.id, c_1.nombre
        ), b AS (
         SELECT s.proyecto_id, s.proyecto, s.campo_id, s.campo, s.grower, s.gdu_flor, s.gdu_total,
            s.flor_plan, s.cosecha_plan, s.fecha_siembra_plan, s.siembra_real,
            COALESCE(s.siembra_real, s.fecha_siembra_plan) AS siembra,
            s.siembra_real IS NOT NULL AS sembrado, ce.estacion, ce.km
           FROM sem s
             LEFT JOIN tri_campo_estacion ce ON ce.campo_id = s.campo_id
          WHERE COALESCE(s.siembra_real, s.fecha_siembra_plan) IS NOT NULL
        ), rl AS (
         SELECT b.proyecto_id, COALESCE(sum(cd.gdu_dia), 0::numeric) AS gdu_real, max(cd.fecha) AS ultimo_dia
           FROM b
             LEFT JOIN tri_clima_diario cd ON cd.campo_id = b.campo_id AND b.sembrado AND cd.fecha >= b.siembra AND cd.fecha <= CURRENT_DATE
          GROUP BY b.proyecto_id
        ), base AS (
         SELECT b.proyecto_id, b.proyecto, b.campo_id, b.campo, b.grower, b.gdu_flor, b.gdu_total,
            b.flor_plan, b.cosecha_plan, b.fecha_siembra_plan, b.siembra_real, b.siembra, b.sembrado,
            b.estacion, b.km, rl.gdu_real, rl.ultimo_dia,
                CASE WHEN b.sembrado THEN COALESCE(rl.ultimo_dia, b.siembra) ELSE b.siembra END AS desde,
                CASE WHEN b.sembrado AND rl.ultimo_dia IS NOT NULL THEN rl.ultimo_dia ELSE b.siembra - 1 END AS hasta_contado,
                CASE WHEN b.sembrado THEN rl.gdu_real ELSE 0::numeric END AS gdu_base
           FROM b
             JOIN rl USING (proyecto_id)
        ), yrs AS (
         SELECT generate_series(2022, 2025) AS y
        ), flujo AS (
         SELECT bs_1.proyecto_id, y.y, h.fecha, bs_1.gdu_flor, bs_1.gdu_total,
            bs_1.gdu_base + sum(h.gdu_dia) OVER (PARTITION BY bs_1.proyecto_id, y.y ORDER BY h.fecha) AS acum
           FROM base bs_1
             CROSS JOIN yrs y
             JOIN tri_clima_hist h ON h.estacion = bs_1.estacion AND h.fecha > (bs_1.hasta_contado + make_interval(years => y.y - 2026))::date AND h.fecha <= ((bs_1.hasta_contado + make_interval(years => y.y - 2026))::date + 320)
        ), fechas AS (
         SELECT flujo.proyecto_id, flujo.y,
            (min(flujo.fecha) FILTER (WHERE flujo.acum >= flujo.gdu_flor) + make_interval(years => 2026 - flujo.y))::date AS flor,
            (min(flujo.fecha) FILTER (WHERE flujo.acum >= flujo.gdu_total::numeric) + make_interval(years => 2026 - flujo.y))::date AS cosecha,
            (min(flujo.fecha) FILTER (WHERE flujo.acum >= flujo.gdu_flor - 50) + make_interval(years => 2026 - flujo.y))::date AS flor_ini
           FROM flujo
          GROUP BY flujo.proyecto_id, flujo.y
        ), agg AS (
         SELECT fechas.proyecto_id, count(fechas.flor) AS campanias,
            min(fechas.flor) AS flor_min, max(fechas.flor) AS flor_max,
            '1970-01-01'::date + floor(percentile_cont(0.5::double precision) WITHIN GROUP (ORDER BY ((EXTRACT(epoch FROM fechas.flor::timestamp without time zone) / 86400::numeric)::double precision)) + 0.5::double precision)::integer AS flor_est,
            min(fechas.cosecha) AS cosecha_min, max(fechas.cosecha) AS cosecha_max,
            '1970-01-01'::date + floor(percentile_cont(0.5::double precision) WITHIN GROUP (ORDER BY ((EXTRACT(epoch FROM fechas.cosecha::timestamp without time zone) / 86400::numeric)::double precision)) + 0.5::double precision)::integer AS cosecha_est,
            min(fechas.flor_ini) AS flor_ini_min, max(fechas.flor_ini) AS flor_ini_max,
            '1970-01-01'::date + floor(percentile_cont(0.5::double precision) WITHIN GROUP (ORDER BY ((EXTRACT(epoch FROM fechas.flor_ini::timestamp without time zone) / 86400::numeric)::double precision)) + 0.5::double precision)::integer AS flor_ini_est
           FROM fechas
          GROUP BY fechas.proyecto_id
        ), comp AS (
         SELECT bs_1.proyecto_id, avg(x.s) AS gdu_hist
           FROM base bs_1
             CROSS JOIN yrs y
             CROSS JOIN LATERAL ( SELECT sum(h.gdu_dia) AS s
                   FROM tri_clima_hist h
                  WHERE h.estacion = bs_1.estacion AND h.fecha >= (bs_1.siembra + make_interval(years => y.y - 2026))::date AND h.fecha <= (bs_1.desde + make_interval(years => y.y - 2026))::date) x
          WHERE bs_1.sembrado AND bs_1.ultimo_dia IS NOT NULL
          GROUP BY bs_1.proyecto_id
        )
 SELECT bs.proyecto_id, bs.proyecto, bs.campo, bs.grower, bs.estacion, bs.km, bs.siembra,
        CASE WHEN bs.sembrado THEN 'real'::text ELSE 'plan'::text END AS origen_siembra,
    bs.gdu_flor, bs.gdu_total,
        CASE WHEN bs.sembrado THEN round(bs.gdu_real) ELSE NULL::numeric END AS gdu_real,
        CASE WHEN bs.sembrado THEN round(c.gdu_hist) ELSE NULL::numeric END AS gdu_hist_misma_fecha,
        CASE WHEN bs.sembrado THEN round(bs.gdu_real - c.gdu_hist) ELSE NULL::numeric END AS dif_gdu,
    bs.ultimo_dia AS ultimo_dia_clima,
    bs.flor_plan, a.flor_est, a.flor_min, a.flor_max, a.flor_est - bs.flor_plan AS dif_flor_dias,
    bs.cosecha_plan, a.cosecha_est, a.cosecha_min, a.cosecha_max, a.cosecha_est - bs.cosecha_plan AS dif_cosecha_dias,
    a.campanias,
    -- Si el lote ya pasó los GDU de inicio (con clima real), el inicio es el día real en que los alcanzó.
    COALESCE(ir.fecha, a.flor_ini_est) AS flor_ini_est,
    COALESCE(ir.fecha, a.flor_ini_min) AS flor_ini_min,
    COALESCE(ir.fecha, a.flor_ini_max) AS flor_ini_max
   FROM base bs
     LEFT JOIN agg a ON a.proyecto_id = bs.proyecto_id
     LEFT JOIN comp c ON c.proyecto_id = bs.proyecto_id
     LEFT JOIN LATERAL ( SELECT min(z.fecha) AS fecha
           FROM ( SELECT cd.fecha, sum(cd.gdu_dia) OVER (ORDER BY cd.fecha) AS acum
                   FROM tri_clima_diario cd
                  WHERE bs.sembrado AND cd.campo_id = bs.campo_id AND cd.fecha >= bs.siembra AND cd.fecha <= CURRENT_DATE) z
          WHERE z.acum >= bs.gdu_flor - 50) ir ON true
  ORDER BY bs.proyecto;
