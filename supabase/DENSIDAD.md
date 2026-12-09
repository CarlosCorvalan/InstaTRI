# Densidad poblacional TRI

- **Origen**: Cropwise → *Monitoring consolidate report* con las visitas de **densidad** (CSV en Latin-1).
  Columnas usadas: `Field` (proyecto), `Created At` (fecha), `Sample Points`,
  `Densidad - Densidad poblacional Hembra / Macho 1 / Macho 2` (pl/ha) y los `Recuento ...` por punto.
- **Tabla** `tri_densidad`: una fila por proyecto y fecha (`unique (proyecto, fecha)`), con `dens_h`, `dens_m1`,
  `dens_m2`, `puntos` y `recuentos` (jsonb). Lectura para logueados no invitados; se escribe por SQL
  (migración `20261209100000_tri_densidad.sql`). Cargar de nuevo la misma fecha actualiza la fila.
- **Un 0 = sin dato** (no se midió ese parental): se muestra "—".
- **Dashboard**: Resumen (columnas Dens. H / M1 / M2, último muestreo; la fecha al pasar el mouse) y ficha del
  proyecto (último muestreo + historial si hay varias fechas).
- Los valores no van al repo (son datos de ensayos).
