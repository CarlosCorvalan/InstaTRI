# Calidad de lotes TRI

- **Origen**: Cropwise → *Monitoring consolidate report* (CSV o XLSX). Se sube desde el dashboard →
  pestaña **Calidad** → *Subir archivo*. Lote = columna `Field` (o `Proyecto`), fecha = `Created At` (dd/mm/aaaa).
  El CSV de Cropwise viene en Latin-1: se detecta solo. XLSX con ExcelJS 4.4.0 (SRI).
- **Cálculos en el navegador** con las mismas reglas que el Power BI de Field Quality: coincidencia
  (estigmas − polen M1+M2), panojas con polen, FT con polen, aislamiento (si hay datos) y color del día.
  Umbrales según `tri_proyectos.trait_macho` (vacío = sin trait). Labor = código de *Zona de labor*.
- **Machos: 50 plantas cada uno por punto de muestreo** (`Sample Points`; 3 puntos = 150 plantas).
  M1 % = M1 con polen / (50 × puntos), M2 % igual,
  **polen total = M1 % + M2 %**. No se usan el "Total Plantas" ni el "Polen Total" de Cropwise. Aislamiento: columnas
  "Aislamento - N - Distancia/Activo" (vale la distancia mínima; Activo 100 = sí). Visita sin zona de labor:
  Avanzada si trae datos de Avanzada.
- **Avance → listado de lotes**: tres tablas (En inspección con última visita, etapa y color del día; Finalizados;
  Sin inspección). Cada fila abre el Detalle del proyecto.
- **Avanzada**: en Visitas y Detalle una columna con las plantas por estado (Asomando · 1H · 2H · 3H · 4H+ · cm estigma),
  celda neutra (sin calificación); en el Excel, 6 columnas bajo "Avanzada (plantas)".
- **Solo calidad**: las visitas sin datos de calidad (por ejemplo, densidad) no se suben ni se muestran.
  La densidad va aparte, en `tri_densidad` (ver `DENSIDAD.md`).
- **Valores en las calificaciones** (tabla de visitas y Excel): cada celda va pintada en color pastel con el valor
  que la compone adentro; coincidencia = estigmas % · M1 % · M2 % · polen total % (en Excel, 4 columnas bajo "Coincidencia").
- **Descargar Excel** (respeta los filtros): hoja Visitas con los semáforos pintados, Resumen por proyecto,
  una hoja por proyecto con la curva de coincidencia como gráfico de Excel (nativo, armado con JSZip porque
  ExcelJS no hace gráficos; en Detalle sale solo el proyecto elegido) y Criterios.
- **Pantalla**: usa todo el ancho y escala con el monitor (zoom según el ancho de la ventana).
- **Sin FRA ni Entrega**: los TRI no tienen entrega y se decidió no mostrar el FRA.
- **Cada carga reemplaza todo** (el Excel trae la campaña entera). Función `public.tri_calidad_subir`
  (security definer; logueados menos invitado).
- **Tablas**: `tri_calidad_cargas` (fecha y hora, archivo, filas, columnas, quién) y `tri_calidad`
  (proyecto, fecha, `datos` jsonb). Lectura: logueados menos invitado. Migración en `supabase/migrations/`.
- **Pantalla**: mismo diseño que los paneles HTML del Power BI (mismos colores, CSS y animaciones, dentro de un
  Shadow DOM). Páginas Avance (une Portada y Avance; por grower), Visitas, Detalle (ficha, semáforos, curva de coincidencia,
  secuencia y visitas) y Alarmas (hoy / 7 días / campaña). Pestañas arriba (sin barra lateral propia), colores de InstaTRI; el semáforo y la curva mantienen los colores del reporte.
  Filtros campo / grower / proyecto y última actualización (fecha y hora). Sin FRA ni Entrega.

## Plan acordado (pantallas del Power BI → pestaña Calidad)
- Origen de datos: export diario de **Cropwise** (datos crudos de las visitas). A futuro: bajada automática por
  API de Cropwise (credencial pedida a IT, iría en los secretos de Supabase).
- Encabezado (Portada): totales, inspeccionados, finalizados, % inspeccionado, última inspección, rojos 7 días.
- Avance: estado por etapa y **por grower** (no por zona).
- Visitas: tabla de visitas por proyecto. Detalle: semáforos + curva de coincidencia (estigmas, M1, M2, despanoje).
- Alarmas: rojos/amarillos de panojas con polen, FT con polen y aislamiento (hoy / 7 días / campaña).
- No se usan: Inicio (carátula) ni filtros por zona/supervisor.
