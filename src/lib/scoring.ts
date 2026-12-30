import type {
  Alert, Badge, City, CsvRow, Evaluation, Levers, Metric, Mode, Observation,
  Pillar, Pollutant, Reading,
} from "@/types/observatory";

export const CITIES = {
  berlin: { name: "Berlin", area: "Central Berlin · Germany", tz: "Europe/Berlin", point: "52.5200° N, 13.4050° E" },
  bengaluru: { name: "Bengaluru", area: "BTM Layout · India", tz: "Asia/Kolkata", point: "12.9084° N, 77.5864° E" },
};
export const PILLARS = ["air", "noise", "energy", "waste"] as const;
export const WHO = { pm25: 15, pm10: 45, no2: 25 };
export const POLLUTANTS = ["pm25", "pm10", "no2"] as const;
const pollutantNames = { pm25: "PM2.5", pm10: "PM10", no2: "NO₂" };
export const LIMITS = { berlinNoise: 65, day: 55, night: 45, grid: 52000, sunlight: 100, waste: 75 };
export const WEIGHTS = { air: .30, noise: .25, energy: .25, waste: .20 };
export const SENSITIVITY = { air: .30, noise: .20, energy: .25, waste: .25 };
export const PRECEDENCE: Badge[] = ["GAP", "BREACH", "WATCH", "STALE", "ANCHOR", "DELAYED", "MODELLED", "SIMULATED", "MEASURED", "OK"];
export const SLOT = 15 * 60 * 1000;
export const HOUR = 4 * SLOT;
export const REVIEW_END = Date.parse("2026-12-29T01:00:00Z");
export const GAP_END = Date.parse("2026-12-24T21:15:00Z");
export const MISSING_GRID_DAY = "2026-12-24";
export const LEVER_LIMITS = { traffic: 40, solar: 50, sweeps: 2 };
export const BASELINE: Levers = { traffic: 0, solar: 0, sweeps: 0 };

const primary: Record<Pillar, Metric[]> = {
  air: ["pm25", "pm10", "no2"],
  noise: ["noiseDay", "noiseNight"],
  energy: ["grid", "sun"],
  waste: ["waste", "annualWaste"],
};
const clamp = (value: number, max = 100) => Math.max(0, Math.min(max, value));
const round = (value: number) => Math.round(value * 10) / 10;
const score = (value: number) => Math.round(clamp(value));

export function zone(value: number | null) {
  if (value === null) return "Incomplete evidence";
  return value >= 75 ? "Optimal" : value >= 50 ? "Moderate" : "Intervention required";
}

export function isStale(reading: Reading, asOf: number) {
  const hours = { "15-min": 6, hourly: 24, daily: 48, monthly: 45 * 24, annual: Infinity, snapshot: 6 };
  const limit = reading.provenance === "DELAYED" ? 6 : hours[reading.cadence];
  return reading.provenance !== "ANCHOR" && asOf - Date.parse(reading.at) > limit * HOUR;
}

export function gridMissingAt(ms: number) {
  return new Date(ms + 5.5 * HOUR).toISOString().slice(0, 10) === MISSING_GRID_DAY;
}

export function rollingAir(
  timestamp: number,
  getReading: (ms: number, pollutant: Pollutant) => Reading | undefined,
): Observation["air24"] {
  const end = Math.floor(timestamp / HOUR) * HOUR;
  const means: Observation["air24"] = {};
  for (const pollutant of POLLUTANTS) {
    const samples = Array.from({ length: 24 }, (_, i) => getReading(end - (24 - i) * HOUR, pollutant));
    if (samples.some((sample) => !sample)) continue;
    const readings = samples.filter((sample): sample is Reading => Boolean(sample));
    const representative = readings.find((sample) => sample.provenance === "SIMULATED") ?? readings[23];
    const publicationTimes = readings.map((sample) => Date.parse(sample.publishedAt ?? ""));
    const latestPublication = Math.max(...publicationTimes);
    means[pollutant] = {
      ...representative,
      value: readings.reduce((sum, sample) => sum + sample.value, 0) / 24,
      at: new Date(end).toISOString(),
      periodStart: new Date(end - 24 * HOUR).toISOString(),
      publishedAt: representative.provenance !== "SIMULATED" && Number.isFinite(latestPublication)
        ? new Date(latestPublication).toISOString() : undefined,
      cadence: "daily",
      source: representative.provenance === "SIMULATED" ? "24-hour mean containing fixture data" : "24-hour mean of source hours",
    };
  }
  return means;
}

