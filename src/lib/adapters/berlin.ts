import "server-only";
import smardFixture from "../../../data/berlin/smard_fallback.json";
import type { Mode, Observation, Pollutant, Reading } from "@/types/observatory";
import { HOUR, rollingAir } from "@/lib/scoring";
import { json, latest, reading, timestamps, ttl } from "./shared";

const LAT = 52.52;
const LON = 13.405;
const AIR = "https://air-quality-api.open-meteo.com/v1/air-quality";
const WEATHER = "https://api.open-meteo.com/v1/forecast";
const NOISE = "https://data.sensor.community/airrohr/v1/filter/area=52.52,13.405,25";
const SMARD = "https://www.smard.de/en/energy-data-compact/electricity";
const point = "latitude=52.52&longitude=13.405&past_days=3&forecast_days=1&timezone=GMT";
const berlin = "Central Berlin model grid";
const national = "Germany national grid";
const airKeys = { pm25: "pm2_5", pm10: "pm10", no2: "nitrogen_dioxide" } as const;
type MeteoSeries = { time: string[] } & Partial<Record<typeof airKeys[Pollutant] | "us_aqi" | "shortwave_radiation" | "temperature_2m", (number | null)[]>>;
type GridPoint = [number, number | null];
interface NoiseSensor {
  timestamp?: string;
  sensor?: { id: number };
  location?: { latitude: string | number; longitude: string | number; indoor?: number | string | boolean };
  sensordatavalues?: { value_type: string; value: string | number }[];
}

const getAir = ttl(5 * 60_000, async () => (await json<{ hourly?: MeteoSeries }>(
  AIR + "?" + point + "&hourly=pm2_5,pm10,nitrogen_dioxide,us_aqi",
))?.hourly);
const getWeather = ttl(5 * 60_000, async () => (await json<{ minutely_15?: MeteoSeries }>(
  WEATHER + "?" + point + "&minutely_15=shortwave_radiation,temperature_2m",
))?.minutely_15);

const getGrid = ttl(5 * 60_000, async () => {
  const endpoint = process.env.SMARD_ENDPOINT;
  let points: GridPoint[];
  let multiplier = 1;
  if (endpoint) {
    const response = await json<{ series?: GridPoint[]; unit?: string }>(endpoint);
    points = response?.series ?? [];
    multiplier = response?.unit === "MWh" ? 4 : 1;
  } else {
    const base = "https://www.smard.de/app/chart_data/410/DE";
    const index = await json<{ timestamps?: number[] }>(base + "/index_quarterhour.json");
    const files = await Promise.all((index?.timestamps ?? []).slice(-2).map((ms) =>
      json<{ series?: GridPoint[] }>(base + "/410_DE_quarterhour_" + ms + ".json"),
    ));
    points = files.flatMap((file) => file?.series ?? []);
    multiplier = 4;
  }
  const series = new Map<number, Reading>();
  for (const [ms, value] of points) {
    if (!Number.isFinite(ms) || typeof value !== "number" || !Number.isFinite(value) || value <= 0) continue;
    series.set(ms, reading(value * multiplier, ms, {
      cadence: "15-min", provenance: "DELAYED", source: "SMARD filter 410", geography: national, url: SMARD,
    }));
  }
  return series;
});

function distanceKm(lat: number, lon: number) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const a = Math.sin(radians(lat - LAT) / 2) ** 2
    + Math.cos(radians(LAT)) * Math.cos(radians(lat)) * Math.sin(radians(lon - LON) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

const getNoise = ttl(60_000, async () => {
  const data = await json<NoiseSensor[]>(NOISE, { "User-Agent": "SmartEnvObservatory/2.0" });
  const sensors = new Map<number, { value: number; ms: number }>();
  for (const item of Array.isArray(data) ? data : []) {
    const id = item.sensor?.id;
    const location = item.location;
    if (id === undefined || !location || ![undefined, false, 0, "0"].includes(location.indoor)) continue;
    const distance = distanceKm(Number(location.latitude), Number(location.longitude));
    if (!Number.isFinite(distance) || distance > 25) continue;
    const value = Number(item.sensordatavalues?.find((entry) => entry.value_type === "noise_LAeq")?.value);
    if (!(value >= 20 && value <= 130) || !item.timestamp) continue;
    const stamp = item.timestamp.replace(" ", "T");
    const ms = Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(stamp) ? stamp : stamp + "Z");
    if (!Number.isFinite(ms) || ms > Date.now() || (sensors.get(id)?.ms ?? 0) >= ms) continue;
    sensors.set(id, { value, ms });
  }
  const list = [...sensors.values()].sort((a, b) => a.value - b.value);
  if (!list.length) return undefined;
  const middle = Math.floor(list.length / 2);
  const value = list.length % 2 ? list[middle].value : (list[middle - 1].value + list[middle].value) / 2;
  return reading(Math.round(value * 10) / 10, Math.min(...list.map((item) => item.ms)), {
    cadence: "snapshot", provenance: "MEASURED", geography: "Outdoor sensors within 25 km of central Berlin",
    source: "Sensor.Community median (" + list.length + " sensors)", url: "https://sensor.community/",
  });
});

