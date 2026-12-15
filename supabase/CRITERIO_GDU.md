# Criterio de GDU (desde 02/12/2026)

Todo el cálculo de GDU cuenta **desde el día de siembra de la hembra, incluido**.

| Cálculo | Días que suma |
|---|---|
| Acumulado de la hembra (`tri_gdu_acumulado`, script `clima-diario.js`) | desde la siembra de la hembra (incluida) hasta hoy |
| Split real de cada macho (`tri_split_real`) | desde la siembra de la hembra (incluida) hasta el **día anterior** a la siembra del macho. Hembra y macho el mismo día = 0. Macho antes que la hembra = negativo, mismo criterio |
| Proyección de floración/cosecha (`tri_proyeccion`) | real desde la siembra (incluida) hasta el último día con clima; después, histórico desde el día siguiente |
| Dashboard (curva del proyecto y Excel de acumulados) | desde la siembra (incluida) |

`dias_esperados_mX` = días del tramo [siembra hembra, siembra macho); `dias_con_dato_mX` = días de ese
tramo con clima cargado. Si faltan, la app avisa "Faltan N días de clima en ese tramo".

Cambio aplicado en Supabase el 02/12/2026 (migraciones `gdu_incluye_dia_siembra` y
`proyeccion_incluye_dia_siembra`). Antes, el split y la proyección empezaban el día siguiente a la siembra
y solo el acumulado incluía ese día, por lo que mostraban valores distintos.

## Inicio de flor
- `gdu_objetivo` = 50% de flor de la hembra. **Inicio de flor = `gdu_objetivo - 50` GDU** (unos 4 días antes).
- `tri_proyeccion.flor_ini_est` (+ `flor_ini_min` / `flor_ini_max`): real si ya se llegó, si no proyección con el histórico.
- Lo usan la notificación de las 8, el gráfico de Proyección y la ficha. `flor_est` sigue siendo el 50%.
