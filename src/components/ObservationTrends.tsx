"use client";

import type { CSSProperties } from "react";
import { Trash2, Volume2, Wind, Zap } from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { CITIES, HOUR, LIMITS, PILLARS, SLOT, WHO } from "@/lib/scoring";
import type { City, ComparisonDataset, DashboardRow, Metric, Mode, Pillar, Pollutant, Reading } from "@/types/observatory";

const icons = { air: Wind, noise: Volume2, energy: Zap, waste: Trash2 };
const tabs = { air: "Air quality", noise: "Noise", energy: "Energy", waste: "Waste" };
const pollutantNames: Record<Pollutant, string> = { pm25: "PM2.5", pm10: "PM10", no2: "NO₂" };
const cityColors = { berlin: "#126e61", bengaluru: "#4854b5" };
const monthColors = { day: "#7748a3", night: "#526b95" };
const limitColor = "#a14c26";
const axisColor = "#526575";
const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
const exactNumber = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 20 });
const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const measurement = (n: number | undefined) => n === undefined ? "—" : number.format(n);
const statuses = {
  Live: { dash: undefined },
  Delayed: { dash: "9 4" },
  Modelled: { dash: "9 3 2 3" },
  Simulated: { dash: "1 5" },
  Recorded: { dash: "4 4" },
};

type ChartStatus = keyof typeof statuses;
type ChartContext = { mode: Mode; asOf: number };
type ChartValue = { reading: Reading; status: ChartStatus };
type SeriesKey = `${City}-${ChartStatus}`;

interface ChartSpec {
  title: string;
  unit: string;
  source: Metric | Pollutant;
  average?: boolean;
  max?: number;
  threshold?: { text: string; at: number };
}

type ChartPoint = Partial<Record<SeriesKey, number>> & {
  at: number;
  samples: Partial<Record<City, ChartValue>>;
};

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
    ...(fullDate ? { year: "numeric", second: "2-digit", timeZoneName: "short" } : {}),
  });
}

function chartValue(reading: Reading, { mode, asOf }: ChartContext): ChartValue {
  const age = Math.abs(asOf - Date.parse(reading.at));
  if (reading.provenance === "SIMULATED") return { reading, status: "Simulated" };
  if (reading.provenance === "MODELLED") return { reading, status: "Modelled" };
  if (reading.provenance === "DELAYED" || reading.cadence === "monthly") return { reading, status: "Delayed" };
  if (mode === "snapshot" && reading.provenance === "MEASURED" && reading.cadence === "snapshot") {
    return { reading, status: age <= SLOT ? "Live" : "Delayed" };
  }
  return { reading, status: "Recorded" };
}

function StatusBadge({ status }: { status: ChartStatus }) {
  return <b className={"chart-status chart-status-" + status.toLowerCase()}>{status}</b>;
}

function TooltipReading({ label, sample, unit, clock }: {
  label: string; sample?: ChartValue; unit: string; clock: Intl.DateTimeFormat;
}) {
  if (!sample) return <div className="tooltip-series"><span>{label}</span><small>No reading</small></div>;
  const { reading, status } = sample;
  const timing = reading.periodStart || reading.cadence === "monthly" ? "Period ended" : status === "Simulated" ? "Simulated for" : "Reading time";
  return <div className="tooltip-series">
    <div className="tooltip-series-title">{label}<StatusBadge status={status} /></div>
    <strong>{exactNumber.format(reading.value)} {unit}</strong>
    <small>{timing} <time dateTime={reading.at}>{clock.format(Date.parse(reading.at))}</time></small>
    {reading.publishedAt ? <small>Last updated <time dateTime={reading.publishedAt}>{clock.format(Date.parse(reading.publishedAt))}</time></small>
      : status !== "Simulated" && <small>Source update time unavailable</small>}
  </div>;
}

function readingForPlot(row: DashboardRow, spec: ChartSpec) {
  const reading = spec.average ? row.air24[spec.source as Pollutant] : row.readings[spec.source];
  if (!reading || row.gaps.energy && spec.source === "grid") return;
  const age = Date.parse(row.timestamp) - Date.parse(reading.at);
  const lifetime = reading.cadence === "hourly" || spec.average ? HOUR : SLOT;
  if (age >= -SLOT && age < lifetime) return reading;
}

