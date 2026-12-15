// alertas-tri: avisos al celular (web push) de InstaTRI.
//  accion "resumen"  (cron 8 am): inicio de flor (gdu_objetivo - 50) en ≤ 7 días, rojos de calidad (panojas con polen o aislamiento)
//                    de los últimos 2 días y lotes con más de 3 días sin inspección (desde la 1ra visita).
//  accion "calidad"  (después de subir el Excel de calidad): avisa al toque los rojos nuevos.
//  accion "probar"   : manda una notificación de prueba a los celulares del que la pide.
//  {"ver": true}     : arma el mensaje y lo devuelve sin mandarlo (para revisar).
// Acceso: operarios activos (JWT, no invitado) o el cron (header x-alertas-token, valor en Vault).
// Claves VAPID en Vault (public.alertas_config, solo service_role).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-alertas-token",
};
const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const DIA = 864e5;
const hoyAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); // Argentina = UTC-3
const sumar = (iso: string, d: number) => new Date(Date.parse(iso + "T00:00:00Z") + d * DIA).toISOString().slice(0, 10);
const dias = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DIA);
const ddmm = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);

async function quien(req: Request): Promise<{ cron: boolean; uid?: string } | null> {
  const t = req.headers.get("x-alertas-token");
  if (t) { const { data } = await svc.rpc("alertas_token_ok", { t }); return data === true ? { cron: true } : null; }
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data: u } = await svc.auth.getUser(jwt);
  const user = u?.user;
  if (!user || (user.email || "").toLowerCase() === "invitado@lmmaiz.com") return null;
  const { data: op } = await svc.from("lm_operarios").select("id").eq("id", user.id).eq("activo", true).maybeSingle();
  return op ? { cron: false, uid: user.id } : null;
}

// ---------- calidad (mismas reglas que la pestaña Calidad del dashboard) ----------
const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/pollen/g, "polen").replace(/[^a-z0-9%]+/g, " ").trim();
const num = (v: unknown) => { if (v == null || v === "") return null; const n = typeof v === "number" ? v : Number(String(v).replace(",", ".")); return Number.isFinite(n) ? n : null; };
const COL = {
  est: ["Coincidencia - Hembra - Estigma receptivo (%)"],
  pan: ["Irregularidades en recuento - Panoja con polen (%)"],
  aislAct: ["Aislamento - Activo", "Aislamiento - Activo"],
  fin: ["Finalizacion del lote - Lote finalizado"],
};
const esCalidad = (d: Record<string, unknown>) => Object.keys(d || {}).some((k) => /^(coincidencia|irregularidades|avanzada|aisla|zona de labor|finaliza)/.test(norm(k)));

function evaluar(datos: Record<string, unknown>, trait: boolean) {
  const idx: Record<string, unknown> = {};
  for (const k in datos) idx[norm(k)] = datos[k];
  const g = (k: keyof typeof COL) => { for (const n of COL[k]) { const v = idx[norm(n)]; if (v != null && v !== "") return v; } return null; };
  const est = num(g("est")) || 0, pan = num(g("pan"));
  const dists: number[] = [], acts: unknown[] = [];
  for (const k in idx) {
    const m = k.match(/^aisla(?:m|mi)ento(?: \d+)? (distancia|activo)$/);
    if (!m || idx[k] == null || idx[k] === "") continue;
    if (m[1] === "distancia") { const n = num(idx[k]); if (n != null) dists.push(n); } else acts.push(idx[k]);
  }
  const dist = dists.length ? Math.min(...dists) : null;
  const aa = g("aislAct") ?? acts[0] ?? null;
  const activo = aa == null ? null : /^(1|100|si|sí)$/i.test(String(aa).trim()) ? "Si" : /^(0|2|no)$/i.test(String(aa).trim()) ? "No" : String(aa);
  const a = trait ? 0.1 : 0.2, b = trait ? 0.3 : 0.5;
  const panRojo = pan != null && !(pan <= a) && est >= 1 && pan > b && est >= 3;
  const aislRojo = !(activo == null && dist == null) && activo !== "No" && dist != null && (trait ? dist < 360 : dist < 270);
  const fin = g("fin");
  return { pan, dist, panRojo, aislRojo, finalizado: fin != null && /^(1|si|sí|true|finalizado)$/i.test(String(fin).trim()) };
}

