import "server-only";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { strFromU8, unzipSync } from "fflate";
import type { Mode, Observation, Pollutant, Reading } from "@/types/observatory";
import { gridMissingAt, HOUR, POLLUTANTS, rollingAir } from "@/lib/scoring";
import { getBtmAir, getBtmWeather, getKarnatakaLoad } from "./bengaluru-feeds";
import { json, latest, reading, type Series, timestamps, ttl } from "./shared";

type CsvRecord = Record<string, string | undefined>;
const KSPCB = "https://kspcb.karnataka.gov.in/environmental-monitoring/noise";
const normalize = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g, "");
const archiveFile = "Bengaluru-Data.zip";
const root = process.cwd();
const directory = path.join(root, "data", "bengaluru");

const getArchive = ttl(5 * 60_000, async () => {
  const files = new Map<string, string>();
  for (const zip of [path.join(directory, archiveFile), path.join(root, archiveFile)]) {
    try {
      const bytes = await readFile(/* turbopackIgnore: true */ zip);
      const entries = unzipSync(bytes, { filter: (file) => /\.csv$/i.test(file.name) && file.originalSize < 12_000_000 });
      for (const [name, value] of Object.entries(entries)) {
        files.set(path.basename(name.replaceAll("\\", "/")).toLowerCase(), strFromU8(value));
      }
    } catch {
      // Extracted CSVs and deterministic fallbacks can operate without a ZIP.
    }
  }
  try {
    const names = await readdir(directory, { recursive: true });
    for (const name of names.sort()) {
      if (!/\.csv$/i.test(name)) continue;
      const value = await readFile(/* turbopackIgnore: true */ path.join(directory, name), "utf8").catch(() => undefined);
      if (value !== undefined) files.set(path.basename(name).toLowerCase(), value);
    }
  } catch {
    // The ZIP can also be provided at the project root.
  }
  return files;
});

function rows(files: Map<string, string>, name: string): CsvRecord[] {
  const value = files.get(name.toLowerCase());
  if (!value) return [];
  try {
    return parse(value, {
      columns: (headers: string[]) => headers.map(normalize), skip_empty_lines: true, bom: true, trim: true,
    }) as CsvRecord[];
  } catch {
    return [];
  }
}

function field(row: CsvRecord, ...keys: string[]) {
  return keys.map((key) => row[normalize(key)]).find((value) => value !== undefined && value !== "");
}

function number(row: CsvRecord, ...keys: string[]) {
  const value = field(row, ...keys);
  if (value === undefined) return undefined;
  const result = Number(value);
  return Number.isFinite(result) ? result : undefined;
}

function ms(row: CsvRecord, endpoint: "start" | "end") {
  const date = field(row, endpoint, endpoint + "_ist",
    ...(endpoint === "start" ? ["timestamp", "datetime", "time", "date"] : []));
  if (!date) return NaN;
  return Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(date) ? date + "T00:00:00+05:30" : date);
}

function sourceReading(row: CsvRecord, value: number, time: number, cadence: Reading["cadence"],
  provenance: Reading["provenance"], source: string, geography: string) {
  const publication = Date.parse(field(row, "published", "published_ist", "published_at") ?? "");
  return reading(value, time, {
    cadence, provenance, source,
    publishedAt: Number.isFinite(publication) ? new Date(publication).toISOString() : undefined,
    geography: field(row, "geography", "area", "station") ?? geography,
    url: field(row, "url", "source_url", "link"),
  });
}

function valid(row: CsvRecord) {
  return !/incomplete|missing|invalid|gap/i.test(field(row, "quality", "status") ?? "");
}

const aliases: Record<Pollutant, string[]> = {
  pm25: ["pm25", "pm2_5", "pm25_ug_m3"], pm10: ["pm10", "pm10_ug_m3"], no2: ["no2", "nitrogen_dioxide", "no2_ug_m3"],
};

