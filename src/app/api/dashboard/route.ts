import { NextResponse } from "next/server";

// measured = sensor/grid reading for that slot, modelled = forecast model output,
// delayed = last published value carried forward, estimated = derived from a reading
// plus an assumed daily pattern, simulated = formula only
type Source = "measured" | "modelled" | "delayed" | "estimated" | "simulated";

const LAT = 52.52;
const LON = 13.405;
const CITY_TZ = "Europe/Berlin";
const SLOT_MS = 15 * 60 * 1000;

// WHO 2021 24-hour air quality guidelines (µg/m³)
const WHO = { pm25: 15, pm10: 45, no2: 25 };

async function getJson(
  url: string,
  headers?: Record<string, string>,
): Promise<any> {
  try {
    const res = await fetch(url, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// SMARD publishes MWh per quarter hour for all of Germany; x4 gives average MW
async function getGrid(): Promise<{ ms: number; mw: number }[]> {
  const base = "https://www.smard.de/app/chart_data/410/DE";
  const index = await getJson(`${base}/index_quarterhour.json`);
  // Two weekly files, so a 48 h window still works just after a week boundary
  const starts: number[] = (index?.timestamps ?? []).slice(-2);
  const files = await Promise.all(
    starts.map((t) => getJson(`${base}/410_DE_quarterhour_${t}.json`)),
  );
  return files
    .flatMap((f) => f?.series ?? [])
    .filter((r: [number, number | null]) => r[1] !== null)
    .map((r: [number, number]) => ({ ms: r[0], mw: Math.round(r[1] * 4) }))
    .sort((a, b) => a.ms - b.ms);
}

// Outdoor noise sensors within 25 km of the city centre, one reading per sensor
async function getNoise() {
  const data = await getJson(
    `https://data.sensor.community/airrohr/v1/filter/area=${LAT},${LON},25`,
    { "User-Agent": "SmartEnvDashboard/1.0" },
  );
  const bySensor = new Map<number, any>();
  for (const item of Array.isArray(data) ? data : []) {
    if (item.location?.indoor) continue;
    const vals: Record<string, number> = {};
    for (const v of item.sensordatavalues ?? [])
      vals[v.value_type] = parseFloat(v.value);
    const laeq = vals.noise_LAeq;
    if (!(laeq >= 20 && laeq <= 130)) continue;
    const previous = bySensor.get(item.sensor.id);
    if (previous && previous.timestamp >= item.timestamp) continue;
    bySensor.set(item.sensor.id, {
      id: item.sensor.id,
      lat: parseFloat(item.location.latitude),
      lon: parseFloat(item.location.longitude),
      laeq: Number(laeq.toFixed(1)),
      lmax: vals.noise_LA_max ? Number(vals.noise_LA_max.toFixed(1)) : null,
      timestamp: item.timestamp,
    });
  }
  return [...bySensor.values()];
}

function median(values: number[]) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function cityHour(date: Date) {
  return Number(
    date.toLocaleString("en-GB", {
      timeZone: CITY_TZ,
      hour: "2-digit",
      hourCycle: "h23",
    }),
  );
}

// Assumed daily noise pattern (our assumption, not measured)
function noiseOffset(hour: number) {
  if ([8, 9, 17, 18, 19].includes(hour)) return 6.5;
  return hour >= 23 || hour <= 5 ? -8.5 : 0;
}

const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x)));