function codigo(v: unknown) {
  const s = String(v ?? "").toUpperCase().trim();
  const m = s.match(/^([A-Z]{1,4})\s*-?\s*0*(\d{1,4})(?:\s*-?\s*([A-Z]))?$/);
  return m ? m[1] + m[2].padStart(3, "0") + (m[3] ? "-" + m[3] : "") : s;
}

async function datosCalidad() {
  const { data: carga } = await svc.from("tri_calidad_cargas").select("id,cargado").order("cargado", { ascending: false }).limit(1).maybeSingle();
  if (!carga) return { carga: null, visitas: [] as any[] };
  const { data: proys } = await svc.from("tri_proyectos").select("proyecto,sublote,trait_macho");
  const trait = new Map<string, boolean>();
  for (const p of proys || []) { trait.set(p.proyecto + (p.sublote ? "-" + p.sublote : ""), p.trait_macho === true); if (!trait.has(p.proyecto)) trait.set(p.proyecto, p.trait_macho === true); }
  const filas: any[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await svc.from("tri_calidad").select("proyecto,fecha,datos").eq("carga_id", carga.id).range(i, i + 999);
    if (error) throw error;
    filas.push(...data); if (data.length < 1000) break;
  }
  const visitas = filas.filter((f) => esCalidad(f.datos)).map((f) => {
    const cod = codigo(f.proyecto);
    const t = trait.get(cod) ?? trait.get(cod.replace(/-[A-Z]$/, "")) ?? false;
    return { proyecto: cod, fecha: String(f.fecha).slice(0, 10), ...evaluar(f.datos || {}, t) };
  });
  return { carga, visitas };
}

const rojosDe = (visitas: any[], desde: string) => {
  const out: { clave: string; txt: string }[] = [];
  for (const v of visitas) {
    if (v.fecha < desde) continue;
    if (v.panRojo) out.push({ clave: `pan:${v.proyecto}:${v.fecha}`, txt: `${v.proyecto} ${ddmm(v.fecha)}: panojas con polen ${String(v.pan).replace(".", ",")}%` });
    if (v.aislRojo) out.push({ clave: `aisl:${v.proyecto}:${v.fecha}`, txt: `${v.proyecto} ${ddmm(v.fecha)}: aislamiento ${Math.round(v.dist)} m` });
  }
  return out.sort((a, b) => a.txt.localeCompare(b.txt));
};

function sinInspeccion(visitas: any[], hoy: string) {
  const por = new Map<string, { ult: string; fin: boolean }>();
  for (const v of visitas) {
    const x = por.get(v.proyecto) || { ult: v.fecha, fin: false };
    if (v.fecha > x.ult) x.ult = v.fecha;
    if (v.finalizado) x.fin = true;
    por.set(v.proyecto, x);
  }
  return [...por].filter(([, x]) => !x.fin && dias(x.ult, hoy) > 3)
    .sort((a, b) => a[1].ult.localeCompare(b[1].ult))
    .map(([p, x]) => `${p} (${dias(x.ult, hoy)} días)`);
}

async function floracionCerca(hoy: string) {
  // inicio de flor = gdu_objetivo - 50 GDU (la vista trae flor_ini_est); flor_est = 50% de flor
  const { data } = await svc.from("tri_proyeccion").select("proyecto,flor_ini_est,flor_est").gte("flor_ini_est", hoy).lte("flor_ini_est", sumar(hoy, 7)).order("flor_ini_est");
  const vistos = new Set<string>(), out: string[] = [];
  for (const r of data || []) {
    if (vistos.has(r.proyecto)) continue; vistos.add(r.proyecto);
    const d = dias(hoy, r.flor_ini_est);
    out.push(`${r.proyecto} ${ddmm(r.flor_ini_est)} (${d === 0 ? "hoy" : "en " + d + (d === 1 ? " día" : " días")})${r.flor_est ? ` · 50% ${ddmm(r.flor_est)}` : ""}`);
  }
  return out;
}