const loadData = ttl(5 * 60_000, async () => {
  const files = await getArchive();
  const air: Record<Pollutant, Series> = { pm25: new Map(), pm10: new Map(), no2: new Map() };
  for (const row of rows(files, "air-hourly-model.csv")) {
    const at = ms(row, "start");
    if (!Number.isFinite(at) || !valid(row)) continue;
    const metric = normalize(field(row, "metric", "pollutant", "parameter") ?? "");
    for (const p of POLLUTANTS) {
      const value = metric ? (aliases[p].map(normalize).includes(metric) ? number(row, "value", "mean") : undefined)
        : number(row, ...aliases[p]);
      if (value === undefined || value < 0) continue;
      air[p].set(at, sourceReading(row, value, at, "hourly", "MODELLED", "Open-Meteo / CAMS archive", "Bengaluru model grid"));
    }
  }
  const airSnapshots: Record<Pollutant, Series> = { pm25: new Map(), pm10: new Map(), no2: new Map() };
  for (const row of rows(files, "air-current-model-snapshots.csv")) {
    const at = ms(row, "start");
    const value = number(row, "value");
    const metric = normalize(field(row, "metric", "pollutant", "parameter") ?? "");
    const pollutant = POLLUTANTS.find((p) => aliases[p].map(normalize).includes(metric));
    if (!pollutant || !Number.isFinite(at) || value === undefined || value < 0 || !valid(row)) continue;
    airSnapshots[pollutant].set(at, sourceReading(row, value, at, "hourly", "MODELLED", "Open-Meteo / CAMS archived snapshot", "Bengaluru model grid"));
  }
  const daily: Record<Pollutant, Series> = { pm25: new Map(), pm10: new Map(), no2: new Map() };
  for (const row of rows(files, "air-daily-means.csv")) {
    const end = ms(row, "end");
    if (!Number.isFinite(end) || !valid(row)) continue;
    const covers = number(row, "hours_covered", "hours_available");
    if (covers !== undefined && covers < 24) continue;
    const metric = normalize(field(row, "metric", "pollutant", "parameter") ?? "");
    for (const p of POLLUTANTS) {
      const value = metric ? (aliases[p].map(normalize).includes(metric) ? number(row, "value", "mean") : undefined)
        : number(row, ...aliases[p]);
      if (value !== undefined && value >= 0) {
        const periodStart = ms(row, "start");
        daily[p].set(end, {
          ...sourceReading(row, value, end, "daily", "MODELLED", "CAMS complete IST daily mean", "Bengaluru model grid"),
          periodStart: Number.isFinite(periodStart) ? new Date(periodStart).toISOString() : undefined,
        });
      }
    }
  }
  const day: Series = new Map();
  const night: Series = new Map();
  for (const row of rows(files, "noise-monthly-kspcb.csv")) {
    const station = field(row, "area", "station", "location") ?? "BTM Layout";
    const end = ms(row, "end");
    if (!/btm\s*layout/i.test(station) || !valid(row) || !Number.isFinite(end)) continue;
    const metric = normalize(field(row, "metric", "parameter") ?? "");
    const periodStart = ms(row, "start");
    const put = (series: Series, label: string, value: number | undefined) => {
      if (value === undefined || value < 20 || value > 130) return;
      series.set(end, {
        ...sourceReading(row, value, end, "monthly", "MEASURED", "KSPCB BTM Layout " + label + " Leq", station),
        periodStart: Number.isFinite(periodStart) ? new Date(periodStart).toISOString() : undefined,
      });
    };
    put(day, "day", metric === "dayleq" ? number(row, "value") : number(row, "noise_day_db", "day_leq", "day_db"));
    put(night, "night", metric === "nightleq" ? number(row, "value") : number(row, "noise_night_db", "night_leq", "night_db"));
  }
  const grid: Series = new Map();
  for (const row of rows(files, "power-karnataka-load-workbooks.csv")) {
    const at = ms(row, "start");
    const metric = normalize(field(row, "metric", "parameter") ?? "");
    const value = metric === "demand" ? number(row, "value") : number(row, "demand_mw", "grid_mw", "load_mw");
    if (!Number.isFinite(at) || value === undefined || value <= 0 || !valid(row) || gridMissingAt(at)) continue;
    grid.set(at, sourceReading(row, value, at, "hourly", "DELAYED", "KPTCL workbook hourly demand", "Karnataka state"));
  }
  for (const row of rows(files, "power-regional-sldc-snapshot.csv")) {
    const at = ms(row, "start");
    const value = number(row, "value", "demand_mw");
    if (normalize(field(row, "area") ?? "") !== "karnataka" || normalize(field(row, "metric") ?? "") !== "demand"
      || !Number.isFinite(at) || value === undefined || value <= 0 || !valid(row) || gridMissingAt(at)) continue;
    grid.set(at, sourceReading(row, value, at, "snapshot", "DELAYED", "Karnataka SLDC demand snapshot", "Karnataka state"));
  }
  const context: Reading[] = [];
  for (const hours of [3, 6, 24]) {
    const record = rows(files, "power-karnataka-" + hours + "h-means.csv").filter(valid).at(-1);
    if (!record) continue;
    const end = ms(record, "end");
    const value = number(record, "mean_of_reported_points_mw", "mean_mw");
    if (Number.isFinite(end) && value !== undefined && value > 0) {
      context.push(sourceReading(record, value, end, hours === 24 ? "daily" : "hourly", "DELAYED",
        "KPTCL " + hours + "-hour reported-point mean (MW)", "Karnataka state"));
    }
  }
  const sun: Series = new Map();
  for (const row of rows(files, "sunlight-bengaluru-model.csv")) {
    const at = ms(row, "end");
    const value = number(row, "value", "irradiance", "shortwave_radiation");
    if (!Number.isFinite(at) || value === undefined || value < 0 || !valid(row)) continue;
    sun.set(at, sourceReading(row, value, at, "hourly", "MODELLED", "Open-Meteo irradiance archive", "Bengaluru model grid"));
  }
  const annual: Series = new Map();
  for (const row of rows(files, "waste-bbmp-fy2023-24.csv")) {
    const at = ms(row, "end");
    const value = number(row, "value", "generated_t_day");
    const metric = normalize(field(row, "metric") ?? "generated");
    if (metric !== "generated" || !Number.isFinite(at) || value === undefined || value < 0 || !valid(row)) continue;
    const start = ms(row, "start");
    annual.set(at, {
      ...sourceReading(row, value, at, "annual", "ANCHOR", "BBMP FY 2023–24 waste generated (t/day)", "BBMP municipality"),
      periodStart: Number.isFinite(start) ? new Date(start).toISOString() : undefined,
    });
  }
  return { air, airSnapshots, daily, day, night, grid, sun, annual, context };
});

