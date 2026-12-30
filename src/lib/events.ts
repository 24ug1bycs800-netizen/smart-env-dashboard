import { isStale, LIMITS, POLLUTANTS, SLOT, WHO } from "@/lib/scoring";
import type { AutomationDecision, EnvironmentalEvent, EventEvidence, Mode, Observation, Reading } from "@/types/observatory";

export const EVENT_LOOKBACK_SLOTS = 48;
export const EVENT_PRIOR = 0.12;
export const AUTO_CONFIDENCE = 85;
const REVIEW_CONFIDENCE = 55;
const MAX_SIGNAL_AGE = 6 * SLOT;
const MIN_BASELINE_HOURS = 6;

const reliability: Record<Reading["provenance"], number> = {
  MEASURED: 1, MODELLED: 0.75, DELAYED: 0.6, SIMULATED: 0, ANCHOR: 0, OK: 0,
};

const subdaily = (cadence: Reading["cadence"]) => ["snapshot", "15-min", "hourly"].includes(cadence);
const sourceAge = (reading: Reading, asOf: number) => asOf - Date.parse(reading.at);
const sourceIsRecent = (evidence: EventEvidence, asOf: number) => {
  const age = asOf - Date.parse(evidence.observedAt);
  return age >= 0 && age <= MAX_SIGNAL_AGE;
};

export function bayesianConfidence(prior: number, evidence: EventEvidence[]) {
  // Work in log-odds and keep only the strongest signal from each evidence group.
  const contributions = new Map<EventEvidence["group"], number>();
  for (const item of evidence) {
    const strength = item.weight * Math.log(item.likelihoodRatio);
    const previous = contributions.get(item.group);
    if (previous === undefined || strength > previous) {
      contributions.set(item.group, strength);
    }
  }
  const logOdds = Math.log(prior / (1 - prior)) + [...contributions.values()].reduce((sum, strength) => sum + strength, 0);
  return 100 / (1 + Math.exp(-logOdds));
}

function evidence(
  group: EventEvidence["group"], signal: string, reading: Reading, likelihoodRatio: number, asOf: number,
): EventEvidence {
  const timeless = reading.cadence === "monthly" || reading.cadence === "annual";
  const stale = isStale(reading, asOf) || (subdaily(reading.cadence) && sourceAge(reading, asOf) > MAX_SIGNAL_AGE);
  const weight = reliability[reading.provenance] * (timeless ? 0.25 : 1) * (stale ? 0.2 : 1);
  return {
    group, signal, source: reading.source, observedAt: reading.at, cadence: reading.cadence, provenance: reading.provenance,
    likelihoodRatio, weight,
  };
}