function timeline(cities: ChartCity[], spec: ChartSpec, context: ChartContext) {
  const points = new Map<number, ChartPoint>();
  for (const { city, rows } of cities) {
    for (const row of rows) {
      const at = Date.parse(row.timestamp);
      const point = points.get(at) ?? { at, samples: {} };
      points.set(at, point);
      const reading = readingForPlot(row, spec);
      if (!reading) continue;
      const sample = chartValue(reading, context);
      point.samples[city] = sample;
      point[`${city}-${sample.status}`] = reading.value;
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

function TrendChart({ cities, spec, context }: { cities: ChartCity[]; spec: ChartSpec; context: ChartContext }) {
  const points = timeline(cities, spec, context);
  const compare = cities.length > 1;
  const zone = compare ? "UTC" : CITIES[cities[0].city].tz;
  const clock = timeFormatter(zone);
  const readingClock = timeFormatter(zone, true);
  const first = points.at(0)?.at ?? 0;
  const last = points.at(-1)?.at ?? first;
  const hasValues = points.some((point) => Object.keys(point.samples).length > 0);
  const intervals = hasValues ? missingIntervals(points) : [];
  const chartStatuses = Object.keys(statuses) as ChartStatus[];
  const plotted = cities.flatMap(({ city }) => chartStatuses.flatMap((status) => {
    const key = `${city}-${status}` as const;
    return points.some((point) => point[key] !== undefined) ? [{ city, status, key }] : [];
  }));
  const visibleStatuses = chartStatuses.filter((status) => plotted.some((series) => series.status === status));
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
          <strong title={sample ? "Latest plotted reading · " + readingClock.format(Date.parse(sample.reading.at)) : "No readings in this window"}>
            {measurement(sample?.reading.value)} {sample && <small>{spec.unit}</small>}
          </strong>
          {sample && <StatusBadge status={sample.status} />}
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
          <Tooltip filterNull={false} isAnimationActive={false} cursor={{ stroke: "#7890a3", strokeDasharray: "4 4" }}
            content={({ active, label }) => {
              const point = points.find((item) => item.at === Number(label));
              return active && point ? <div className="trend-tooltip">
                <small>{readingClock.format(point.at)}</small>
                {cities.map(({ city }) => <TooltipReading key={city} label={CITIES[city].name}
                  sample={point.samples[city]} unit={spec.unit} clock={readingClock} />)}
              </div> : null;
            }} />
          {plotted.map(({ city, status, key }) => <Line key={key} type="stepAfter"
            dataKey={key} name={CITIES[city].name} stroke={cityColors[city]} strokeWidth={2.4}
            strokeDasharray={statuses[status].dash} strokeLinecap="round" dot={false}
            activeDot={{ r: 4, stroke: "white", strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />)}
          {plotted.flatMap(({ city, status, key }) =>
            points.flatMap((point, i) => point[key] !== undefined && points[i - 1]?.[key] === undefined
              && points[i + 1]?.[key] === undefined ? [<ReferenceDot key={key + point.at} x={point.at} y={point[key]}
                r={status === "Live" ? 5 : 3.5} fill={status === "Live" ? cityColors[city] : "white"}
                stroke={cityColors[city]} strokeWidth={2} />] : []))}
        </LineChart>
      </ResponsiveContainer>
      {!hasValues && <div className="chart-empty"><span>No readings in this window</span></div>}
    </div>
    {(spec.threshold || visibleStatuses.length > 0 || intervals.length > 0) && <figcaption className="chart-key">
      {visibleStatuses.map((status) => <span key={status}>
        <svg aria-hidden="true" width="27" height="9" viewBox="0 0 27 9">
          <path d="M2 4.5h23" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={statuses[status].dash} />
          {status === "Live" && <circle cx="14" cy="4.5" r="3.5" fill="currentColor" />}
        </svg>{status}
      </span>)}
      {spec.threshold && <ReferenceLabel text={spec.threshold.text} at={spec.threshold.at} unit={spec.unit} color={limitColor} />}
      {intervals.length > 0 && <span><i className="gap-key" aria-hidden="true" />Data gap</span>}
    </figcaption>}
  </figure>;
}

function MonthlyNoiseChart({ dataset, active, context }: { dataset: ComparisonDataset; active: number; context: ChartContext }) {
  const row = dataset.rows[active];
  const months = (dataset.monthlyNoise ?? []).filter(({ at }) => row && Date.parse(at) <= Date.parse(row.timestamp));
  const recent = months.at(-1);
  const day = recent?.day ?? row?.readings.noiseDay;
  const night = recent?.night ?? row?.readings.noiseNight;
  const month = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: CITIES.bengaluru.tz });
  const clock = timeFormatter(CITIES.bengaluru.tz, true);
  const report = day ?? night;
  const chartData = months.length ? months : report ? [{ at: report.at, day, night }] : [];
  const bars = chartData.map(({ at, day, night }) => ({ at, day: day?.value, night: night?.value }));
  const monthLabel = (at: string) => month.format(Date.parse(at) - 1);
  const chartMax = Math.ceil(Math.max(80, ...bars.flatMap((item) => [item.day ?? 0, item.night ?? 0])) * 1.1 / 10) * 10;
  return <figure className="panel chart-panel" aria-label="Bengaluru monthly noise">
    <div className="chart-heading">
      <div><h3>Bengaluru noise</h3><p>dB(A) · Monthly reports{report && " · Latest " + monthLabel(report.at)}</p>
        {report && <StatusBadge status={chartValue(report, context).status} />}</div>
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
          <XAxis dataKey="at" tickFormatter={monthLabel} axisLine={false} tickLine={false} tickMargin={9} tick={{ fontSize: 11, fill: axisColor }} />
          <YAxis domain={[0, chartMax]} axisLine={false} tickLine={false} width={42} tick={{ fontSize: 11, fill: axisColor }} />
          <Tooltip isAnimationActive={false} cursor={{ fill: "#eef1f5" }} content={({ active, label }) => {
            const readings = chartData.find(({ at }) => at === label);
            return active && readings ? <div className="trend-tooltip">
              <small>{monthLabel(readings.at)}</small>
              <TooltipReading label="Daytime" sample={readings.day && chartValue(readings.day, context)} unit="dB(A)" clock={clock} />
              <TooltipReading label="Nighttime" sample={readings.night && chartValue(readings.night, context)} unit="dB(A)" clock={clock} />
            </div> : null;
          }} />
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

export default function ObservationTrends({ datasets, active, mode, asOf, selection, onChange }: {
  datasets: ComparisonDataset[]; active: number; mode: Mode; asOf: string;
  selection: TrendSelection; onChange: (selection: TrendSelection) => void;
}) {
  const { metric, pollutant, airPeriod, energySeries } = selection;
  const context = { mode, asOf: Date.parse(asOf) };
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
      {(!btmNoise || cities.length > 1) && <TrendChart key={spec.title} cities={btmNoise ? cities.filter(({ city }) => city === "berlin") : cities} spec={spec} context={context} />}
      {btmNoise && <MonthlyNoiseChart dataset={btmNoise} active={active} context={context} />}
    </div>
  </section>;
}
