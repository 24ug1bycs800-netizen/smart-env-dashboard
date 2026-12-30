import "server-only";
import { read, utils } from "xlsx";
import { gridMissingAt, HOUR } from "@/lib/scoring";
import { json, reading, ttl, type Series } from "./shared";

const AIR = "https://air-quality-api.open-meteo.com/v1/air-quality";
const WEATHER = "https://api.open-meteo.com/v1/forecast";
const point = "latitude=12.9084&longitude=77.5864&past_days=3&forecast_days=1&timeformat=unixtime&timezone=GMT";
const airFields = { pm25: "pm2_5", pm10: "pm10", no2: "nitrogen_dioxide", aqi: "us_aqi" } as const;
const weatherFields = { sun: "shortwave_radiation", temperature: "temperature_2m" } as const;

async function hourlyFeed<Key extends string>(
  endpoint: string,
  fields: Record<Key, string>,
  source: string,
  allowNegative?: Key,
) {
  type HourlyResponse = { hourly?: { time?: number[] } & Record<string, (number | null)[] | undefined> };
  const hourly = (await json<HourlyResponse>(endpoint + "?" + point + "&hourly=" + Object.values(fields).join(",")))?.hourly;
  return Object.fromEntries((Object.keys(fields) as Key[]).map((metric) => {
    const series: Series = new Map();
    const times = Array.isArray(hourly?.time) ? hourly.time : [];
    times.forEach((seconds, index) => {
      const value = hourly?.[fields[metric]]?.[index];
      if (!Number.isFinite(seconds) || typeof value !== "number" || !Number.isFinite(value)
        || (value < 0 && metric !== allowNegative)) return;
      series.set(seconds * 1000, reading(value, seconds * 1000, {
        cadence: "hourly", provenance: "MODELLED", source, url: endpoint, geography: "Model grid near BTM Layout",
      }));
    });
    return [metric, series];
  })) as Record<Key, Series>;
}

export const getBtmAir = ttl(5 * 60_000, () => hourlyFeed(AIR, airFields, "Open-Meteo / CAMS"));
export const getBtmWeather = ttl(5 * 60_000, () =>
  hourlyFeed<keyof typeof weatherFields>(WEATHER, weatherFields, "Open-Meteo weather", "temperature"));

const workbookDirectory = "https://loadcurve.kptcl.net/LoadCurveUpload/";
const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const istOffset = 5.5 * HOUR;
const workbookLimit = 2_000_000;

function loadWorkbook(buffer: ArrayBuffer, date: number, url: string): Series {
  const magic = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (buffer.byteLength < magic.length || buffer.byteLength > workbookLimit
    || new Uint8Array(buffer, 0, magic.length).some((byte, index) => byte !== magic[index])) {
    return new Map();
  }
  const workbook = read(buffer, { type: "array", sheetRows: 70 });
  const sheet = workbook.Sheets["LOAD CURVE"];
  if (!sheet) return new Map();
  const rows = utils.sheet_to_json<(string | number | null)[]>(sheet, { header: 1, defval: null, blankrows: true });
  const header = rows.findIndex((row) => row.some((value, column) =>
    String(value).trim().toUpperCase() === "TIME" && String(row[column + 1]).trim().toUpperCase() === "LOAD"
      && String(row[column + 2]).trim().toUpperCase() === "FREQUENCY"));
  if (header < 0) return new Map();
  const timeColumn = rows[header].findIndex((value) => String(value).trim().toUpperCase() === "TIME");
  const series: Series = new Map();
  for (const row of rows.slice(header + 1)) {
    const hour = row[timeColumn];
    const mw = row[timeColumn + 1];
    if (typeof hour !== "number" || !Number.isInteger(hour) || hour < 0 || hour > 23
      || typeof mw !== "number" || !Number.isFinite(mw) || mw <= 0) continue;
    const at = date - istOffset + hour * HOUR;
    if (gridMissingAt(at)) continue;
    series.set(at, reading(mw, at, {
      cadence: "hourly", provenance: "DELAYED", source: "KPTCL published load curve",
      geography: "Karnataka state grid", url,
    }));
  }
  return series;
}

async function publicGet(url: string) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error("KPTCL source unavailable");
  return response;
}

export const getKarnatakaLoad = ttl(10 * 60_000, async (): Promise<Series> => {
  try {
    const page = await (await publicGet(workbookDirectory + "lcdownloadview.asp")).text();
    const link = page.match(/href=["']\/LoadCurveUpload\/data\/D(\d{1,2})([A-Z]{3})(\d{4})\.xls["']/i);
    if (!link) return new Map();
    const [, day, monthName, year] = link;
    const month = months.indexOf(monthName.toUpperCase());
    const date = Date.UTC(Number(year), month, Number(day));
    const calendar = new Date(date);
    if (month < 0 || calendar.getUTCDate() !== Number(day) || date - istOffset > Date.now()) return new Map();
    const downloads = await Promise.allSettled([0, 1, 2].map(async (daysAgo) => {
      const stamp = date - daysAgo * 24 * HOUR;
      const calendar = new Date(stamp);
      const shortDate = String(calendar.getUTCDate()).padStart(2, "0") + months[calendar.getUTCMonth()] + calendar.getUTCFullYear();
      const response = await publicGet(workbookDirectory + "data/D" + shortDate + ".xls");
      if (Number(response.headers.get("content-length")) > workbookLimit) return new Map<number, never>();
      return loadWorkbook(await response.arrayBuffer(), stamp, response.url);
    }));
    return new Map(downloads.flatMap((result) => result.status === "fulfilled" ? [...result.value] : []));
  } catch {
    return new Map();
  }
});