function median(values: number[]) {
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const format = (n: number) => Number(n.toFixed(1)).toString();

function airSpike(row: Observation, history: Observation[], asOf: number) {
  const current = row.readings.pm25;
  if (!current || row.gaps.air) return;
  const currentAt = Date.parse(current.at);
  const samples = new Map<string, number>();
  for (const older of history) {
    const reading = older.readings.pm25;
    if (!reading || older.gaps.air || reading.provenance !== current.provenance || reading.geography !== current.geography) continue;
    const age = currentAt - Date.parse(reading.at);
    if (age > 0 && age <= EVENT_LOOKBACK_SLOTS * SLOT) samples.set(reading.at, reading.value);
  }
  if (samples.size < MIN_BASELINE_HOURS) return;
  const previous = [...samples.values()];
  const middle = median(previous);
  const deviation = 1.4826 * median(previous.map((value) => Math.abs(value - middle)));
  const change = current.value - middle;
  const minimum = Math.max(8, middle * 0.5, 3 * deviation);
  if (change < minimum) return;
  return evidence("air", `PM2.5 ${format(current.value)} µg/m³ vs ${format(middle)} median over ${samples.size} source hours`,
    current, Math.min(20, 8 * change / minimum), asOf);
}

function airExceedance(row: Observation, asOf: number) {
  const names = { pm25: "PM2.5", pm10: "PM10", no2: "NO₂" };
  return POLLUTANTS.flatMap((pollutant) => {
    const reading = row.air24[pollutant];
    const limit = WHO[pollutant];
    return reading && reading.value > limit
      ? [evidence("air", `${names[pollutant]} 24-hour mean ${format(reading.value)} µg/m³ vs ${limit} guideline`,
        reading, Math.min(12, 5 * reading.value / limit), asOf)]
      : [];
  }).sort((a, b) => b.weight * Math.log(b.likelihoodRatio) - a.weight * Math.log(a.likelihoodRatio))[0];
}

function noiseExceedance(row: Observation, asOf: number) {
  const candidates = row.city === "berlin"
    ? [{ reading: row.readings.noiseDay, limit: LIMITS.berlinNoise, label: "Ambient" }]
    : [{ reading: row.readings.noiseDay, limit: LIMITS.day, label: "Daytime" },
      { reading: row.readings.noiseNight, limit: LIMITS.night, label: "Nighttime" }];
  return candidates.flatMap(({ reading, limit, label }) => reading && reading.value > limit
    ? [evidence("noise", `${label} noise ${reading.value.toFixed(1)} dB(A) vs ${limit} limit`,
      reading, Math.min(16, 6 + (reading.value - limit) * 0.7), asOf)]
    : []).sort((a, b) => b.weight * Math.log(b.likelihoodRatio) - a.weight * Math.log(a.likelihoodRatio))[0];
}

function sharesTime(first: string, second: string) {
  return Math.abs(Date.parse(first) - Date.parse(second)) <= MAX_SIGNAL_AGE;
}

interface EventContext {
  mode: Mode;
  asOf: number;
  isLatest: boolean;
}

function decideAutomation(event: Pick<EnvironmentalEvent, "id" | "confidence" | "evidence">, context: EventContext): AutomationDecision {
  if (context.mode !== "snapshot" || !context.isLatest) return { status: "blocked", reason: "Historical and replay frames cannot create response records." };
  const recent = event.evidence.filter((item) => subdaily(item.cadence) && item.weight >= 0.6 && sourceIsRecent(item, context.asOf));
  if (recent.length < 2 || new Set(recent.map((item) => item.group)).size < 2) {
    return { status: "blocked", reason: "Two recent, independent evidence groups are required." };
  }
  if (!recent.some((item) => item.provenance === "MEASURED")) {
    return { status: "blocked", reason: "At least one current measured signal is required." };
  }
  if (event.confidence < AUTO_CONFIDENCE) {
    return { status: "blocked", reason: `Confidence is below the ${AUTO_CONFIDENCE}% action threshold.` };
  }
  return { status: "created", recordId: `review:${event.id}`, action: "Open an observatory review record for the corroborated event." };
}

export function detectEvents(row: Observation, history: Observation[], context: EventContext): EnvironmentalEvent[] {
  const asOf = context.mode === "snapshot" && context.isLatest ? context.asOf : Date.parse(row.timestamp);
  const events: EnvironmentalEvent[] = [];
  function add(id: string, title: string, evidenceItems: EventEvidence[]) {
    const confidence = Math.floor(bayesianConfidence(EVENT_PRIOR, evidenceItems) * 10 + 1e-8) / 10;
    const event = { id: `${row.city}:${id}:${row.timestamp}`, title, confidence, prior: EVENT_PRIOR, evidence: evidenceItems };
    events.push({
      ...event,
      priority: confidence >= AUTO_CONFIDENCE ? "high" : confidence >= REVIEW_CONFIDENCE ? "review" : "low",
      automation: decideAutomation(event, context),
    });
  }

  const spike = airSpike(row, history, asOf);
  const airLimit = airExceedance(row, asOf);
  const noise = noiseExceedance(row, asOf);
  if (spike && noise && subdaily(noise.cadence) && sharesTime(spike.observedAt, noise.observedAt)) {
    add("air-noise", "Concurrent air and noise anomalies", [spike, noise]);
  } else {
    const air = spike && airLimit
      ? (spike.weight * Math.log(spike.likelihoodRatio) >= airLimit.weight * Math.log(airLimit.likelihoodRatio) ? spike : airLimit)
      : spike ?? airLimit;
    if (air) add("air", air === spike ? "Unusual PM2.5 increase" : "Elevated 24-hour air pollution", [air]);
    if (noise) add("noise", noise.cadence === "monthly" ? "Monthly noise limit exceeded" : "Elevated ambient noise", [noise]);
  }

  const { grid, sun, waste } = row.readings;
  if (!row.gaps.energy && grid && sun && grid.value > LIMITS.grid && sun.value < LIMITS.sunlight && sharesTime(grid.at, sun.at)) {
    add("grid", "High grid demand during low irradiance", [
      evidence("grid", `Grid demand ${format(grid.value)} MW vs ${LIMITS.grid} watch threshold`, grid, Math.min(12, 7 * grid.value / LIMITS.grid), asOf),
      evidence("irradiance", `Irradiance ${format(sun.value)} W/m² vs ${LIMITS.sunlight} watch threshold`, sun, 1.8, asOf),
    ]);
  }
  if (waste && waste.value >= LIMITS.waste) {
    add("waste", "Simulated waste capacity warning", [
      evidence("waste", `Bin fill ${format(waste.value)}% vs ${LIMITS.waste}% watch threshold`, waste, 7, asOf),
    ]);
  }
  return events.sort((first, second) => second.confidence - first.confidence || first.id.localeCompare(second.id));
}
