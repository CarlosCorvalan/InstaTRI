// scripts/clima-diario.js
//
// Corre desde GitHub Actions varias veces por día. Por cada campo con lat/lon
// cargados en tri_campos:
//   1) busca el último día que ya tiene en tri_clima_diario
//   2) pide a Open-Meteo la Tmax/Tmin de todos los días que faltan hasta AYER
//      (como mínimo vuelve a pedir ayer y anteayer, por si el dato se corrigió;
//      como máximo recupera 90 días hacia atrás)
//   3) calcula GDU día = ((min(Tmax,30) + max(Tmin,10)) / 2) - 10, piso en 0
//   4) guarda (o actualiza) las filas en tri_clima_diario
// Si un run falla o GitHub no lo ejecuta, el próximo completa los días faltantes.
// El GDU acumulado y los splits se calculan solos en las vistas de Supabase.
//
// Variables de entorno (las pone el workflow, ver clima-diario.yml):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

const fs = require("fs");

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SUMMARY_FILE = process.env.GITHUB_STEP_SUMMARY;

const GDU_TECHO_MAX = 30;
const GDU_PISO_MIN = 10;
const GDU_BASE = 10;

function escribirResumen(texto){
  console.log(texto.replace(/\|/g, " ").replace(/\n+/g, "\n"));
  if (SUMMARY_FILE) {
    try { fs.appendFileSync(SUMMARY_FILE, texto + "\n"); } catch (e) { /* no bloquea el run */ }
  }
}

function calcularGduDia(tmax, tmin) {
  const tmaxCap = Math.min(tmax, GDU_TECHO_MAX);
  const tminCap = Math.max(tmin, GDU_PISO_MIN);
  const gdu = (tmaxCap + tminCap) / 2 - GDU_BASE;
  return Math.max(0, Number(gdu.toFixed(2)));
}

function fechaAyerISO() {
  // "Ayer" según el calendario de Argentina (UTC-3, sin horario de verano),
  // no según UTC — de noche en Argentina, UTC ya está en el día siguiente,
  // y con la cuenta vieja eso hacía que el script guardara el día de HOY
  // (todavía sin terminar) como si fuera un dato ya cerrado.
  const OFFSET_ART_MS = 3 * 60 * 60 * 1000;
  const ahoraComoART = new Date(Date.now() - OFFSET_ART_MS);
  ahoraComoART.setUTCDate(ahoraComoART.getUTCDate() - 1);
  return ahoraComoART.toISOString().slice(0, 10);
}

const MAX_DIAS_ATRAS = 90;   // límite de past_days de Open-Meteo forecast (92)
const DIAS_REFRESCO = 2;     // siempre se vuelven a pedir ayer y anteayer

