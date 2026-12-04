// ndvi-tri: NDVI Sentinel-2 (Copernicus Data Space) por lote TRI.
//  accion "actualizar": guarda en tri_ndvi el NDVI de cada lote desde la siembra (o desde el último dato).
//  accion "imagen": devuelve un PNG del NDVI del lote en una fecha.
// Acceso: operarios (JWT) o la corrida automática (x-ndvi-token guardado en Vault).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-ndvi-token",
};
const SH = "https://sh.dataspace.copernicus.eu";
const TOKEN_URL = "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token";
const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function autorizado(req: Request): Promise<boolean> {
  const t = req.headers.get("x-ndvi-token");
  if (t) {
    const { data } = await svc.rpc("ndvi_token_ok", { t });
    return data === true;
  }
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return false;
  const { data: u } = await svc.auth.getUser(jwt);
  const user = u?.user;
  if (!user || (user.email || "").toLowerCase() === "invitado@lmmaiz.com") return false;
  const { data: op } = await svc.from("lm_operarios").select("id").eq("id", user.id).eq("activo", true).maybeSingle();
  return !!op;
}

let shToken: { v: string; exp: number } | null = null;
async function tokenSH(): Promise<string> {
  if (shToken && shToken.exp > Date.now() + 60000) return shToken.v;
  const r = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: Deno.env.get("SH_CLIENT_ID") || "",
      client_secret: Deno.env.get("SH_CLIENT_SECRET") || "",
    }),
  });
  if (!r.ok) throw new Error("Copernicus login " + r.status + ": " + (await r.text()).slice(0, 200));
  const j = await r.json();
  shToken = { v: j.access_token, exp: Date.now() + (j.expires_in || 300) * 1000 };
  return shToken.v;
}

// Píxeles válidos: vegetación (4) y suelo desnudo (5) según la clasificación de escena (SCL); descarta nubes y sombras.
const EVAL_STATS = `//VERSION=3
function setup(){return{input:[{bands:["B04","B08","SCL","dataMask"]}],output:[{id:"ndvi",bands:1,sampleType:"FLOAT32"},{id:"dataMask",bands:1}]}}
function evaluatePixel(s){var ok=(s.SCL==4||s.SCL==5)?1:0;var d=s.B08+s.B04;var n=d>0?(s.B08-s.B04)/d:0;return{ndvi:[n],dataMask:[s.dataMask*ok]}}`;

const EVAL_IMG = `//VERSION=3
function setup(){return{input:[{bands:["B04","B08","SCL","dataMask"]}],output:{bands:4}}}
var ramp=[[0.0,[0.65,0.0,0.15]],[0.2,[0.84,0.19,0.15]],[0.35,[0.96,0.43,0.26]],[0.5,[1.0,0.88,0.55]],[0.6,[0.85,0.94,0.55]],[0.7,[0.55,0.81,0.4]],[0.8,[0.1,0.6,0.31]],[0.9,[0.0,0.41,0.22]]];
var viz=new ColorRampVisualizer(ramp);
function evaluatePixel(s){var d=s.B08+s.B04;var n=d>0?(s.B08-s.B04)/d:0;var nube=(s.SCL==3||s.SCL==8||s.SCL==9||s.SCL==10)?1:0;
if(nube)return[0.75,0.75,0.75,s.dataMask];var c=viz.process(n);return[c[0],c[1],c[2],s.dataMask]}`;

