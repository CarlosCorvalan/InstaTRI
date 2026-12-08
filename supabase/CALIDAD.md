# Calidad de lotes TRI

- **Origen**: reporte de Power BI "Field Quality Inspections" (dataset en la nube). Se exporta la tabla de
  visitas a **Excel (.xlsx)** y se sube desde el dashboard → pestaña **Calidad** → *Subir Excel*.
- **Lectura del Excel** (en el navegador, ExcelJS 4.4.0 con SRI): toma la hoja con más filas que tenga una
  columna `Proyecto` en sus 15 primeras filas; guarda cada fila completa. `Proyecto` se normaliza a `ITR001`,
  `ITR034-A`; si hay una columna que empieza con `Fecha` se usa como fecha de visita.
- **Cada carga reemplaza todo** (el Excel trae la campaña entera). Función `public.tri_calidad_subir`
  (security definer; logueados menos invitado).
- **Tablas**: `tri_calidad_cargas` (fecha y hora, archivo, filas, columnas, quién) y `tri_calidad`
  (proyecto, fecha, `datos` jsonb). Lectura: logueados menos invitado. Migración en `supabase/migrations/`.
- **Pantalla**: última actualización con fecha y hora, filtros por campo, grower y proyecto (de `tri_proyectos`),
  tarjeta por proyecto con la última visita (semáforo según columnas Calif/Color/Rdo: verde, amarillo, rojo)
  y tabla de todas las visitas al abrirla.

## Plan acordado (pantallas del Power BI → pestaña Calidad)
- Origen de datos: export diario de **Cropwise** (datos crudos de las visitas). A futuro: bajada automática por
  API de Cropwise (credencial pedida a IT, iría en los secretos de Supabase).
- Encabezado (Portada): totales, inspeccionados, finalizados, % inspeccionado, última inspección, rojos 7 días,
  anillo de riesgo FRA.
- Avance: estado por etapa y **por grower** (no por zona).
- Visitas: tabla de visitas por proyecto. Detalle: semáforos + curva de coincidencia (estigmas, M1, M2, despanoje).
- Alarmas: rojos/amarillos de panojas con polen, FT con polen y aislamiento (hoy / 7 días / campaña).
- FRA: componentes y FRA final por proyecto. Las reglas y la matriz FRA van en Supabase, **no en el repo**.
- No se usan: Inicio (carátula) ni filtros por zona/supervisor.