const getOpenAQ = ttl(15 * 60_000, async (): Promise<Reading[]> => {
  const key = process.env.OPENAQ_API_KEY;
  if (!key) return [];
  const base = "https://api.openaq.org/v3/locations";
  const headers = { "X-API-Key": key };
  type Sensor = { id: number; parameter: { name: string; units: string } };
  type Location = { id: number; name: string; sensors: Sensor[] };
  const result = await json<{ results: Location[] }>(base + "?coordinates=12.9084,77.5864&radius=5000&limit=10", headers);
  const location = result?.results.find((entry) => entry.sensors?.some((sensor) => normalize(sensor.parameter.name) === "pm25"));
  if (!location) return [];
  const url = base + "/" + location.id + "/latest";
  const data = await json<{ results: { sensorsId: number; value: number; datetime: { utc: string } }[] }>(url, headers);
  const sample = data?.results.find((entry) => location.sensors.some((sensor) =>
    sensor.id === entry.sensorsId && normalize(sensor.parameter.name) === "pm25" && /[µμu]g/i.test(sensor.parameter.units)));
  const at = Date.parse(sample?.datetime.utc ?? "");
  if (!sample || !Number.isFinite(at) || !Number.isFinite(sample.value) || sample.value < 0 || at > Date.now()) return [];
  return [reading(sample.value, at, {
    cadence: "snapshot", provenance: "MEASURED", source: "OpenAQ nearby station PM2.5 (µg/m³)",
    geography: location.name, url: "https://explore.openaq.org/locations/" + location.id,
  })];
});