const localHour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "numeric", hourCycle: "h23" });
const hourAt = (ms: number) => Number(localHour.format(ms)) + new Date(ms).getUTCMinutes() / 60;
const wave = (ms: number, period: number) => Math.sin(ms / HOUR * Math.PI * 2 / period);
const fixture = (value: number, ms: number, source: string, cadence: Reading["cadence"], geography = berlin) =>
  reading(Math.round(value * 10) / 10, ms, { cadence, source, geography, provenance: "SIMULATED" });

function timeIndex(series: MeteoSeries | undefined) {
  return new Map(series?.time.map((time, i) => [Date.parse(time + "Z"), i]));
}

function meteo(series: MeteoSeries | undefined, key: keyof Omit<MeteoSeries, "time">, index: Map<number, number>,
  ms: number, cadence: "hourly" | "15-min", url: string) {
  const i = index.get(ms);
  const value = i === undefined ? null : series?.[key]?.[i];
  return typeof value === "number" && Number.isFinite(value) ? reading(value, ms, {
    cadence, provenance: "MODELLED", source: cadence === "hourly" ? "Open-Meteo / CAMS" : "Open-Meteo weather",
    geography: berlin, url,
  }) : undefined;
}

export async function berlinAdapter(end: number, slots: number, mode: Mode) {
  const [airResult, wxResult, gridResult, noiseResult] = mode === "snapshot"
    ? await Promise.allSettled([getAir(), getWeather(), getGrid(), getNoise()])
    : [];
  const air = airResult?.status === "fulfilled" ? airResult.value : undefined;
  const wx = wxResult?.status === "fulfilled" ? wxResult.value : undefined;
  const grid = gridResult?.status === "fulfilled" ? gridResult.value : new Map<number, Reading>();
  const noise = noiseResult?.status === "fulfilled" ? noiseResult.value : undefined;
  const ai = timeIndex(air);
  const wi = timeIndex(wx);
  const airValue = (ms: number, key: Pollutant) => {
    const midpoint = { pm25: 15.2, pm10: 22.4, no2: 27.5 }[key];
    const spread = { pm25: 3.8, pm10: 4.5, no2: 6.2 }[key];
    return meteo(air, airKeys[key], ai, ms, "hourly", AIR)
      ?? fixture(midpoint + spread * wave(ms, key === "no2" ? 31 : 27), ms, "Berlin air fixture", "hourly");
  };
  const rows: Observation[] = timestamps(end, slots).map((ms) => {
    const h = hourAt(ms);
    const whole = Math.floor(h);
    const hourly = Math.floor(ms / HOUR) * HOUR;
    const exact = grid.get(ms);
    const lastPublished = ms === end ? latest(grid, ms) : undefined;
    const load = smardFixture.hourlyMw[whole] + (h - whole)
      * (smardFixture.hourlyMw[(whole + 1) % 24] - smardFixture.hourlyMw[whole]);
    const sunshine = h > 8 && h < 16 ? 320 * Math.sin((h - 8) * Math.PI / 8) : 0;
    const ambient = h >= 23 || h < 6 ? 48.3 : (h >= 17 && h < 20) || (h >= 8 && h < 10) ? 63.3 : 56.8;
    return {
      city: "berlin", timestamp: new Date(ms).toISOString(), gaps: {}, air24: rollingAir(ms, airValue),
      readings: {
        pm25: airValue(hourly, "pm25"), pm10: airValue(hourly, "pm10"), no2: airValue(hourly, "no2"),
        aqi: meteo(air, "us_aqi", ai, hourly, "hourly", AIR),
        noiseDay: (ms === end ? noise : undefined) ?? fixture(ambient + 2 * wave(ms, 7), ms, "Berlin diurnal noise fixture", "15-min"),
        grid: exact ?? lastPublished ?? fixture(load, ms, smardFixture.source, "15-min", national),
        sun: meteo(wx, "shortwave_radiation", wi, ms, "15-min", WEATHER) ?? fixture(sunshine, ms, "Berlin irradiance fixture", "15-min"),
        temperature: meteo(wx, "temperature_2m", wi, ms, "15-min", WEATHER)
          ?? fixture(6.5 + 2.5 * Math.sin((h - 7) / 24 * Math.PI * 2), ms, "Berlin weather fixture", "15-min"),
        waste: fixture(Math.min(96, 18 + ((h + 18) % 24) * 3.1), ms, "District bin fill model · 06:00 collection", "15-min", "Simulated Berlin district"),
      },
    };
  });
  return { rows, context: [] as Reading[], monthlyNoise: undefined };
}
