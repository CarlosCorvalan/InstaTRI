// ndvi-tri: índices Sentinel-2 (NDVI, NDRE, NDMI) por lote TRI vía Copernicus Data Space.
//  accion "actualizar": guarda en tri_ndvi los índices de cada lote desde la siembra (o desde el último dato).
//  accion "imagen": devuelve un PNG del lote en una fecha ({indice: ndvi|ndre|ndmi}, {formato:"base64"} opcional).
// Acceso: operarios (JWT) o la corrida automática (x-ndvi-token guardado en Vault).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import * as turfBuffer from "npm:@turf/buffer@7.1.0";
const buffer: any = (turfBuffer as any).buffer || (turfBuffer as any).default;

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

// Índices: NDVI (vigor, B08/B04 10 m), NDRE (clorofila, B8A/B05 20 m), NDMI (agua en hoja, B8A/B11 20 m).
// Píxeles válidos: vegetación (4) y suelo desnudo (5) según la clasificación de escena (SCL); descarta nubes y sombras.
const EVAL_STATS = `//VERSION=3
function setup(){return{input:[{bands:["B04","B05","B08","B8A","B11","SCL","dataMask"]}],output:[{id:"ndvi",bands:1,sampleType:"FLOAT32"},{id:"ndre",bands:1,sampleType:"FLOAT32"},{id:"ndmi",bands:1,sampleType:"FLOAT32"},{id:"dataMask",bands:1}]}}
function nd(a,b){var d=a+b;return d>0?(a-b)/d:0}
function evaluatePixel(s){var ok=(s.SCL==4||s.SCL==5)?1:0;return{ndvi:[nd(s.B08,s.B04)],ndre:[nd(s.B8A,s.B05)],ndmi:[nd(s.B8A,s.B11)],dataMask:[s.dataMask*ok]}}`;

const RAMPAS: Record<string, string> = {
  ndvi: "[[0.2,[0.78,0.16,0.16]],[0.35,[0.89,0.42,0.18]],[0.5,[0.92,0.66,0.23]],[0.6,[0.9,0.8,0.29]],[0.7,[0.64,0.8,0.33]],[0.8,[0.3,0.69,0.31]],[0.9,[0.11,0.5,0.23]]]",
  ndre: "[[0.1,[0.62,0.09,0.31]],[0.18,[0.79,0.23,0.47]],[0.26,[0.89,0.54,0.65]],[0.33,[0.91,0.81,0.54]],[0.4,[0.66,0.82,0.41]],[0.48,[0.3,0.69,0.31]],[0.58,[0.11,0.5,0.23]]]",
  ndmi: "[[-0.2,[0.78,0.16,0.16]],[-0.05,[0.91,0.41,0.18]],[0.05,[0.93,0.66,0.23]],[0.15,[0.9,0.78,0.29]],[0.25,[0.36,0.78,0.72]],[0.35,[0.16,0.61,0.84]],[0.5,[0.12,0.37,0.79]]]",
};
const FORMULA: Record<string, string> = {
  ndvi: "nd(s.B08,s.B04)", ndre: "nd(s.B8A,s.B05)", ndmi: "nd(s.B8A,s.B11)",
};
const evalImg = (ind: string) => `//VERSION=3
function setup(){return{input:[{bands:["B04","B05","B08","B8A","B11","SCL","dataMask"]}],output:{bands:4}}}
function nd(a,b){var d=a+b;return d>0?(a-b)/d:0}
var viz=new ColorRampVisualizer(${RAMPAS[ind]});
function evaluatePixel(s){var nube=(s.SCL==3||s.SCL==8||s.SCL==9||s.SCL==10)?1:0;
if(nube)return[0.75,0.75,0.75,s.dataMask];var c=viz.process(${FORMULA[ind]});return[c[0],c[1],c[2],s.dataMask]}`;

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

// Los números se calculan sin los 10 m del borde (cabecera, camino, alambrado). Si el lote es muy chico, se usa entero.
function sinBorde(geom: any): any {
  try {
    const b: any = buffer({ type: "Feature", properties: {}, geometry: geom } as any, -10, { units: "meters" });
    if (b?.geometry && pixelesEsperados(b.geometry) >= 4) return b.geometry;
  } catch (_) { /* usa el polígono entero */ }
  return geom;
}

