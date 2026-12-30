export type City = "berlin" | "bengaluru";
export type CitySelection = City | "compare";
export type Pillar = "air" | "noise" | "energy" | "waste";
export type Mode = "snapshot" | "replay";
export type Window = "12h" | "24h" | "48h";
export type ReplayPeriod = "review" | "grid-gap";
export type Cadence = "15-min" | "hourly" | "daily" | "monthly" | "annual" | "snapshot";
export type Provenance = "ANCHOR" | "DELAYED" | "MODELLED" | "SIMULATED" | "MEASURED" | "OK";
export type Badge = "GAP" | "BREACH" | "WATCH" | "STALE" | Provenance;
export type Metric = "pm25" | "pm10" | "no2" | "aqi" | "noiseDay" | "noiseNight"
  | "grid" | "sun" | "temperature" | "waste" | "annualWaste";
export type Pollutant = "pm25" | "pm10" | "no2";

export interface Reading {
  value: number;
  at: string;
  periodStart?: string;
  publishedAt?: string;
  cadence: Cadence;
  provenance: Provenance;
  source: string;
  url?: string;
  geography: string;
}

export interface Alert {
  id: string;
  pillar: Pillar;
  severity: "GAP" | "BREACH" | "WATCH";
  title: string;
  recommendation: string;
}

export interface EventEvidence {
  group: "air" | "noise" | "grid" | "irradiance" | "waste";
  signal: string;
  source: string;
  observedAt: string;
  cadence: Cadence;
  provenance: Provenance;
  likelihoodRatio: number;
  weight: number;
}

export type AutomationDecision =
  | { status: "blocked"; reason: string }
  | { status: "created"; recordId: string; action: string };

export interface EnvironmentalEvent {
  id: string;
  title: string;
  priority: "high" | "review" | "low";
  prior: number;
  confidence: number;
  evidence: EventEvidence[];
  automation: AutomationDecision;
}

export interface Levers {
  traffic: number;
  solar: number;
  sweeps: number;
}

export interface Observation {
  city: City;
  timestamp: string;
  readings: Partial<Record<Metric, Reading>>;
  air24: Partial<Record<Pollutant, Reading>>;
  gaps: Partial<Record<Pillar, string>>;
}

export interface PillarScore {
  score: number | null;
  badge: Badge;
  badges: Badge[];
}

export interface Evaluation {
  pillars: Record<Pillar, PillarScore>;
  composite: number | null;
  sdg: { 11: number | null; 12: number | null; 13: number | null };
  alerts: Alert[];
}

export interface DashboardRow extends Observation {
  baseline: Evaluation;
  events: EnvironmentalEvent[];
}

export interface ComparisonDataset {
  city: City;
  rows: DashboardRow[];
  context: Reading[];
  monthlyNoise?: { at: string; day?: Reading; night?: Reading }[];
}

export interface DashboardPayload {
  mode: Mode;
  window: Window;
  period: ReplayPeriod;
  asOf: string;
  checkedAt: string;
  datasets: ComparisonDataset[];
}

export interface CsvRow {
  city: City;
  mode: Mode;
  scenario: string;
  timestamp: string;
  pm25: number | null;
  aqi: number | null;
  noise_day_db: number | null;
  noise_night_db: number | null;
  energy_metric: number | null;
  waste_load_pct: number | null;
  composite_score: number | null;
  sdg_11: number | null;
  sdg_12: number | null;
  sdg_13: number | null;
  active_alerts_count: number;
}
