"use client";

import type { CSSProperties } from "react";
import { Trash2, Volume2, Wind, Zap } from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { CITIES, HOUR, LIMITS, PILLARS, SLOT, WHO } from "@/lib/scoring";
import type { City, ComparisonDataset, DashboardRow, Metric, Pillar, Pollutant, Reading } from "@/types/observatory";

const icons = { air: Wind, noise: Volume2, energy: Zap, waste: Trash2 };
const tabs = { air: "Air quality", noise: "Noise", energy: "Energy", waste: "Waste" };
const pollutantNames: Record<Pollutant, string> = { pm25: "PM2.5", pm10: "PM10", no2: "NO₂" };
const cityColors = { berlin: "#126e61", bengaluru: "#4854b5" };
const monthColors = { day: "#7748a3", night: "#526b95" };
const limitColor = "#a14c26";
const axisColor = "#526575";
const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const measurement = (n: number | undefined) => n === undefined ? "—" : number.format(n);

interface ChartSpec {
  title: string;
  unit: string;
  source: Metric | Pollutant;
  average?: boolean;
  max?: number;
  threshold?: { text: string; at: number };
}

interface ChartPoint {
  at: number;
  berlin?: number;
  bengaluru?: number;
  berlinSim?: number;
  bengaluruSim?: number;
  samples: Partial<Record<City, Reading>>;
}

type ChartCity = { city: City; rows: DashboardRow[] };
export interface TrendSelection {
  metric: Pillar;
  pollutant: Pollutant;
  airPeriod: "day" | "hour";
  energySeries: "grid" | "sun";
}

function timeFormatter(timeZone: string, fullDate = false) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    ...(fullDate ? { year: "numeric", timeZoneName: "short" } : {}),
  });
}

function readingForPlot(row: DashboardRow, spec: ChartSpec) {
  const reading = spec.average ? row.air24[spec.source as Pollutant] : row.readings[spec.source];
  if (!reading || row.gaps.energy && spec.source === "grid") return;
  const age = Date.parse(row.timestamp) - Date.parse(reading.at);
  const lifetime = reading.cadence === "hourly" || spec.average ? HOUR : SLOT;
  if (age >= -SLOT && age < lifetime) return reading;
}

function timeline(cities: ChartCity[], spec: ChartSpec) {
  const points = new Map<number, ChartPoint>();
  for (const { city, rows } of cities) {
    for (const row of rows) {
      const at = Date.parse(row.timestamp);
      const point = points.get(at) ?? { at, samples: {} };
      points.set(at, point);
      const reading = readingForPlot(row, spec);
      if (!reading) continue;
      point.samples[city] = reading;
      const key: City | `${City}Sim` = reading.provenance === "SIMULATED" ? `${city}Sim` : city;
      point[key] = reading.value;
    }
  }
  return [...points.values()].sort((a, b) => a.at - b.at);
}

function missingIntervals(points: ChartPoint[]) {
  const intervals: [number, number][] = [];
  let start: number | undefined;
  points.forEach(({ at, samples }, index) => {
    if (!Object.keys(samples).length) start ??= at;
    if (start === undefined) return;
    if (Object.keys(samples).length || index === points.length - 1) {
      if (at > start) intervals.push([start, at]);
      start = undefined;
    }
  });
  return intervals;
}

function ReferenceLabel({ text, at, unit, color }: { text: string; at: number; unit: string; color: string }) {
  return <span className="limit-label" style={{ "--limit-color": color } as CSSProperties}>
    <i aria-hidden="true" />{text} {number.format(at)} {unit}
  </span>;
}

