# Colector sin señal (index.html)

- **Abre sin señal**: `sw.js` guarda la app, los íconos y la librería de Supabase (versión fija). El login necesita señal
  una vez; después, si la sesión no se puede renovar por falta de señal y hay copia local, entra igual.
- **Copia local** (IndexedDB `instatri`, clave `copia`): proyectos, etapas, todas las evidencias, GDU, split real y GDU desde M1.
  Se baja cada vez que hay señal (inicio y al abrir un proyecto). Sin señal se usa la copia y arriba sale
  "Sin señal · datos de …". Las consultas se cortan a los 15 s (fotos 90 s) para no quedar colgadas con señal débil.
- **Cola de cambios** (IndexedDB, store `cola`): altas, ediciones y bajas de evidencias. Todo cambio entra a la cola y
  se intenta subir en el momento; sin señal queda en el celu, se ve en la ficha como "⏳ pendiente" y se sube solo
  al volver la señal (evento `online` y cada 30 s), en orden. Barra arriba: "⏳ N pendientes · Subir ahora";
  tocando el texto se ve la lista y se puede descartar un cambio.
  - Alta: la evidencia lleva un `id` generado en el celu y la foto un nombre fijo por cambio, así un reintento no duplica.
  - Editar algo que todavía no subió modifica ese mismo cambio; borrar algo nuevo lo saca de la cola.
  - Si el servidor lo rechaza por permiso, se descarta y se avisa. Si la misma evidencia se editó desde la PC, gana el último.
- **Fotos**: se achican a 2000 px / JPEG 85 % antes de guardarse. Las fotos ya subidas que se vieron con señal quedan
  en el cache `instatri-fotos` (máx. 250); las otras muestran "Foto con señal".
- La cola vieja de `localStorage` (`tri_evidencias_queue_v1`) se migra sola a IndexedDB.