// ---------- envío ----------
let vapidOk = false, soloVer = false;
async function enviar(subs: any[], msg: { title: string; body: string; tag: string; url: string }) {
  if (soloVer) return { enviados: 0, mensaje: msg, fallas: [] as string[] };
  if (!vapidOk) {
    const { data } = await svc.rpc("alertas_config");
    if (!data?.pub || !data?.priv) throw new Error("Faltan las claves VAPID en Vault");
    webpush.setVapidDetails("https://carloscorvalan.github.io/InstaTRI/", data.pub, data.priv);
    vapidOk = true;
  }
  let ok = 0; const fallas: string[] = [];
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 12 * 3600, urgency: "high" });
      ok++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await svc.from("tri_push_subs").delete().eq("endpoint", s.endpoint);
      else fallas.push(String(e?.statusCode || e?.message || e));
    }
  }
  return { enviados: ok, fallas };
}
const lista = (titulo: string, items: string[], max = 6) => items.length ? `${titulo}: ${items.slice(0, max).join(" · ")}${items.length > max ? ` y ${items.length - max} más` : ""}` : "";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const q = await quien(req);
    if (!q) return json({ error: "No autorizado" }, 401);
    const body = await req.json().catch(() => ({}));
    const accion = body.accion || "resumen";
    const hoy = hoyAR();
    soloVer = body.ver === true;

    let subsQ = svc.from("tri_push_subs").select("endpoint,p256dh,auth");
    if (!q.cron && accion === "probar") subsQ = subsQ.eq("user_id", q.uid!);
    const { data: subs } = await subsQ;
    if (!subs?.length && !soloVer) return json({ enviados: 0, motivo: "sin suscripciones" });

    if (accion === "probar") {
      return json(await enviar(subs, { title: "InstaTRI · alertas activas", body: "Así te van a llegar los avisos: todos los días a las 8 y al toque si aparece un rojo de calidad.", tag: "prueba", url: "dashboard.html" }));
    }

    if (accion === "calidad") {
      const { visitas } = await datosCalidad();
      const rojos = rojosDe(visitas, sumar(hoy, -3));
      if (!rojos.length) return json({ enviados: 0, motivo: "sin rojos" });
      const { data: ya } = await svc.from("tri_alertas_enviadas").select("clave").in("clave", rojos.map((r) => r.clave));
      const yaSet = new Set((ya || []).map((r) => r.clave));
      const nuevos = rojos.filter((r) => !yaSet.has(r.clave));
      if (!nuevos.length) return json({ enviados: 0, motivo: "sin rojos nuevos" });
      const r = await enviar(subs, { title: `🔴 Calidad en rojo (${nuevos.length})`, body: nuevos.slice(0, 6).map((x) => x.txt).join("\n") + (nuevos.length > 6 ? `\ny ${nuevos.length - 6} más` : ""), tag: "calidad-rojo", url: "dashboard.html#calidad" });
      if (!soloVer) await svc.from("tri_alertas_enviadas").upsert(nuevos.map((x) => ({ clave: x.clave })));
      return json({ ...r, rojos: nuevos.length });
    }

    // resumen diario
    const [flor, cal] = await Promise.all([floracionCerca(hoy), datosCalidad()]);
    const rojos = rojosDe(cal.visitas, sumar(hoy, -2));
    const sinInsp = cal.visitas.length ? sinInspeccion(cal.visitas, hoy) : [];
    const lineas = [
      lista("🌼 Inicio de flor en 7 días", flor),
      lista("🔴 Calidad en rojo", rojos.map((r) => r.txt), 4),
      lista("⏱ Sin inspección hace +3 días", sinInsp),
    ].filter(Boolean);
    const cargaDias = cal.carga ? dias(String(cal.carga.cargado).slice(0, 10), hoy) : null;
    if (cargaDias != null && cargaDias >= 2) lineas.push(`⚠ Datos de calidad sin actualizar desde el ${ddmm(String(cal.carga!.cargado).slice(0, 10))}`);
    const r = await enviar(subs, {
      title: lineas.length ? "InstaTRI · resumen del día" : "InstaTRI · sin novedades",
      body: lineas.length ? lineas.join("\n") : "Ningún lote entra en flor en los próximos 7 días, sin rojos de calidad ni lotes atrasados de inspección.",
      tag: "resumen", url: rojos.length || sinInsp.length ? "dashboard.html#calidad" : "dashboard.html",
    });
    if (rojos.length && !soloVer) await svc.from("tri_alertas_enviadas").upsert(rojos.map((x) => ({ clave: x.clave })));
    return json({ ...r, floracion: flor.length, rojos: rojos.length, sin_inspeccion: sinInsp.length });
  } catch (e: any) {
    console.error(e);
    return json({ error: e?.message || String(e) }, 500);
  }
});