function sumarDias(iso, n){
  const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function diasEntre(desde, hasta){
  return Math.round((new Date(hasta + "T00:00:00Z") - new Date(desde + "T00:00:00Z")) / 86400000);
}

async function sbFetch(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Supabase ${res.status}: ${text}`);
  }
  if (!text) return null; // 201/204 sin body — respuesta normal en un INSERT/UPDATE
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`Supabase respondió algo no-JSON (status ${res.status}): "${text.slice(0, 150)}"`);
  }
}

async function esperar(ms){
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  escribirResumen(`## Clima diario — resultado del run`);

  if (!SUPABASE_URL || !SERVICE_KEY) {
    escribirResumen(`**Faltan variables de entorno** — SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY no llegaron al script. Revisá los secrets del repo.`);
    process.exit(1);
  }

  const campos = await sbFetch("tri_campos?select=id,nombre,lat,lon&lat=not.is.null&lon=not.is.null");
  const ayer = fechaAyerISO();

  escribirResumen(`Último día cerrado (ayer, hora Argentina): **${ayer}**  \nCampos con coordenadas encontrados: **${campos.length}**`);

  if (campos.length === 0) {
    escribirResumen(`\nNo hay ningún campo con lat/lon cargados — no hay nada para procesar. Revisá la tabla tri_campos.`);
    return;
  }

  let ok = 0, totalDias = 0;
  const filas = [`| Campo | Días cargados | Desde | Hasta | GDU ayer | Estado |`, `|---|---|---|---|---|---|`];
  const errores = [];

  for (const campo of campos) {
    try {
      // 1) último día ya guardado para este campo
      const ult = await sbFetch(`tri_clima_diario?select=fecha&campo_id=eq.${campo.id}&order=fecha.desc&limit=1`);
      const ultimoGuardado = ult && ult.length ? ult[0].fecha : null;

      // 2) rango a pedir: desde el día siguiente al último guardado (o hace 90 días si no hay nada),
      //    pero siempre al menos ayer y anteayer
      let desde = ultimoGuardado ? sumarDias(ultimoGuardado, 1) : sumarDias(ayer, -MAX_DIAS_ATRAS + 1);
      const refresco = sumarDias(ayer, -(DIAS_REFRESCO - 1));
      if (desde > refresco) desde = refresco;
      const tope = sumarDias(ayer, -MAX_DIAS_ATRAS + 1);
      if (desde < tope) desde = tope;
      const pastDays = diasEntre(desde, ayer) + 2;   // +1 por incluir ayer, +1 por el día de hoy (que se descarta)

      const url = `https://api.open-meteo.com/v1/forecast` +
        `?latitude=${campo.lat}&longitude=${campo.lon}` +
        `&daily=temperature_2m_max,temperature_2m_min` +
        `&timezone=America%2FArgentina%2FBuenos_Aires&past_days=${Math.min(pastDays, 92)}&forecast_days=1`;

      const res = await fetch(url);
      const bodyText = await res.text();
      if (!res.ok) throw new Error(`Open-Meteo ${res.status}: ${bodyText.slice(0, 150)}`);

      let json;
      try {
        json = JSON.parse(bodyText);
      } catch (e) {
        throw new Error(`Respuesta no-JSON de Open-Meteo (status ${res.status}): "${bodyText.slice(0, 150)}"`);
      }

      // 3) solo días cerrados del rango, con temperaturas válidas
      const t = json.daily?.time ?? [];
      const rows = [];
      t.forEach((fecha, i) => {
        if (fecha < desde || fecha > ayer) return;
        const tmax = json.daily.temperature_2m_max[i], tmin = json.daily.temperature_2m_min[i];
        if (tmax == null || tmin == null) return;
        rows.push({ campo_id: campo.id, fecha, tmax, tmin, gdu_dia: calcularGduDia(tmax, tmin) });
      });
      if (!rows.some(r => r.fecha === ayer)) throw new Error(`Sin dato de Open-Meteo para ${ayer}`);

      // 4) guardar todo junto (upsert por campo_id + fecha)
      await sbFetch("tri_clima_diario?on_conflict=campo_id,fecha", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify(rows),
      });

      const gduAyer = rows.find(r => r.fecha === ayer).gdu_dia;
      filas.push(`| ${campo.nombre} | ${rows.length} | ${rows[0].fecha} | ${ayer} | ${gduAyer} | OK |`);
      ok++; totalDias += rows.length;
    } catch (e) {
      filas.push(`| ${campo.nombre} | — | — | — | — | ERROR: ${String(e.message).slice(0, 150)} |`);
      errores.push({ campo: campo.nombre, error: e.message });
    }
    await esperar(400); // pausa chica entre pedidos, para no saturar Open-Meteo
  }

  escribirResumen(`\n${filas.join("\n")}`);
  escribirResumen(`\n**${ok}/${campos.length} campos actualizados** (${totalDias} días guardados en total).`);
  if (errores.length > 0) {
    escribirResumen(`Fallaron: ${errores.map((e) => e.campo).join(", ")}`);
    process.exitCode = 1; // marca el run como "failed" en Actions si algo falló
  }
}

main().catch((e) => {
  escribirResumen(`\n**Error inesperado, el script se cortó:** ${String(e && e.stack || e)}`);
  process.exitCode = 1;
});