async function statsLote(geomLote: any, desde: string, hasta: string) {
  const geom = sinBorde(geomLote);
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
    calculations: { default: { statistics: { default: { percentiles: { k: [10, 50, 90] } } } } },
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
    const r3 = (x: any) => (x == null || Number.isNaN(Number(x)) ? null : Math.round(Number(x) * 1000) / 1000);
    const fila: any = { fecha: d.interval.from.slice(0, 10), pct_valido: Math.min(100, Math.round((validos / esperados) * 100)) };
    for (const ind of ["ndvi", "ndre", "ndmi"]) {
      const s2 = d?.outputs?.[ind]?.bands?.B0?.stats;
      const p = s2?.percentiles || {};
      fila[ind + "_media"] = r3(s2?.mean); fila[ind + "_p10"] = r3(p["10.0"]); fila[ind + "_p50"] = r3(p["50.0"]); fila[ind + "_p90"] = r3(p["90.0"]);
    }
    filas.push(fila);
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

// entorno=true: encuadra el lote y los lotes TRI vecinos (centro a menos de 1,5 km), sin recortar,
// y devuelve los polígonos para dibujarlos encima.
async function imagen(proyecto: string, fecha: string, indice: string, b64: boolean, entorno = false, res = 2) {
  const { data: l } = await svc.from("tri_lotes").select("geom").eq("proyecto", proyecto).maybeSingle();
  if (!l?.geom) return json({ error: "Lote sin polígono" }, 404);
  let bb = bboxDe(l.geom);
  let vecinos: any[] = [{ proyecto, geom: l.geom }];
  if (entorno) {
    const { data: todos } = await svc.from("tri_lotes").select("proyecto, geom").not("geom", "is", null);
    const c = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
    vecinos = (todos || []).filter((t: any) => {
      const b2 = bboxDe(t.geom);
      const dx = ((b2[0] + b2[2]) / 2 - c[0]) * 111320 * Math.cos((c[1] * Math.PI) / 180);
      const dy = ((b2[1] + b2[3]) / 2 - c[1]) * 110540;
      return Math.hypot(dx, dy) < 1500;
    });
    const bbs = vecinos.map((v) => bboxDe(v.geom));
    const m = 0.0006; // ~60 m de margen
    bb = [Math.min(...bbs.map((b) => b[0])) - m, Math.min(...bbs.map((b) => b[1])) - m, Math.max(...bbs.map((b) => b[2])) + m, Math.max(...bbs.map((b) => b[3])) + m];
  }
  const latMed = (bb[1] + bb[3]) / 2;
  const anchoM = (bb[2] - bb[0]) * 111320 * Math.cos((latMed * Math.PI) / 180);
  const altoM = (bb[3] - bb[1]) * 110540;
  // res m por píxel de salida (por defecto 2: la imagen es de 10 m y se ve en bloques reales), máximo 1024
  const esc = Math.min(1, 1024 / Math.max(anchoM / res, altoM / res));
  const w = Math.max(4, Math.round((anchoM / res) * esc)), h = Math.max(4, Math.round((altoM / res) * esc));
  const body = {
    input: {
      bounds: entorno
        ? { bbox: bb, properties: { crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84" } }
        : { geometry: l.geom, properties: { crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84" } },
      data: [{ type: "sentinel-2-l2a", dataFilter: { timeRange: { from: fecha + "T00:00:00Z", to: fecha + "T23:59:59Z" } }, processing: { upsampling: "NEAREST" } }],
    },
    output: { width: w, height: h, responses: [{ identifier: "default", format: { type: "image/png" } }] },
    evalscript: evalImg(indice),
  };
  const r = await fetch(SH + "/api/v1/process", {
    method: "POST",
    headers: { Authorization: "Bearer " + (await tokenSH()), "Content-Type": "application/json", Accept: "image/png" },
    body: JSON.stringify(body),
  });
  if (!r.ok) return json({ error: "Process " + r.status + ": " + (await r.text()).slice(0, 300) }, 502);
  const buf = await r.arrayBuffer();
  if (b64) {
    let bin = ""; const u8 = new Uint8Array(buf);
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return json({ png: btoa(bin), bbox: bb, lotes: vecinos.map((v) => ({ proyecto: v.proyecto, geom: v.geom })) });
  }
  return new Response(buf, {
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
      const ind = ["ndvi", "ndre", "ndmi"].includes(b.indice) ? b.indice : "ndvi";
      const res = Math.min(20, Math.max(2, Number(b.res) || 2));
      return await imagen(b.proyecto, b.fecha, ind, b.formato === "base64", b.entorno === true, res);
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
