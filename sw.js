const CACHE_NAME = "evidencias-itr-v35";
const FOTOS = "instatri-fotos";   // fotos ya vistas (sobreviven a los cambios de versión)
const RT = "instatri-rt";         // fuentes
const SUPA_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js";
const APP_SHELL = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png", SUPA_JS];
const MAX_FOTOS = 250;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => ![CACHE_NAME, FOTOS, RT].includes(k)).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Sin señal y sin la foto guardada: se muestra un cartel en lugar de la imagen rota
const SIN_FOTO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#EAF1F7"/><g fill="none" stroke="#8C98A6" stroke-width="5" stroke-linecap="round"><path d="M60 80h14l9-13h34l9 13h14a5 5 0 0 1 5 5v44a5 5 0 0 1-5 5H60a5 5 0 0 1-5-5V85a5 5 0 0 1 5-5z"/><circle cx="100" cy="107" r="15"/><path d="M50 60l100 90"/></g><text x="100" y="172" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="700" fill="#5B6877">Foto con señal</text></svg>`;

async function foto(req) {
  const cache = await caches.open(FOTOS);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  try {
    const res = await fetch(req.url, { mode: "cors", credentials: "omit" });
    if (res.ok) {
      await cache.put(req.url, res.clone());
      cache.keys().then((ks) => { if (ks.length > MAX_FOTOS) ks.slice(0, ks.length - MAX_FOTOS).forEach((k) => cache.delete(k)); });
    }
    return res;
  } catch (e) {
    return new Response(SIN_FOTO, { headers: { "Content-Type": "image/svg+xml" } });
  }
}

async function fuente(req) {
  const cache = await caches.open(RT);
  const hit = await cache.match(req);
  const red = fetch(req).then((res) => { if (res.ok || res.type === "opaque") cache.put(req, res.clone()); return res; }).catch(() => hit);
  return hit || red;
}

// App: cache-first (cada cambio sube CACHE_NAME). Fotos ya vistas y fuentes: guardadas para usar sin señal.
// Datos de Supabase: red directa (la app guarda su propia copia en IndexedDB).
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.pathname.includes("/storage/v1/object/public/tri-fotos/")) { event.respondWith(foto(req)); return; }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") { event.respondWith(fuente(req)); return; }
  if (req.url === SUPA_JS) { event.respondWith(caches.match(req.url).then((hit) => hit || fetch(req))); return; }
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).catch(() => caches.match("./index.html"));
    })
  );
});

// Alertas al celular (web push): las manda la función alertas-tri de Supabase.
// Si el navegador renueva la suscripción, se vuelve a suscribir con la misma clave;
// el dashboard la guarda en tri_push_subs la próxima vez que se abre.
self.addEventListener("pushsubscriptionchange", (event) => {
  const key = event.oldSubscription && event.oldSubscription.options && event.oldSubscription.options.applicationServerKey;
  if (!key) return;
  event.waitUntil(self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch(() => {}));
});

self.addEventListener("push", (event) => {
  let m = {};
  try { m = event.data ? event.data.json() : {}; } catch (_) { m = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(m.title || "InstaTRI", {
    body: m.body || "",
    tag: m.tag || "instatri",
    renotify: true,
    icon: "icon-192.png",
    badge: "icon-192.png",
    data: { url: m.url || "dashboard.html" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "dashboard.html", self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.split("#")[0] === url.split("#")[0] && "focus" in w) { await w.navigate(url).catch(() => {}); return w.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