export async function GET(request: Request) {
  const requested = Number(
    new URL(request.url).searchParams.get("hours") || 24,
  );
  const hours = Number.isFinite(requested)
    ? Math.max(1, Math.min(48, Math.floor(requested)))
    : 24;
  const intervals = hours * 4;

  const point = `latitude=${LAT}&longitude=${LON}&past_days=2&forecast_days=1`;
  const [aq, wx, grid, stations] = await Promise.all([
    getJson(
      `https://air-quality-api.open-meteo.com/v1/air-quality?${point}&hourly=pm2_5,pm10,nitrogen_dioxide`,
    ),
    getJson(
      `https://api.open-meteo.com/v1/forecast?${point}&minutely_15=shortwave_radiation,temperature_2m`,
    ),
    getGrid(),
    getNoise(),
  ]);

  // Open-Meteo times are UTC unless a timezone is requested
  const aqTimes: string[] = aq?.hourly?.time ?? [];
  const wxTimes: string[] = wx?.minutely_15?.time ?? [];

  const nowMs = Math.floor(Date.now() / SLOT_MS) * SLOT_MS;
  const noiseNow = stations.length ? median(stations.map((s) => s.laeq)) : null;
  const nowOffset = noiseOffset(cityHour(new Date(nowMs)));

  const hourlySeries = [];
  for (let k = intervals - 1; k >= 0; k--) {
    const ms = nowMs - k * SLOT_MS;
    const date = new Date(ms);
    const iso = date.toISOString().slice(0, 16);
    const hourIso = iso.slice(0, 13) + ":00";
    const hour = cityHour(date);
    const mins = date.getUTCMinutes();
    const wave = intervals - k;
    const label = date.toLocaleString("en-GB", {
      timeZone: CITY_TZ,
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });

    const read = (
      values: any,
      i: number,
      fallback: number,
    ): [number, Source] =>
      i !== -1 && values?.[i] != null
        ? [values[i], "modelled"]
        : [Number(fallback.toFixed(1)), "simulated"];

    const a = aqTimes.indexOf(hourIso);
    const w = wxTimes.indexOf(iso);
    const [pm25, pm25Src] = read(
      aq?.hourly?.pm2_5,
      a,
      15.2 + Math.sin(wave * 0.25) * 3.8,
    );
    const [pm10, pm10Src] = read(
      aq?.hourly?.pm10,
      a,
      22.4 + Math.cos(wave * 0.25) * 4.5,
    );
    const [no2, no2Src] = read(
      aq?.hourly?.nitrogen_dioxide,
      a,
      27.5 + Math.sin(wave * 0.18) * 6.2,
    );
    const [solar, solarSrc] = read(
      wx?.minutely_15?.shortwave_radiation,
      w,
      hour >= 8 && hour <= 16 ? Math.sin(((hour - 8) / 8) * Math.PI) * 320 : 0,
    );
    const [temp, tempSrc] = read(
      wx?.minutely_15?.temperature_2m,
      w,
      6.5 + Math.sin(((hour - 7) / 24) * Math.PI * 2) * 2.5,
    );

    // Noise: only the current slot is a measurement; history is an estimate
    const base = noiseNow ?? 56.8 + nowOffset;
    const noiseDb = Number(
      Math.max(35, Math.min(88, base + noiseOffset(hour) - nowOffset)).toFixed(
        1,
      ),
    );
    const noiseSrc: Source =
      noiseNow === null ? "simulated" : k === 0 ? "measured" : "estimated";

    // Grid: latest published value at or before this slot, at most 24 h old
    let published: { ms: number; mw: number } | undefined;
    for (const g of grid) {
      if (g.ms > ms) break;
      published = g;
    }
    if (published && ms - published.ms > 24 * 3600 * 1000)
      published = undefined;
    const gridMw = published
      ? published.mw
      : Math.round(
          47200 + Math.sin(((hour + mins / 60 - 7) / 24) * Math.PI * 2) * 9200,
        );
    const gridSrc: Source = !published
      ? "simulated"
      : published.ms === ms
        ? "measured"
        : "delayed";

    // Waste: assumed fill rate after a 06:00 local collection
    const sinceCollection = ((hour - 6 + 24) % 24) + mins / 60;
    const wasteFillPct = Number(
      Math.min(96, 18 + sinceCollection * 3.1).toFixed(1),
    );

    hourlySeries.push({
      timestamp: `${label} Berlin`,
      hour: label.slice(-5),
      pm25,
      pm10,
      no2,
      solar,
      temp,
      noiseDb,
      gridMw,
      wasteFillPct,
      sources: {
        pm25: pm25Src,
        pm10: pm10Src,
        no2: no2Src,
        solar: solarSrc,
        temp: tempSrc,
        noiseDb: noiseSrc,
        gridMw: gridSrc,
        wasteFillPct: "simulated" as Source,
      },
    });
  }

  const latest = hourlySeries[hourlySeries.length - 1];

  // Scoring rules are design choices for this project, not an official index.
  // Air: worst pollutant counts; score reaches 0 at 5x the WHO guideline.
  const airRatio = Math.max(
    latest.pm25 / WHO.pm25,
    latest.pm10 / WHO.pm10,
    latest.no2 / WHO.no2,
  );
  const airScore = clamp(100 - (airRatio / 5) * 100);
  const noiseScore = clamp(100 - Math.max(0, latest.noiseDb - 40) * 2);
  const solarBonus = Math.min(15, Math.round(latest.solar / 40));
  const energyScore = clamp(
    100 - ((latest.gridMw - 36000) / 32000) * 60 + solarBonus,
  );
  const wasteScore = clamp(100 - latest.wasteFillPct);
  const csi = Math.round(
    0.3 * airScore + 0.25 * noiseScore + 0.25 * energyScore + 0.2 * wasteScore,
  );

  const note = (src: Source) =>
    src === "simulated" ? " (Based on simulated data.)" : "";
  const decisions: {
    pillar: string;
    priority: string;
    title: string;
    action: string;
  }[] = [];

  if (latest.noiseDb > 65) {
    decisions.push({
      pillar: "Acoustic",
      priority: "HIGH",
      title: "Noise Threshold Exceeded",
      action: `Ambient noise at ${latest.noiseDb} dB(A), above the 65 dB project limit. Consider traffic calming.${note(latest.sources.noiseDb)}`,
    });
  }
  const pollutants = [
    {
      name: "PM2.5",
      value: latest.pm25,
      limit: WHO.pm25,
      src: latest.sources.pm25,
    },
    {
      name: "PM10",
      value: latest.pm10,
      limit: WHO.pm10,
      src: latest.sources.pm10,
    },
    { name: "NO2", value: latest.no2, limit: WHO.no2, src: latest.sources.no2 },
  ];
  for (const p of pollutants) {
    if (p.value <= p.limit) continue;
    decisions.push({
      pillar: "Air Quality",
      priority: p.value > 2 * p.limit ? "HIGH" : "MEDIUM",
      title: `Elevated ${p.name}`,
      action: `${p.name} at ${p.value} µg/m³, above the WHO 24-hour guideline of ${p.limit}. Watch the trend and consider a public advisory.${note(p.src)}`,
    });
  }
  if (latest.gridMw > 52000 && latest.solar < 100) {
    decisions.push({
      pillar: "Energy",
      priority: "MEDIUM",
      title: "High National Grid Load, Low Sunlight",
      action: `German grid load at ${latest.gridMw.toLocaleString("en-GB")} MW. Defer municipal EV charging to off-peak hours.${note(latest.sources.gridMw)}`,
    });
  }
  if (latest.wasteFillPct >= 75) {
    decisions.push({
      pillar: "Waste",
      priority: latest.wasteFillPct >= 85 ? "HIGH" : "MEDIUM",
      title: "Container Capacity Alert",
      action: `Bin fill level reached ${latest.wasteFillPct}%. Schedule an extra collection.${note("simulated")}`,
    });
  }
  if (decisions.length === 0) {
    decisions.push({
      pillar: "System-Wide",
      priority: "OPTIMAL",
      title: "No Alert Thresholds Crossed",
      action: "Maintain standard operations.",
    });
  }

  return NextResponse.json({
    updatedAt:
      new Date().toLocaleTimeString("en-GB", { timeZone: CITY_TZ }) + " Berlin",
    csi,
    scores: { airScore, noiseScore, energyScore, wasteScore },
    latest,
    hourlySeries,
    liveNoiseStations: stations.slice(0, 12),
    noiseSensorCount: stations.length,
    decisions,
  });
}
