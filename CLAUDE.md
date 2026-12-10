# Instrucciones para Claude

Tres apps de producción de semilla de maíz (Parent Seed), mismo proyecto Supabase
"Manejo Agronomico" (`aljgksevggwtfndqxoiy`), publicadas en GitHub Pages:
**LM-MAIZ** (líneas LM: app de campo, dashboard, admin), **InstaTRI** (ensayos TRI: evidencias,
GDU, mapa), **Plano-siembra-LM** (plano de siembra). Comparten la sesión de login (mismo dominio).

## Forma de trabajar
- Responder en español rioplatense, corto y directo. El usuario trabaja desde el celular.
- Cambios de código: commit en la rama de trabajo → PR → **mergear sin consultar** y avisar.
- **Los repos son públicos**: nunca subir secretos, nombres de líneas, productores ni datos de ensayos.
- Antes de tocar permisos o seguridad leer `SEGURIDAD.md` (en LM-MAIZ).

## Archivos que pasa el usuario
- PDF, Word, PowerPoint: convertir con `markitdown` (lo instala el hook de `.claude/`).
- Excel: primero listar hojas y columnas; leer solo lo necesario.
- Para editar un .xlsx con gráficos, tablas dinámicas o comentarios: modificar el XML de la hoja,
  no guardar con openpyxl (los rompe). Respetar el formato de cada columna (fecha corta = numFmt 14).

## Dónde está cada dato
- **Líneas** (privadas, solo operarios; nunca copiarlas a los repos):
  - TRI (híbrido, parentales H/M, campo, grower): `ref_lineas_tri`.
  - LM: `ref_lineas_lm` (`matid` null = línea del proyecto). Las columnas de línea de `lm_proyectos`,
    `lm_familias_planificadas` y `lm_mapa_parcelas` quedan vacías: un trigger pasa la línea a `ref_lineas_lm`.
  - Qué líneas LM son parentales de qué piloto TRI: vista `ref_cruce_lineas_lm_tri`.
  - El usuario las consulta en el celular con `LM-MAIZ/lineas.html` (PWA, login de operario, copia offline).
- **Stock de agroquímicos** (app de manejo agronómico): `chemicals`, `movements` (salida = aplicación,
  `consumo` = dosis × ha, productos de una mezcla con el mismo `grupo_id`), stock en `v_emergencia`.
- **Clima/GDU TRI**: `tri_clima_diario` (script `clima-diario.js`, completa días faltantes),
  vistas `tri_gdu_acumulado`, `tri_split_real`, `tri_proyeccion`. Lotes: `tri_lotes`.
- **Calidad TRI** (inspecciones de Power BI): `tri_calidad` + `tri_calidad_cargas`, se sube el Excel desde
  InstaTRI → Calidad (cada carga reemplaza todo). Detalle en `InstaTRI/supabase/CALIDAD.md`.
- **Densidad TRI** (visitas de densidad de Cropwise): `tri_densidad`, una fila por proyecto y fecha de muestreo
  (pl/ha de H, M1 y M2 + recuentos por punto). Se carga por SQL desde el CSV; se ve en InstaTRI → Resumen y en la ficha.
  Detalle en `InstaTRI/supabase/DENSIDAD.md`.
- **LM campo**: descartes `lm_descartes_familia`, validaciones `lm_validacion_fenotipica`, trackeo `lm_trackeo`
  (`superficie_lote_ha` se calcula del polígono; la superficie que trae el export va en `superficie_declarada_ha`),
  aplicaciones de protocolo `lm_aplicaciones_protocolo`.
- **Alertas TRI** (notificación al celular, web push): función `alertas-tri`, resumen 8 am (pg_cron `alertas-tri-8am`)
  + aviso al subir calidad con rojos nuevos (panojas con polen o aislamiento). Suscripciones `tri_push_subs`.
  Detalle en `InstaTRI/supabase/ALERTAS.md`.
- **NDVI TRI** (Sentinel-2 vía Copernicus): tabla `tri_ndvi`, función `ndvi-tri`. **Deshabilitado por ahora**
  (pestaña Satélite oculta, `SATELITE_ON = false`, pg_cron `ndvi-tri-diario` pausado). Detalle en `InstaTRI/supabase/NDVI.md`.

## Criterios acordados
- **GDU**: se cuenta desde el día de siembra de la hembra (incluido). Split real = GDU de
  [siembra H, siembra M). Detalle en `InstaTRI/supabase/CRITERIO_GDU.md`.
- **Fecha de siembra real** = primera siembra del lote (si el split es negativo, la del M1).
- **Sublotes** (ej. ITR034-A / ITR034-B): cada uno con sus fechas y su polígono (`tri_lotes.proyecto` = "ITR034-A").
- **Protección de cultivos (LM)**: un registro por producto con `dosis` + `unidad`; los de una misma
  mezcla comparten `aplicacion_id` y se muestran como una sola fila.
- **Lluvias (LM)**: una fila por proyecto sembrado a esa fecha, mismo valor para todos; si hay dos el
  mismo día en un proyecto, dejar una con el promedio. Responsable = quien carga.
- **Polinización LM**: controlada con bolsas, planta por planta. Familia = MATID; cada surco = 25 plantas
  (1 fila de `lm_familias_planificadas` = 1 surco/sobre). Polinizadas = total de la familia, no por día.
- **Descartes LM en 2da fecha**: una familia descartada en 1ra se descarta también en 2da, con comentario
  "Descartada por [motivo] en 1ra fecha".
- **Protocolo herbicida LM**: dosis On Duty 114 y Glifosato (Touchdown) 3, en 1ra y 2da. No descontar stock salvo que se pida.
- **Colector InstaTRI sin señal**: copia local + cola de cambios en IndexedDB, se sube solo al volver la señal.
  Detalle en `InstaTRI/SIN_SENAL.md`.
- Fungicidas: usar solo productos con el cultivo en el marbete (Miravis Duo NO tiene maíz).

## Diseño
- **LM** = verde (`#1f5c33` / `#2e7d46`). **InstaTRI** = azul acero (`#1C4666` / `#2F6FA0`); los verdes con
  significado (serie Hembra, calificaciones, "Al día", fenología, growers) quedan verdes. Subtítulo: "Maíz - Pilotos TRI".
- **Portada** (pantalla de login) en `index.html` y `dashboard.html` de las dos apps: clases `.pt-*`, ilustración SVG
  inline, mismos ids del login. Cada cambio en InstaTRI sube `CACHE_NAME` en `sw.js`.

## Pendientes conocidos
- Polígono faltante en InstaTRI: ITR034-A.
- Densidad TRI: falta la 2da fecha; Santa Lucía (ITR020, ITR030) con datos raros, no cargada.
- Trackeo LM 26/27 cargado sin polígono (el export no trae geometría): pedir KML/shape.
- Miravis Duo: el usuario va a corroborar stock antes de darlo de alta.
