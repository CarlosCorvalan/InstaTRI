# Alertas al celular (web push) — InstaTRI

- **Qué avisa** (función `alertas-tri`):
  - **Resumen diario a las 8** (pg_cron `alertas-tri-8am`, `0 11 * * *` UTC):
    - Inicio de flor (`tri_proyeccion.flor_ini_est` = fecha en que se llega a `gdu_objetivo - 50` GDU) en los próximos 7 días, con el 50% de flor (`flor_est`) al lado.
    - Calidad en rojo de los últimos 2 días: **solo panojas con polen o aislamiento** (no coincidencia).
    - Lotes con más de 3 días sin inspección de calidad, contando desde la 1ra visita (los finalizados no).
    - Si el Excel de calidad tiene 2 días o más sin subirse, lo avisa (para no confiar en un "sin inspección" viejo).
    - Si no hay nada, manda "sin novedades".
  - **Al toque**: al subir el Excel de calidad, el dashboard llama `{"accion":"calidad"}` y se avisan los rojos
    nuevos (visitas de los últimos 3 días que no se avisaron antes; quedan en `tri_alertas_enviadas`).
  - Reglas de rojo: las mismas de la pestaña Calidad (`CALIDAD.md`), umbrales según `tri_proyectos.trait_macho`.
- **Activar**: InstaTRI → Dashboard → botón **🔔 Activar alertas** (pide permiso de notificaciones y manda una prueba).
  Con las alertas activas, el botón abre "Mandar una prueba" y "Desactivar en este celu". En iPhone hace falta
  iOS 16.4+ y la app agregada a la pantalla de inicio.
- **Tablas**: `tri_push_subs` (una fila por celular; cada usuario ve y borra solo las suyas, alta solo operarios)
  y `tri_alertas_enviadas` (sin acceso desde la app).
- **Claves**: VAPID pública en `dashboard.html` (no es secreta); la privada y el token del cron en **Vault**
  (`vapid_public`, `vapid_private`, `alertas_cron_token`), leídas con `public.alertas_config()` y
  `public.alertas_token_ok()` (solo `service_role`). Nunca en el repo.
- **Acceso a la función**: operarios activos (JWT, no invitado) o el cron (header `x-alertas-token`).
  `{"ver": true}` arma el mensaje y lo devuelve sin mandarlo (para revisar).
- **Envío**: `sw.js` muestra la notificación (`push`) y al tocarla abre el dashboard (Calidad si hay rojos o atrasos).
  Las suscripciones vencidas (404/410) se borran solas.
- **Reconexión sola**: si el navegador pierde o renueva la suscripción (Chrome a veces borra datos del sitio o
  la renueva), al abrir el dashboard, con el permiso todavía dado y las alertas marcadas como activas en ese celu
  (`localStorage` `instatri_alertas`), se vuelve a suscribir y se guarda sin tocar nada. Además, cada vez que se abre
  el dashboard se vuelve a guardar la suscripción vigente. `sw.js` atiende `pushsubscriptionchange`.
  Si el permiso de notificaciones se quitó, sí hay que volver a tocar **Activar alertas**.