export function clampLevers(input: Levers): Levers {
  const bounded = (n: number, max: number) => Number.isFinite(n) ? clamp(n, max) : 0;
  return {
    traffic: bounded(input.traffic, LEVER_LIMITS.traffic),
    solar: bounded(input.solar, LEVER_LIMITS.solar),
    sweeps: Math.round(bounded(input.sweeps, LEVER_LIMITS.sweeps)),
  };
}

export function simulate(row: Observation, input: Levers): Observation {
  const levers = clampLevers(input);
  const factor = 1 - levers.traffic * .006;
  const adjust = (reading: Reading | undefined, active: boolean, fn: (value: number) => number) =>
    reading && active ? { ...reading, value: round(fn(reading.value)), provenance: "SIMULATED" as const } : reading;
  return {
    ...row,
    air24: { ...row.air24, pm25: adjust(row.air24.pm25, factor !== 1, (n) => n * factor) },
    readings: {
      ...row.readings,
      pm25: adjust(row.readings.pm25, factor !== 1, (n) => n * factor),
      aqi: factor === 1 ? row.readings.aqi : undefined,
      noiseDay: adjust(row.readings.noiseDay, levers.traffic > 0, (n) => Math.max(20, n - levers.traffic * .12)),
      noiseNight: adjust(row.readings.noiseNight, levers.traffic > 0, (n) => Math.max(20, n - levers.traffic * .12)),
      waste: adjust(row.readings.waste, levers.sweeps > 0, (n) => clamp(n - 8 * levers.sweeps)),
    },
  };
}