export async function bengaluruAdapter(end: number, slots: number, mode: Mode) {
  const snapshot = mode === "snapshot";
  const [data, enrichment, liveAir, liveWeather, publishedGrid] = await Promise.all([
    loadData(), snapshot ? getOpenAQ() : [], snapshot ? getBtmAir() : undefined, snapshot ? getBtmWeather() : undefined,
    snapshot ? getKarnatakaLoad() : undefined,
  ]);
  const fixture = (value: number, at: number, source: string, geography: string, cadence: Reading["cadence"] = "15-min") =>
    reading(Math.round(value * 10) / 10, at, { cadence, provenance: "SIMULATED", source, geography });
  const lastAir = Object.fromEntries(POLLUTANTS.map((pollutant) => [
    pollutant, latest(new Map([...data.air[pollutant], ...data.airSnapshots[pollutant], ...(liveAir?.[pollutant] ?? [])]), end),
  ])) as Partial<Record<Pollutant, Reading>>;
  const gridSeries = new Map([...data.grid, ...(publishedGrid ?? [])]);
  const lastSun = latest(new Map([...data.sun, ...(liveWeather?.sun ?? [])]), end);
  const airValue = (at: number, pollutant: Pollutant) => liveAir?.[pollutant].get(at) ?? data.air[pollutant].get(at)
    ?? (!liveAir?.[pollutant].size && !data.air[pollutant].size && !data.airSnapshots[pollutant].size
      ? fixture({ pm25: 18, pm10: 37, no2: 21 }[pollutant] + 4 * Math.sin(at / HOUR / 4), at,
        "Bengaluru air fixture", "Simulated Bengaluru grid", "hourly") : undefined);
  const airAtSlot = (at: number, pollutant: Pollutant) => {
    const hourly = Math.floor(at / HOUR) * HOUR;
    return liveAir?.[pollutant].get(hourly) ?? data.air[pollutant].get(hourly)
      ?? data.airSnapshots[pollutant].get(at) ?? airValue(hourly, pollutant);
  };
  const reportEnd = Date.parse("2026-10-31T18:30:00Z");
  const reportStart = "2026-09-30T18:30:00.000Z";
  const fallbackNoise = (value: number, label: string) => ({
    ...reading(value, reportEnd, {
      cadence: "monthly", provenance: "MEASURED", source: "KSPCB October 2026 " + label + " Leq · reference",
      geography: "BTM Layout", url: KSPCB,
    }), periodStart: reportStart,
  });
  const rows: Observation[] = timestamps(end, slots).map((at) => {
    const hourly = Math.floor(at / HOUR) * HOUR;
    const hourIST = (hourly / HOUR + 5.5) % 24 + (at - hourly) / HOUR;
    const bin = 25 + ((hourIST + 17) % 24) * 2.6;
    const missingGridDay = gridMissingAt(at);
    const recentGrid = latest(gridSeries, at);
    const gridAge = recentGrid ? at - Date.parse(recentGrid.at) : Infinity;
    const exactGrid = !missingGridDay && recentGrid && gridAge < (recentGrid.cadence === "hourly" ? HOUR : 1)
      ? recentGrid : undefined;
    const delayedGrid = !missingGridDay && at === end && mode === "snapshot" ? recentGrid : undefined;
    const grid = exactGrid || delayedGrid || (!missingGridDay && !gridSeries.size
      ? fixture(13200 + 3100 * Math.sin((hourIST - 7) * Math.PI / 12), at, "Karnataka demand fixture", "Simulated Karnataka grid") : undefined);
    const freshSun = liveWeather?.sun.get(hourly) ?? data.sun.get(hourly);
    const sunFixture = hourIST > 6 && hourIST < 18 ? 680 * Math.sin((hourIST - 6) * Math.PI / 12) : 0;
    // A complete 24-hour mean uses one model feed when the current frame is in that feed.
    const air24 = rollingAir(at, (stamp, pollutant) => liveAir?.[pollutant].has(hourly)
      ? liveAir[pollutant].get(stamp) : airValue(stamp, pollutant));
    for (const p of POLLUTANTS) {
      const daily = latest(data.daily[p], at);
      if ((!air24[p] || air24[p]?.provenance === "SIMULATED") && daily && at - Date.parse(daily.at) < 24 * HOUR) air24[p] = daily;
    }
    const pm25 = airAtSlot(at, "pm25");
    const latestSnapshot = snapshot && at === end;
    const gaps: Observation["gaps"] = {};
    if (!pm25) gaps.air = latestSnapshot && lastAir.pm25
      ? "Current PM2.5 unavailable. Showing the last available reading." : "Hourly PM2.5 observation missing";
    if (missingGridDay) gaps.energy = "Karnataka workbook gap · 24 Dec 2026 (IST)";
    else if (!grid) gaps.energy = "Karnataka demand observation missing";
    return {
      city: "bengaluru", timestamp: new Date(at).toISOString(), gaps, air24,
      readings: {
        pm25: pm25 ?? (latestSnapshot ? lastAir.pm25 : undefined),
        pm10: airAtSlot(at, "pm10") ?? (latestSnapshot ? lastAir.pm10 : undefined),
        no2: airAtSlot(at, "no2") ?? (latestSnapshot ? lastAir.no2 : undefined),
        aqi: liveAir?.aqi.get(hourly),
        noiseDay: latest(data.day, at) ?? (!data.day.size && at >= reportEnd ? fallbackNoise(65.7, "day") : undefined),
        noiseNight: latest(data.night, at) ?? (!data.night.size && at >= reportEnd ? fallbackNoise(61, "night") : undefined),
        grid,
        sun: freshSun ?? (latestSnapshot ? lastSun : undefined)
          ?? (!data.sun.size && !liveWeather?.sun.size ? fixture(sunFixture, at, "Bengaluru irradiance fixture", "Simulated Bengaluru grid", "hourly") : undefined),
        temperature: liveWeather?.temperature.get(hourly),
        waste: fixture(bin, at, "District bin-fill model · 07:00 collection", "Simulated BTM Layout district"),
        annualWaste: latest(data.annual, at) ?? (!data.annual.size ? reading(5500, Date.parse("2024-03-31T18:30:00Z"), {
          cadence: "annual", provenance: "ANCHOR", source: "BBMP FY 2023–24 estimate · archive reference (t/day)",
          geography: "BBMP municipality", periodStart: "2023-03-31T18:30:00.000Z",
        }) : undefined),
      },
    };
  });
  const monthlyNoise = [...new Set([...data.day.keys(), ...data.night.keys()])].filter((at) => at <= end)
    .sort((first, second) => first - second)
    .map((at) => ({ at: new Date(at).toISOString(), day: data.day.get(at), night: data.night.get(at) }));
  return { rows, context: [...data.context.filter((item) => Date.parse(item.at) <= end), ...enrichment], monthlyNoise };
}