function TrendChart({ cities, spec }: { cities: ChartCity[]; spec: ChartSpec }) {
  const points = timeline(cities, spec);
  const compare = cities.length > 1;
  const zone = compare ? "UTC" : CITIES[cities[0].city].tz;
  const clock = timeFormatter(zone);
  const readingClock = timeFormatter(zone, true);
  const first = points.at(0)?.at ?? 0;
  const last = points.at(-1)?.at ?? first;
  const hasValues = points.some((point) => Object.keys(point.samples).length > 0);
  const intervals = hasValues ? missingIntervals(points) : [];
  const hasSimulated = points.some(({ berlinSim, bengaluruSim }) => berlinSim !== undefined || bengaluruSim !== undefined);
  const series = cities.map(({ city }) => ({
    city,
    sample: points.findLast((point) => point.samples[city])?.samples[city],
    available: points.filter((point) => point.samples[city]).length,
  }));
  const title = cities.length > 1 ? spec.title : spec.title + " · " + CITIES[cities[0].city].name;

  return <figure className="panel chart-panel" aria-label={title}>
    <div className="chart-heading">
      <div><h3>{title}</h3><p>{spec.unit} · {compare ? "UTC" : "Local time"}</p></div>
      <div className="chart-series">
        {series.map(({ city, sample, available }) => <div className="chart-reading" key={city} style={{ "--series": cityColors[city] } as CSSProperties}>
          <span><i aria-hidden="true" />{CITIES[city].name}</span>
          <strong title={sample ? "Latest plotted reading · " + readingClock.format(Date.parse(sample.at)) : "No readings in this window"}>
            {measurement(sample?.value)} {sample && <small>{spec.unit}</small>}
          </strong>
          {available < points.length && <small className="chart-coverage">{available}/{points.length} slots</small>}
        </div>)}
      </div>
    </div>
    <div className="chart-box">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <LineChart accessibilityLayer data={points} margin={{ top: 23, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="#e5eaf0" strokeDasharray="3 4" vertical={false} />
          <XAxis type="number" dataKey="at" scale="time" domain={[first, last === first ? first + SLOT : last]}
            tickCount={6} minTickGap={38} interval="preserveStartEnd" tickFormatter={(time: number) => clock.format(time)}
            axisLine={false} tickLine={false} tickMargin={9} tick={{ fontSize: 11, fill: axisColor }} />
          <YAxis domain={[0, spec.max ?? ((maximum: number) => {
            const upper = Math.max(1, maximum || 0, spec.threshold?.at ?? 0) * 1.1;
            const step = 10 ** Math.floor(Math.log10(upper)) / 2;
            return Math.ceil(upper / step) * step;
          })]}
            width={42} tickCount={5} tickFormatter={(n: number) => compact.format(n)} axisLine={false} tickLine={false}
            tickMargin={7} tick={{ fontSize: 11, fill: axisColor }} />
          {intervals.map(([from, to]) => <ReferenceArea key={from} x1={from} x2={to} fill="#cbd5e1" fillOpacity={0.27} stroke="none" />)}
          {spec.threshold && <ReferenceLine y={spec.threshold.at} stroke={limitColor} strokeDasharray="6 4" />}
          <Tooltip filterNull={false} cursor={{ stroke: "#7890a3", strokeDasharray: "4 4" }}
            content={({ active, label }) => {
              const point = points.find((item) => item.at === Number(label));
              return active && point ? <div className="trend-tooltip">
                <small>{readingClock.format(point.at)}</small>
                {cities.map(({ city }) => {
                  const reading = point.samples[city];
                  return <div className="tooltip-series" key={city}>
                    <span>{CITIES[city].name}</span>
                    {reading ? <><strong>{measurement(reading.value)} {spec.unit}</strong>
                      <small>{reading.provenance} · {readingClock.format(Date.parse(reading.at))}</small></>
                      : <small>No reading</small>}
                  </div>;
                })}
              </div> : null;
            }} />
          {cities.flatMap(({ city }) => ([city, `${city}Sim`] as const).map((key) => <Line key={key} type="stepAfter"
            dataKey={key} name={CITIES[city].name} stroke={cityColors[city]} strokeWidth={2.4}
            strokeDasharray={key.endsWith("Sim") ? "5 4" : undefined} dot={false}
            activeDot={{ r: 4, stroke: "white", strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />))}
          {cities.flatMap(({ city }) => ([city, `${city}Sim`] as const).flatMap((key) =>
            points.flatMap((point, i) => point[key] !== undefined && points[i - 1]?.[key] === undefined
              && points[i + 1]?.[key] === undefined ? [<ReferenceDot key={key + point.at} x={point.at} y={point[key]}
                r={3.5} fill={cityColors[city]} stroke="#fff" />] : []),
          ))}
        </LineChart>
      </ResponsiveContainer>
      {!hasValues && <div className="chart-empty"><span>No readings in this window</span></div>}
    </div>
    {(spec.threshold || hasSimulated || intervals.length > 0) && <figcaption className="chart-key">
      {spec.threshold && <ReferenceLabel text={spec.threshold.text} at={spec.threshold.at} unit={spec.unit} color={limitColor} />}
      {hasSimulated && <span><i className="comparison-key" aria-hidden="true" />Simulated</span>}
      {intervals.length > 0 && <span><i className="gap-key" aria-hidden="true" />Data gap</span>}
    </figcaption>}
  </figure>;
}

function MonthlyNoiseChart({ dataset, active }: { dataset: ComparisonDataset; active: number }) {
  const row = dataset.rows[active];
  const months = (dataset.monthlyNoise ?? []).filter(({ at }) => row && Date.parse(at) <= Date.parse(row.timestamp));
  const recent = months.at(-1);
  const day = recent?.day ?? row?.readings.noiseDay;
  const night = recent?.night ?? row?.readings.noiseNight;
  const month = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: CITIES.bengaluru.tz });
  const report = day ?? night;
  const chartData = months.length ? months : report ? [{ at: report.at, day, night }] : [];
  const bars = chartData.map(({ at, day, night }) => ({
    month: month.format(Date.parse(at) - 1), day: day?.value, night: night?.value,
  }));
  const chartMax = Math.ceil(Math.max(80, ...bars.flatMap((item) => [item.day ?? 0, item.night ?? 0])) * 1.1 / 10) * 10;
  return <figure className="panel chart-panel" aria-label="Bengaluru monthly noise">
    <div className="chart-heading">
      <div><h3>Bengaluru noise</h3><p>dB(A) · Monthly reports{report && " · Latest " + month.format(Date.parse(report.at) - 1)}</p></div>
      <div className="chart-series">
        {([{ key: "day", name: "Daytime", reading: day }, { key: "night", name: "Nighttime", reading: night }] as const).map(({ key, name, reading }) =>
          <div key={key} className="chart-reading" style={{ "--series": monthColors[key] } as CSSProperties}>
            <span><i aria-hidden="true" />{name}</span><strong>{measurement(reading?.value)} <small>dB(A)</small></strong>
          </div>,
        )}
      </div>
    </div>
    <div className="chart-box">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart accessibilityLayer data={bars} margin={{ top: 20, right: 16, left: 0, bottom: 4 }}>
          <CartesianGrid stroke="#e5eaf0" strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="month" axisLine={false} tickLine={false} tickMargin={9} tick={{ fontSize: 11, fill: axisColor }} />
          <YAxis domain={[0, chartMax]} axisLine={false} tickLine={false} width={42} tick={{ fontSize: 11, fill: axisColor }} />
          <Tooltip formatter={(n) => number.format(Number(n)) + " dB(A)"} cursor={{ fill: "#eef1f5" }} />
          <Bar name="Daytime" dataKey="day" fill={monthColors.day} maxBarSize={36} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Bar name="Nighttime" dataKey="night" fill={monthColors.night} maxBarSize={36} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <ReferenceLine y={LIMITS.day} stroke={monthColors.day} strokeDasharray="6 4" />
          <ReferenceLine y={LIMITS.night} stroke={monthColors.night} strokeDasharray="3 4" />
        </BarChart>
      </ResponsiveContainer>
      {!bars.length && <div className="chart-empty"><span>No monthly reports in this period</span></div>}
    </div>
    <figcaption className="chart-key">
      <ReferenceLabel text="Residential day limit" at={LIMITS.day} unit="dB(A)" color={monthColors.day} />
      <ReferenceLabel text="Night limit" at={LIMITS.night} unit="dB(A)" color={monthColors.night} />
      {report?.url && /^https?:\/\//i.test(report.url) && <a href={report.url} target="_blank" rel="noreferrer">KSPCB report</a>}
    </figcaption>
  </figure>;
}

export default function ObservationTrends({ datasets, active, selection, onChange }: {
  datasets: ComparisonDataset[]; active: number; selection: TrendSelection; onChange: (selection: TrendSelection) => void;
}) {
  const { metric, pollutant, airPeriod, energySeries } = selection;
  const cities = datasets.map(({ city, rows }) => ({ city, rows: rows.slice(0, active + 1) }));
  const btmNoise = metric === "noise" ? datasets.find(({ city }) => city === "bengaluru") : undefined;
  const spec: ChartSpec = metric === "air" ? {
    title: pollutantNames[pollutant] + (airPeriod === "day" ? " · 24-hour mean" : " · Hourly"),
    source: pollutant, unit: "µg/m³", average: airPeriod === "day",
    threshold: airPeriod === "day" ? { text: "WHO guideline", at: WHO[pollutant] } : undefined,
  } : metric === "energy" ? energySeries === "grid"
    ? { title: "Grid demand", source: "grid", unit: "MW" }
    : { title: "Solar irradiance", source: "sun", unit: "W/m²" }
    : metric === "noise"
      ? { title: "Ambient noise", source: "noiseDay", unit: "dB(A)", threshold: { text: "Threshold", at: LIMITS.berlinNoise } }
      : { title: "Simulated bin fill", source: "waste", unit: "%", max: 100, threshold: { text: "Alert threshold", at: LIMITS.waste } };

  return <section className="section-block" id="trends" aria-labelledby="trends-title">
    <div className="section-heading"><h2 id="trends-title">Trends</h2></div>
    <div className="trend-controls">
      <div className="segmented" role="group" aria-label="Trend metric">
        {PILLARS.map((pillar) => {
          const Icon = icons[pillar];
          return <button key={pillar} type="button" aria-pressed={metric === pillar} onClick={() => onChange({ ...selection, metric: pillar })}>
            <Icon size={15} aria-hidden="true" />{tabs[pillar]}
          </button>;
        })}
      </div>
      <div className="trend-filters">
        {metric === "air" && <>
          <select aria-label="Pollutant" value={pollutant} onChange={(event) => onChange({ ...selection, pollutant: event.target.value as Pollutant })}>
            {Object.entries(pollutantNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <select aria-label="Air averaging period" value={airPeriod} onChange={(event) => onChange({ ...selection, airPeriod: event.target.value as TrendSelection["airPeriod"] })}>
            <option value="day">24-hour mean</option><option value="hour">Hourly</option>
          </select>
        </>}
        {metric === "energy" && <select aria-label="Energy reading" value={energySeries} onChange={(event) => onChange({ ...selection, energySeries: event.target.value as TrendSelection["energySeries"] })}>
          <option value="grid">Grid demand</option><option value="sun">Solar irradiance</option>
        </select>}
      </div>
    </div>
    {metric === "energy" && energySeries === "grid" && <p className="chart-scope">{cities.length > 1
      ? "Berlin shows Germany’s grid. Bengaluru shows Karnataka’s grid."
      : cities[0].city === "berlin" ? "Germany-wide demand" : "Karnataka-wide demand"}</p>}
    <div className="trend-grid">
      {(!btmNoise || cities.length > 1) && <TrendChart key={spec.title} cities={btmNoise ? cities.filter(({ city }) => city === "berlin") : cities} spec={spec} />}
      {btmNoise && <MonthlyNoiseChart dataset={btmNoise} active={active} />}
    </div>
  </section>;
}