export function evaluate(row: Observation, asOf: string, sensitive = false, input: Levers = BASELINE): Evaluation {
  const { readings: r, city, air24 } = simulate(row, input);
  const val = (key: Metric) => r[key]?.value;
  const noise = [val("noiseDay"), val("noiseNight")].filter((n): n is number => n !== undefined);
  const grid = val("grid");
  const sunlight = val("sun");
  const waste = val("waste");
  const airRatios = POLLUTANTS.flatMap((p) => {
    const reading = air24[p] ?? r[p];
    return reading ? [reading.value / WHO[p]] : [];
  });
  // Separate national and state grid reference ranges preserve the different grid scales.
  const gridBase: Record<City, [number, number]> = { berlin: [36000, 32000], bengaluru: [9500, 9500] };
  const [base, span] = gridBase[city];
  const solarEffect = sunlight !== undefined && sunlight > 0 ? .4 * clampLevers(input).solar : 0;
  const scores: Record<Pillar, number | null> = {
    air: airRatios.length ? score(100 - 20 * Math.max(...airRatios)) : null,
    noise: noise.length ? score(100 - Math.max(0, Math.max(...noise) - 40) * 2) : null,
    energy: grid === undefined ? null : score(100 - 60 * ((grid - base) / span) + Math.min(15, (sunlight ?? 0) / 40) + solarEffect),
    waste: waste === undefined ? null : score(100 - waste),
  };
  const alerts: Alert[] = [];
  const add = (id: string, pillar: Pillar, severity: Alert["severity"], title: string, recommendation: string) =>
    alerts.push({ id, pillar, severity, title, recommendation });
  for (const pillar of PILLARS) {
    if (row.gaps[pillar] || scores[pillar] === null) {
      add(pillar + "-gap", pillar, "GAP", row.gaps[pillar] ?? "Observation missing", "Check the source coverage before interpreting this interval.");
    }
  }
  for (const p of POLLUTANTS) {
    const average = air24[p];
    if (average && average.value > WHO[p]) {
      add(p, "air", "BREACH", pollutantNames[p] + " 24-hour guideline exceeded",
        round(average.value) + " µg/m³ vs " + WHO[p] + " µg/m³. Review the trend and pollution controls.");
    }
  }
  const noisePair = city === "berlin"
    ? [[r.noiseDay, LIMITS.berlinNoise, "Ambient"]] as const
    : [[r.noiseDay, LIMITS.day, "Day"], [r.noiseNight, LIMITS.night, "Night"]] as const;
  for (const [reading, limit, label] of noisePair) {
    if (reading && reading.value > limit) {
      add("noise-" + label, "noise", "BREACH", label + " noise threshold exceeded",
        reading.value.toFixed(1) + " dB(A) vs " + limit + " dB(A). Assess traffic calming and follow-up monitoring.");
    }
  }
  if (grid !== undefined && grid > LIMITS.grid && sunlight !== undefined && sunlight < LIMITS.sunlight) {
    add("grid", "energy", "WATCH", "High grid demand with low irradiance", "Consider moving flexible loads to off-peak hours.");
  }
  if (waste !== undefined && waste >= LIMITS.waste) {
    add("bin", "waste", "WATCH", "Simulated bin fill reached 75%", "Assess an additional collection sweep.");
  }
  const pillars = Object.fromEntries(PILLARS.map((pillar) => {
    const badges = new Set<Badge>(["OK"]);
    const evidence = primary[pillar].map((key) => r[key]);
    if (pillar === "air") evidence.push(...Object.values(air24));
    for (const reading of evidence) {
      if (!reading) continue;
      badges.add(reading.provenance);
      if (isStale(reading, Date.parse(asOf))) badges.add("STALE");
    }
    alerts.filter((alert) => alert.pillar === pillar).forEach((alert) => badges.add(alert.severity));
    const ordered = PRECEDENCE.filter((badge) => badges.has(badge));
    return [pillar, { score: scores[pillar], badge: ordered[0], badges: ordered }];
  })) as Evaluation["pillars"];
  const weights = sensitive ? SENSITIVITY : WEIGHTS;
  const weighted = PILLARS.reduce((sum, pillar) => sum + (scores[pillar] ?? 0) * weights[pillar], 0);
  const complete = PILLARS.every((pillar) => scores[pillar] !== null && !row.gaps[pillar]);
  const weakest = Math.min(...PILLARS.map((pillar) => scores[pillar] ?? 0));
  const blend = (a: number | null, b: number | null, weight: number) =>
    a === null || b === null ? null : score(a * weight + b * (1 - weight));
  return {
    pillars,
    composite: complete ? score(sensitive ? weighted * .7 + weakest * .3 : weighted) : null,
    sdg: { 11: blend(scores.air, scores.noise, .55), 12: scores.waste, 13: blend(scores.energy, scores.air, .75) },
    alerts,
  };
}

export const CSV_COLUMNS = [
  "city", "mode", "scenario", "timestamp", "pm25", "aqi", "noise_day_db", "noise_night_db",
  "energy_metric", "waste_load_pct", "composite_score", "sdg_11", "sdg_12", "sdg_13", "active_alerts_count",
] as const satisfies readonly (keyof CsvRow)[];

export function csvRow(row: Observation, mode: Mode, asOf: string, input: Levers, sensitive: boolean): CsvRow {
  const levers = clampLevers(input);
  const { readings } = simulate(row, levers);
  const result = evaluate(row, asOf, sensitive, levers);
  return {
    city: row.city, mode, scenario: Object.values(levers).some(Boolean)
      ? "traffic=" + levers.traffic + "% / solar=" + levers.solar + "% / sweeps=" + levers.sweeps
      : "baseline",
    timestamp: row.timestamp, pm25: readings.pm25?.value ?? null, aqi: readings.aqi?.value ?? null,
    noise_day_db: readings.noiseDay?.value ?? null, noise_night_db: readings.noiseNight?.value ?? null,
    energy_metric: readings.grid?.value ?? null, waste_load_pct: readings.waste?.value ?? null,
    composite_score: result.composite, sdg_11: result.sdg[11], sdg_12: result.sdg[12],
    sdg_13: result.sdg[13], active_alerts_count: result.alerts.length,
  };
}

export function formatCsv(rows: CsvRow[]) {
  const escape = (value: CsvRow[keyof CsvRow]) => {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  };
  return [CSV_COLUMNS.join(","), ...rows.map((row) => CSV_COLUMNS.map((key) => escape(row[key])).join(","))].join("\r\n") + "\r\n";
}