function bboxDe(geom: any): number[] {
  const pts: number[][] = geom.type === "MultiPolygon" ? geom.coordinates.flat(2) : geom.coordinates.flat(1);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

// Píxeles de 0.0001° que caen dentro del polígono (área por fórmula del trapecio).
function pixelesEsperados(geom: any): number {
  const polys: number[][][][] = geom.type === "MultiPolygon" ? geom.coordinates : [geom.coordinates];
  let area = 0, lat0 = 0;
  for (const poly of polys) {
    const ring = poly[0];
    lat0 = ring[0][1];
    const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
    let a = 0;
    for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * kx * ring[i + 1][1] * ky - ring[i + 1][0] * kx * ring[i][1] * ky;
    area += Math.abs(a) / 2;
  }
  const pix = 0.0001 * 111320 * Math.cos((lat0 * Math.PI) / 180) * 0.0001 * 110540;
  return Math.max(1, area / pix);
}

async function statsLote(geom: any, desde: string, hasta: string) {
  const esperados = pixelesEsperados(geom);
  const body = {
    input: {
      bounds: { geometry: geom, properties: { crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84" } },
      data: [{ type: "sentinel-2-l2a", dataFilter: { maxCloudCoverage: 90 } }],
    },
    aggregation: {
      timeRange: { from: desde + "T00:00:00Z", to: hasta + "T23:59:59Z" },
      aggregationInterval: { of: "P1D" },
      evalscript: EVAL_STATS,
      resx: 0.0001, resy: 0.0001,
    },
    calculations: { ndvi: { statistics: { default: { percentiles: { k: [10, 50, 90] } } } } },
  };
  const r = await fetch(SH + "/api/v1/statistics", {
    method: "POST",
    headers: { Authorization: "Bearer " + (await tokenSH()), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error("Statistics " + r.status + ": " + (await r.text()).slice(0, 300));
  const j = await r.json();
  const filas: any[] = [];
  for (const d of j.data || []) {
    const st = d?.outputs?.ndvi?.bands?.B0?.stats;
    if (!st || !st.sampleCount) continue;
    const validos = st.sampleCount - (st.noDataCount || 0);
    if (validos <= 0 || st.mean == null || Number.isNaN(st.mean)) continue;
    const p = st.percentiles || {};
    const r3 = (x: any) => (x == null || Number.isNaN(Number(x)) ? null : Math.round(Number(x) * 1000) / 1000);
    filas.push({
      fecha: d.interval.from.slice(0, 10),
      ndvi_media: r3(st.mean), ndvi_p10: r3(p["10.0"]), ndvi_p50: r3(p["50.0"]), ndvi_p90: r3(p["90.0"]),
      pct_valido: Math.min(100, Math.round((validos / esperados) * 100)),
    });
  }
  return filas;
}

async function actualizar(soloProyecto?: string, desdeForzado?: string) {
  let q = svc.from("tri_lotes").select("proyecto, geom").not("geom", "is", null);
  if (soloProyecto) q = q.eq("proyecto", soloProyecto);
  const { data: lotes, error } = await q;
  if (error) throw error;
  const { data: proy } = await svc.from("tri_proyeccion").select("proyecto, siembra");
  const siembra: Record<string, string> = {};
  for (const p of proy || []) if (p.siembra) siembra[p.proyecto] = String(p.siembra).slice(0, 10);
  const { data: ult } = await svc.from("tri_ndvi").select("proyecto, fecha").order("fecha", { ascending: false }).limit(5000);
  const ultimo: Record<string, string> = {};
  for (const u of ult || []) if (!ultimo[u.proyecto]) ultimo[u.proyecto] = u.fecha;

  const hoy = new Date().toISOString().slice(0, 10);
  const resumen: any[] = [];
  for (const l of lotes || []) {
    const base = l.proyecto.replace(/-[A-Z]$/, "");
    const sie = siembra[l.proyecto] || siembra[base] || "2026-09-01";
    let desde = desdeForzado || sie;
    if (!desdeForzado && ultimo[l.proyecto]) {
      // repasa los últimos 10 días por si Copernicus procesó imágenes tarde
      const d = new Date(ultimo[l.proyecto]); d.setDate(d.getDate() - 10);
      const iso = d.toISOString().slice(0, 10);
      desde = iso > sie ? iso : sie;
    }
    try {
      const filas = await statsLote(l.geom, desde, hoy);
      if (filas.length) {
        const { error: e2 } = await svc.from("tri_ndvi").upsert(
          filas.map((f) => ({ ...f, proyecto: l.proyecto, actualizado: new Date().toISOString() })),
          { onConflict: "proyecto,fecha" },
        );
        if (e2) throw e2;
      }
      resumen.push({ proyecto: l.proyecto, desde, fechas: filas.length });
    } catch (e) {
      resumen.push({ proyecto: l.proyecto, desde, error: String(e).slice(0, 300) });
    }
  }
  return resumen;
}

async function imagen(proyecto: string, fecha: string) {
  const { data: l } = await svc.from("tri_lotes").select("geom").eq("proyecto", proyecto).maybeSingle();
  if (!l?.geom) return json({ error: "Lote sin polígono" }, 404);
  const bb = bboxDe(l.geom);
  const latMed = (bb[1] + bb[3]) / 2;
  const anchoM = (bb[2] - bb[0]) * 111320 * Math.cos((latMed * Math.PI) / 180);
  const altoM = (bb[3] - bb[1]) * 110540;
  // 2 m por píxel de salida (la imagen es de 10 m, se ve en bloques reales), máximo 1024
  const esc = Math.min(1, 1024 / Math.max(anchoM / 2, altoM / 2));
  const w = Math.max(32, Math.round((anchoM / 2) * esc)), h = Math.max(32, Math.round((altoM / 2) * esc));
  const body = {
    input: {
      bounds: { geometry: l.geom, properties: { crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84" } },
      data: [{ type: "sentinel-2-l2a", dataFilter: { timeRange: { from: fecha + "T00:00:00Z", to: fecha + "T23:59:59Z" } }, processing: { upsampling: "NEAREST" } }],
    },
    output: { width: w, height: h, responses: [{ identifier: "default", format: { type: "image/png" } }] },
    evalscript: EVAL_IMG,
  };
  const r = await fetch(SH + "/api/v1/process", {
    method: "POST",
    headers: { Authorization: "Bearer " + (await tokenSH()), "Content-Type": "application/json", Accept: "image/png" },
    body: JSON.stringify(body),
  });
  if (!r.ok) return json({ error: "Process " + r.status + ": " + (await r.text()).slice(0, 300) }, 502);
  return new Response(await r.arrayBuffer(), {
    headers: { ...CORS, "Content-Type": "image/png", "Cache-Control": "private, max-age=86400", "X-Bbox": bb.join(",") },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (!(await autorizado(req))) return json({ error: "No autorizado" }, 401);
    const b = await req.json().catch(() => ({}));
    const fechaOk = (s: any) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
    const proyOk = (s: any) => typeof s === "string" && /^[A-Za-z0-9-]{1,20}$/.test(s);
    if (b.accion === "imagen") {
      if (!proyOk(b.proyecto) || !fechaOk(b.fecha)) return json({ error: "Faltan proyecto/fecha" }, 400);
      return await imagen(b.proyecto, b.fecha);
    }
    if (b.accion === "actualizar") {
      const res = await actualizar(proyOk(b.proyecto) ? b.proyecto : undefined, fechaOk(b.desde) ? b.desde : undefined);
      return json({ ok: true, lotes: res });
    }
    return json({ error: "Acción desconocida" }, 400);
  } catch (e) {
    return json({ error: String(e).slice(0, 500) }, 500);
  }
});
