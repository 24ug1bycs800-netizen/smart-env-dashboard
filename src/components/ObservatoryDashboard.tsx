"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  Activity, ArrowDownToLine, ArrowRight, Bell, ChevronDown, CircleHelp, Clock3, Columns2, Database,
  MapPin, Pause, Play, Radar as RadarIcon, RefreshCw, RotateCcw, ShieldCheck, SkipForward, SlidersHorizontal, Trash2, Volume2, Wind, Zap,
} from "lucide-react";
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, PolarAngleAxis, PolarGrid, PolarRadiusAxis,
  Radar, RadarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import {
  BASELINE, CITIES, csvRow, evaluate, formatCsv, HOUR, isStale, LEVER_LIMITS, LIMITS, PILLARS,
  PRECEDENCE, simulate, SENSITIVITY, SLOT, WEIGHTS, WHO, zone,
} from "@/lib/scoring";
import { AUTO_CONFIDENCE, EVENT_PRIOR } from "@/lib/events";
import type {
  Badge, City, CitySelection, ComparisonDataset, DashboardPayload, DashboardRow, EnvironmentalEvent, Evaluation,
  Levers, Metric, Mode, Pillar, Pollutant, Reading, ReplayPeriod, Window,
} from "@/types/observatory";

const definitions = {
  air: { name: "Air quality", icon: Wind, key: "pm25", metric: "PM2.5", unit: "µg/m³", color: "#287e72" },
  noise: { name: "Ambient noise", icon: Volume2, key: "noiseDay", metric: "Sound level", unit: "dB(A)", color: "#8661ae" },
  energy: { name: "Grid energy", icon: Zap, key: "grid", metric: "Electricity demand", unit: "MW", color: "#ad6d25" },
  waste: { name: "Solid waste", icon: Trash2, key: "waste", metric: "Simulated bin fill", unit: "%", color: "#527f4d" },
} as const;
const readingName: Record<Metric, string> = {
  pm25: "PM2.5 (µg/m³)", pm10: "PM10 (µg/m³)", no2: "NO₂ (µg/m³)", aqi: "US AQI",
  noiseDay: "Ambient / day Leq (dB(A))", noiseNight: "Night Leq (dB(A))", grid: "Grid demand (MW)",
  sun: "Irradiance (W/m²)", temperature: "Temperature (°C)", waste: "Simulated bin fill (%)",
  annualWaste: "Annual waste estimate (t/day)",
};

const numeral = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const value = (n: number | null | undefined) => n == null ? "—" : numeral.format(n);
const cityIds = ["berlin", "bengaluru"] as const;
const citySubtitles = { berlin: "Germany", bengaluru: "BTM Layout, India" };
const pillarLabels = { air: "Air", noise: "Noise", energy: "Energy", waste: "Waste" };
const eventPriorities = { high: "High priority", review: "Review", low: "Low priority" };
const pollutantLabels: Record<Pollutant, string> = { pm25: "PM2.5", pm10: "PM10", no2: "NO₂" };
const refreshInterval = 60_000;
function localTime(iso: string, city: City, date = true) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: CITIES[city].tz, hourCycle: "h23", hour: "2-digit", minute: "2-digit",
    ...(date ? { day: "numeric", month: "short" } : {}),
  }).format(new Date(iso));
}

function BadgeLabel({ badge }: { badge: Badge }) {
  return <span className={"badge badge-" + badge.toLowerCase()}>{badge}</span>;
}

function QualityBadges({ primary, badges }: { primary: Badge; badges: Badge[] }) {
  return <span className="badge-group">
    <BadgeLabel badge={primary} />
    {badges.filter((badge) => badge !== primary && badge !== "OK").map((badge) => <BadgeLabel key={badge} badge={badge} />)}
  </span>;
}

function ScorePair({ pillar, baseline, scenario }: { pillar: Pillar; baseline: Evaluation; scenario: Evaluation }) {
  return <><dt>{definitions[pillar].name}</dt>
    <dd>{value(baseline.pillars[pillar].score)} → {value(scenario.pillars[pillar].score)}</dd></>;
}

function reportMonth(at: string, city: City) {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: CITIES[city].tz })
    .format(Date.parse(at) - 1);
}

function sourceTime(iso: string, city: City, dateOnly = false) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: CITIES[city].tz, day: "numeric", month: "short", year: "numeric",
    ...(dateOnly ? {} : { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" }),
  }).format(new Date(iso));
}

function ReadingTime({ reading, city }: { reading: Reading; city: City }) {
  const period = reading.cadence === "monthly" || reading.cadence === "annual";
  const label = period ? "Period ended" : reading.provenance === "SIMULATED" ? "Calculated for" : "Source time";
  return <span className="reading-time">
    {label} <time dateTime={reading.at}>{sourceTime(period ? new Date(Date.parse(reading.at) - 1).toISOString() : reading.at, city, period)}</time>
    {reading.publishedAt && <> · Published <time dateTime={reading.publishedAt}>{sourceTime(reading.publishedAt, city)}</time></>}
  </span>;
}

function SourceRecord({ reading, city, asOf }: { reading: Reading; city: City; asOf: string }) {
  const verifiedLink = reading.url && /^https?:\/\//i.test(reading.url);
  return <span className="source-record">
    {verifiedLink ? <a href={reading.url} target="_blank" rel="noreferrer">{reading.source}</a> : reading.source}
    <span>{reading.geography} · {reading.cadence}{isStale(reading, Date.parse(asOf)) ? " · stale" : ""}</span>
    <ReadingTime reading={reading} city={city} />
  </span>;
}

function CityScore({ row, evaluation }: { row: DashboardRow; evaluation: Evaluation }) {
  const city = CITIES[row.city];
  const result = evaluation.composite;
  return <article className="city-score">
    <div className="city-score-top">
      <div><h3>{city.name}</h3><span>{city.area}</span></div>
      <span className="time-label" title="Frame time in the city's time zone"><Clock3 size={13} aria-hidden="true" /> {localTime(row.timestamp, row.city)}</span>
    </div>
    <div className="index-line"><strong>{value(result)}</strong><span>/ 100</span><b className={"zone zone-" + (result === null ? "gap" : result >= 75 ? "optimal" : result >= 50 ? "moderate" : "intervention")}>{zone(result)}</b></div>
    <div className="index-scale" aria-label="CSI scale with thresholds at 50 and 75">
      {result !== null && <span style={{ left: result + "%" }} />}
    </div>
    <div className="scale-axis"><span>0</span><span>50</span><span>75</span><span>100</span></div>
    <ul className="score-breakdown" aria-label="Scores by indicator">
      {PILLARS.map((pillar) => {
        const score = evaluation.pillars[pillar].score;
        return <li key={pillar}>
          <div><span>{pillarLabels[pillar]}</span><strong>{value(score)}</strong></div>
          <span className="score-track" aria-hidden="true">
            {score !== null && <span style={{ width: score + "%" }} />}
          </span>
        </li>;
      })}
    </ul>
    <div className="sdg-strip">
      {([11, 12, 13] as const).map((id) =>
        <div key={id}><span>SDG {id}</span><strong>{value(evaluation.sdg[id])}</strong></div>,
      )}
    </div>
  </article>;
}

function EventAlerts({ rows }: { rows: DashboardRow[] }) {
  const active = rows.flatMap((row) => (row.events ?? []).map((event) => ({ ...event, city: row.city })))
    .sort((first, second) => second.confidence - first.confidence || first.id.localeCompare(second.id));
  return <section className="section-block" id="events" aria-labelledby="events-title">
    <div className="section-heading">
      <div><h2 id="events-title">Event alerts</h2><p>Source observations in the selected frame, ranked by Bayesian confidence.</p></div>
      <span className="event-tally"><RadarIcon size={16} aria-hidden="true" /> {active.length} {active.length === 1 ? "event" : "events"}</span>
    </div>
    {active.length ? <div className="event-grid">
      {active.map((event) => <EventCard event={event} city={event.city} key={event.id} />)}
    </div> : <div className="panel event-empty">No unusual events detected in this frame.</div>}
  </section>;
}

function EventCard({ event, city }: { event: EnvironmentalEvent; city: City }) {
  const decision = event.automation;
  return <article className="panel event-card" data-priority={event.priority}>
    <div className="event-top">
      <div><span className="event-city">{CITIES[city].name}</span><h3>{event.title}</h3></div>
      <span className="event-priority">{eventPriorities[event.priority]}</span>
    </div>
    <div className="event-confidence"><strong>{value(event.confidence)}%</strong> model confidence</div>
    <meter min={0} max={100} value={event.confidence} aria-label={event.title + " confidence"} />
    <div className="event-decision" data-status={decision.status}><ShieldCheck size={16} aria-hidden="true" />
      <div><strong>{decision.status === "created" ? "Review record created" : "Automated response blocked"}</strong>
        <p>{decision.status === "created" ? decision.action : decision.reason}</p></div>
    </div>
    <details className="event-evidence">
      <summary>Evidence used <span>{event.evidence.length} {event.evidence.length === 1 ? "signal" : "signals"} <ChevronDown size={15} /></span></summary>
      <ul>{event.evidence.map((item) => <li key={item.group}>
        <div><strong>{item.signal}</strong><BadgeLabel badge={item.provenance} /></div>
        <small>{item.source} · {item.cadence} · {item.cadence === "monthly" ? reportMonth(item.observedAt, city) : localTime(item.observedAt, city)}</small>
        <small>Likelihood ratio {value(item.likelihoodRatio)}× · reliability weight {value(item.weight * 100)}%</small>
      </li>)}</ul>
      {decision.status === "created" && <small className="response-id">Record {decision.recordId}</small>}
    </details>
  </article>;
}

function PillarCard({ pillar, rows, evaluations, asOf }: {
  pillar: Pillar; rows: DashboardRow[]; evaluations: Evaluation[]; asOf: string;
}) {
  const { name, icon: Icon, key, metric, unit } = definitions[pillar];
  return <article className="panel pillar" data-pillar={pillar}>
    <header className="pillar-heading">
      <span className="pillar-icon"><Icon size={17} aria-hidden="true" /></span>
      <div><h3>{name}</h3><small>{pillar === "noise" && rows.length === 1 && rows[0].city === "bengaluru" ? "Daytime Leq" : metric}</small></div>
    </header>
    {rows.map((row, index) => {
      const sample = row.readings[key];
      const status = evaluations[index].pillars[pillar];
      const night = row.readings.noiseNight;
      const annual = row.readings.annualWaste;
      return <div className="pillar-row" key={row.city}>
        {rows.length > 1 && <strong className="pillar-city">{CITIES[row.city].name}</strong>}
        <div className="metric"><strong>{value(sample?.value)}</strong>{sample && <span>{unit}</span>}</div>
        <QualityBadges primary={status.badge} badges={status.badges} />
        {sample && <SourceRecord reading={sample} asOf={asOf} city={row.city} />}
        {row.gaps[pillar] && <small>{row.gaps[pillar]}</small>}
        {!sample && !row.gaps[pillar] && <small>Source interval unavailable</small>}
        {pillar === "air" && row.air24.pm25 && <small className="reading-secondary">
          24-hour PM2.5 · {value(row.air24.pm25.value)} µg/m³
          <ReadingTime reading={row.air24.pm25} city={row.city} />
        </small>}
        {pillar === "noise" && night && <small className="reading-secondary">
          Night {night.value.toFixed(1)} dB(A) · limits {LIMITS.day} day / {LIMITS.night} night
          {night.at !== sample?.at && <ReadingTime reading={night} city={row.city} />}
        </small>}
        {pillar === "energy" && row.readings.sun && <small className="reading-secondary">
          Irradiance {value(row.readings.sun.value)} W/m²
          <ReadingTime reading={row.readings.sun} city={row.city} />
        </small>}
        {pillar === "waste" && annual && <small className="reading-secondary">
          FY 2023–24 reference · {value(annual.value)} t/day generated
          <ReadingTime reading={annual} city={row.city} />
        </small>}
      </div>;
    })}
  </article>;
}

function MonthlyNoise({ row, asOf, history }: {
  row: DashboardRow | undefined; asOf: string; history: ComparisonDataset["monthlyNoise"];
}) {
  const day = row?.readings.noiseDay;
  const night = row?.readings.noiseNight;
  const report = day ?? night;
  const scaleMax = Math.max(day?.value ?? 0, night?.value ?? 0) <= 90 ? 90 : 150;
  const monthly = history?.filter((item) => row && Date.parse(item.at) <= Date.parse(row.timestamp)).map((item) => ({
    month: reportMonth(item.at, "bengaluru"),
    day: item.day?.value ?? null,
    night: item.night?.value ?? null,
  })) ?? [];
  return <article className="panel trend" data-pillar="noise">
    <div className="trend-title">
      <div><span className="trend-city"><Volume2 size={15} /> Bengaluru</span><h3>Monthly noise levels</h3></div>
      {report && <span className="trend-period">{reportMonth(report.at, "bengaluru")}</span>}
    </div>
    <div className="monthly-chart" aria-label="Monthly day and night noise compared with their residential limits">
      {[{ label: "Daytime", reading: day, limit: LIMITS.day }, { label: "Nighttime", reading: night, limit: LIMITS.night }]
        .map(({ label, reading, limit }) => <div key={label} className="benchmark">
          <div className="benchmark-label"><strong>{label}</strong><span>Limit {limit} dB(A)</span></div>
          <div className="benchmark-value">{reading?.value.toFixed(1) ?? "—"} <small>dB(A)</small></div>
          <div className="benchmark-track" aria-hidden="true">
            {reading && <span className="benchmark-fill" style={{ width: reading.value / scaleMax * 100 + "%" }} />}
            <span className="benchmark-limit" style={{ left: limit / scaleMax * 100 + "%" }} />
          </div>
          <div className="benchmark-scale" aria-hidden="true">
            {[0, scaleMax / 3, 2 * scaleMax / 3, scaleMax].map((tick) => <span key={tick}>{tick}</span>)}
          </div>
          {reading && <SourceRecord city="bengaluru" reading={reading} asOf={asOf} />}
        </div>)}
    </div>
    {monthly.length > 1 && <div className="monthly-history">
      <h4>Published monthly history</h4>
      <div className="chart-box">
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
          <BarChart accessibilityLayer data={monthly} margin={{ top: 12, right: 12, left: -4, bottom: 7 }}>
            <CartesianGrid stroke="#e1e6ed" strokeDasharray="3 5" vertical={false} />
            <XAxis dataKey="month" tickFormatter={(month: string) => month.replace(/^(\w{3})\w* /, "$1 ")}
              minTickGap={14} axisLine={false} tickLine={false} tick={{ fontSize: 11 }} />
            <YAxis width={42} domain={[0, scaleMax]} axisLine={false} tickLine={false} tick={{ fontSize: 11 }} />
            <Tooltip formatter={(n) => value(Number(n)) + " dB(A)"} cursor={{ fill: "#f0edf5" }} />
            <ReferenceLine y={LIMITS.day} stroke="#78529d" strokeDasharray="6 3" />
            <ReferenceLine y={LIMITS.night} stroke="#526b95" strokeDasharray="3 3" />
            <Bar name="Daytime Leq" dataKey="day" fill="#8661ae" maxBarSize={30} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Bar name="Nighttime Leq" dataKey="night" fill="#526b95" maxBarSize={30} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>}
    <div className="chart-key">
      <span><i className="series-key" /> Daytime Leq</span><span><i className="comparison-key" /> Nighttime Leq</span>
      <span><i className="threshold-key" /> Residential limits · {LIMITS.day} day / {LIMITS.night} night dB(A)</span>
    </div>
  </article>;
}

const trendLabels: Record<Pillar, string> = {
  air: "Air concentration", noise: "Ambient sound level", energy: "Grid demand", waste: "Simulated bin fill",
};

function nativeReading(reading: Reading | undefined, time: string, lifetime: number) {
  if (!reading) return undefined;
  const age = Date.parse(time) - Date.parse(reading.at);
  return age >= -SLOT && age < lifetime ? reading : undefined;
}

function Trend({ dataset, rows, pillar, pollutant, asOf }: {
  dataset: ComparisonDataset; rows: DashboardRow[]; pillar: Pillar; pollutant: Pollutant; asOf: string;
}) {
  const { city } = dataset;
  const { icon: Icon, key, unit, color } = definitions[pillar];
  const gradient = useId();
  if (pillar === "noise" && city === "bengaluru") {
    return <MonthlyNoise row={rows.at(-1)} asOf={asOf} history={dataset.monthlyNoise} />;
  }
  const trendName = pillar === "air" ? pollutantLabels[pollutant] + " concentration" : trendLabels[pillar];
  const seriesName = pillar === "air" ? "24-hour mean" : trendName;
  const secondName = pillar === "air" ? "Hourly concentration" : pillar === "energy" ? "Irradiance" : undefined;
  const secondUnit = pillar === "energy" ? "W/m²" : unit;
  const secondColor = pillar === "energy" ? "#287e72" : "#526b95";

  const data = rows.map((row) => {
    const first = pillar === "air" ? row.air24[pollutant] : row.readings[key];
    const second = pillar === "air" ? row.readings[pollutant] : pillar === "energy" ? row.readings.sun : undefined;
    const sample = pillar !== "air" && row.gaps[pillar] ? undefined
      : nativeReading(first, row.timestamp, first?.cadence === "hourly" || pillar === "air" ? HOUR : SLOT);
    const secondary = nativeReading(second, row.timestamp, second?.cadence === "hourly" ? HOUR : SLOT);
    return { time: row.timestamp, value: sample?.value ?? null, secondaryValue: secondary?.value ?? null, sample, secondary };
  });
  const readings = data.flatMap((point) => point.value === null ? [] : [point.value]);
  const latest = data.findLast((point) => point.sample)?.sample;
  const latestSecondary = data.findLast((point) => point.secondary)?.secondary;
  const threshold = pillar === "air" ? WHO[pollutant] : pillar === "noise" ? LIMITS.berlinNoise : pillar === "energy" ? LIMITS.grid : LIMITS.waste;
  const showThreshold = pillar !== "energy" || city !== "bengaluru" || readings.some((n) => n >= threshold);
  const hasGaps = readings.length < data.length;
  const simulatedSlots = data.filter(({ sample, secondary }) =>
    sample?.provenance === "SIMULATED" || secondary?.provenance === "SIMULATED").length;
  return <article className="panel trend" data-pillar={pillar}>
    <div className="trend-title">
      <div><span className="trend-city"><Icon size={15} /> {CITIES[city].name}</span><h3>{trendName}</h3></div>
      <span className="trend-period">{pillar === "energy" ? "MW left · W/m² right" : unit + " · local time"}</span>
    </div>
    <dl className="chart-stats">
      <div><dt>Latest {pillar === "air" ? "24-hour mean" : seriesName.toLowerCase()}</dt>
        <dd>{value(latest?.value)} <small>{unit}</small></dd>{latest && <ReadingTime reading={latest} city={city} />}</div>
      <div><dt>{secondName ? "Latest " + secondName.toLowerCase() : "Window low"}</dt>
        <dd>{value(secondName ? latestSecondary?.value : readings.length ? Math.min(...readings) : null)} <small>{secondUnit}</small></dd>
        {latestSecondary && <ReadingTime reading={latestSecondary} city={city} />}</div>
      <div><dt>Window high{pillar === "air" ? " · 24-hour mean" : ""}</dt><dd>{value(readings.length ? Math.max(...readings) : null)} <small>{unit}</small></dd></div>
    </dl>
    <div className="chart-box">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
        <ComposedChart accessibilityLayer data={data} margin={{ top: 13, right: 12, bottom: 6, left: 0 }}>
          <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.28} />
            <stop offset="100%" stopColor={color} stopOpacity={0.02} />
          </linearGradient></defs>
          <CartesianGrid stroke="#e0e9e1" strokeDasharray="3 5" vertical={false} />
          <XAxis dataKey="time" interval="preserveStartEnd" minTickGap={45} axisLine={false} tickLine={false} tickMargin={10}
            tickFormatter={(t: string) => localTime(t, city)} tick={{ fontSize: 10, fill: "#4d6259" }} />
          <YAxis yAxisId="primary" width={38} allowDecimals={false} domain={[0, pillar === "waste" ? 100 : "auto"]} axisLine={false} tickLine={false}
            tickMargin={7} tickFormatter={(n: number) => compact.format(n)} tick={{ fontSize: 11, fill: "#4d6259" }} />
          {pillar === "energy" && <YAxis yAxisId="irradiance" orientation="right" width={37} domain={[0, "auto"]}
            axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: secondColor }} />}
          <Tooltip filterNull={false} cursor={{ stroke: color, strokeDasharray: "3 4", strokeOpacity: 0.55 }}
            content={({ active, label }) => {
              const point = data.find((item) => item.time === label);
              return active && point ? <div className="trend-tooltip">
                <small>Chart slot · {sourceTime(point.time, city)}</small>
                {([{ label: seriesName, reading: point.sample, units: unit }, ...(secondName
                  ? [{ label: secondName, reading: point.secondary, units: secondUnit }] : [])]).map(({ label, reading, units }) =>
                  <div className="tooltip-series" key={label}>
                    <span>{label}</span>
                    {reading ? <><strong>{value(reading.value)} {units}</strong><BadgeLabel badge={reading.provenance} />
                      <ReadingTime reading={reading} city={city} /></> : <small>No reading</small>}
                  </div>,
                )}
              </div> : null;
            }} />
          {showThreshold && <ReferenceLine yAxisId="primary" y={threshold} stroke="#a66732" strokeDasharray="5 5" ifOverflow="extendDomain" />}
          {secondName && <Line yAxisId={pillar === "energy" ? "irradiance" : "primary"} type="stepAfter" dataKey="secondaryValue"
            name={secondName} stroke={secondColor} strokeWidth={1.7} strokeDasharray="4 3" dot={false}
            connectNulls={false} isAnimationActive={false} />}
          <Area yAxisId="primary" type={pillar === "air" ? "stepAfter" : "linear"} dataKey="value" name={seriesName}
            stroke={color} strokeWidth={2.7} fill={"url(#" + gradient + ")"} baseValue={0}
            dot={readings.length === 1 || (city === "bengaluru" && pillar === "energy") ? { r: 2.5, strokeWidth: 0, fill: color } : false}
            activeDot={{ r: 5, fill: color, stroke: "#fff", strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
      {!readings.length && !latestSecondary && <div className="chart-empty"><span>No observations in this interval</span></div>}
    </div>
    <div className="chart-key">
      <span><i className="series-key" /> {seriesName}</span>
      {secondName && <span><i className="comparison-key" style={{ borderColor: secondColor }} /> {secondName}</span>}
      {showThreshold && <span><i className="threshold-key" /> {pillar === "air" ? "WHO 24-hour guideline" : "Threshold"} · {value(threshold)} {unit}</span>}
      {hasGaps && <span className="chart-coverage">{readings.length} of {data.length} {pillar === "energy" ? "demand " : ""}slots plotted</span>}
      {simulatedSlots > 0 && <span>{simulatedSlots} {simulatedSlots === 1 ? "slot includes" : "slots include"} simulated values</span>}
    </div>
    {pillar === "air" && <p className="chart-note">The guideline applies to the 24-hour mean. Hover over either series for its source timestamp.</p>}
    {pillar === "energy" && <p className="chart-note">Demand and irradiance use separate axes. A blank stretch in the demand series indicates missing or unpublished readings.</p>}
  </article>;
}

function Audit({ rows, dataset, asOf, sensitive, levers }: {
  rows: DashboardRow[]; dataset: ComparisonDataset; asOf: string; sensitive: boolean; levers: Levers;
}) {
  const [expanded, setExpanded] = useState(false);
  return <details className="panel audit" onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary><Database size={17} /> {CITIES[dataset.city].name} 15-minute audit <span>{rows.length} slots <ChevronDown size={15} /></span></summary>
    {expanded && <div className="table-scroll"><table>
      <thead><tr>{["Local slot", "PM2.5", "US AQI", "Noise day", "Noise night", "Grid MW", "Bin fill", "CSI", "Alerts"].map((title) => <th key={title} scope="col">{title}</th>)}</tr></thead>
      <tbody>{rows.slice().reverse().map((row) => {
        const item = simulate(row, levers).readings;
        const result = evaluate(row, asOf, sensitive, levers);
        const entries = [item.pm25, item.aqi, item.noiseDay, item.noiseNight, item.grid, item.waste];
        return <tr key={row.timestamp}>
          <th scope="row">{localTime(row.timestamp, row.city)}</th>
          {entries.map((reading, index) => <td key={index} title={reading ? reading.source + " · " + reading.at + " · " + reading.provenance : undefined}>
            {value(reading?.value)}{index === 4 && row.gaps.energy && <BadgeLabel badge="GAP" />}
          </td>)}
          <td>{value(result.composite)}</td><td title={result.alerts.map((alert) => alert.title).join(" · ")}>{result.alerts.length}</td>
        </tr>;
      })}</tbody>
    </table></div>}
  </details>;
}

const leverInfo = [
  { key: "traffic", title: "Traffic calming", unit: "%", detail: "Each 10% lowers PM2.5 by 6% and noise by 1.2 dB." },
  { key: "solar", title: "Solar boost", unit: "%", detail: "Each 10% adds 4 energy score points when irradiance is above zero." },
  { key: "sweeps", title: "Extra waste sweeps", unit: "", detail: "Each sweep reduces simulated bin fill by 8 points." },
] as const;

export default function ObservatoryDashboard() {
  const [activeCity, setActiveCity] = useState<City>("berlin");
  const [compare, setCompare] = useState(false);
  const [window, setWindow] = useState<Window>("24h");
  const [mode, setMode] = useState<Mode>("snapshot");
  const [period, setPeriod] = useState<ReplayPeriod>("review");
  const [tickIdx, setTickIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [metric, setMetric] = useState<Pillar>("air");
  const [pollutant, setPollutant] = useState<Pollutant>("pm25");
  const [sensitive, setSensitive] = useState(false);
  const [levers, setLevers] = useState<Levers>(BASELINE);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ query: string; payload: DashboardPayload }>();
  const [failed, setFailed] = useState<{ query: string; message: string }>();
  const methodRef = useRef<HTMLDetailsElement>(null);

  const city: CitySelection = compare ? "compare" : activeCity;
  const query = new URLSearchParams({ city: mode === "snapshot" ? "compare" : city, window, mode,
    period: mode === "replay" ? period : "review" }).toString();
  const data = loaded?.query === query ? loaded.payload : undefined;
  const datasets = data?.datasets.filter((dataset) => compare || dataset.city === activeCity) ?? [];
  const error = failed?.query === query ? failed.message : undefined;
  const lastIndex = data ? Math.min(...data.datasets.map((dataset) => dataset.rows.length)) - 1 : 0;
  const active = mode === "snapshot" ? lastIndex : Math.min(tickIdx, lastIndex);
  const selectedRows = datasets.flatMap((dataset) => dataset.rows[active] ? [dataset.rows[active]] : []);
  const baseline = data ? selectedRows.map((row) => sensitive ? evaluate(row, data.asOf, true) : row.baseline) : [];
  const scenarios = data ? selectedRows.map((row) => evaluate(row, data.asOf, sensitive, levers)) : [];
  const alerts = scenarios.flatMap(({ alerts }, index) => alerts.map((alert) => ({ ...alert, city: selectedRows[index].city })));
  const alertNoun = alerts.length === 1 ? "alert" : "alerts";
  const hasScenario = Object.values(levers).some(Boolean);

  useEffect(() => {
    const controller = new AbortController();
    let running = false;
    const load = async () => {
      if (running) return;
      running = true;
      try {
        const response = await fetch("/api/dashboard?" + query, { signal: controller.signal });
        if (!response.ok) throw new Error("Dashboard service returned " + response.status + ".");
        const payload = await response.json() as DashboardPayload;
        if (!controller.signal.aborted) {
          setLoaded({ query, payload });
          setFailed(undefined);
        }
      } catch (cause) {
        if (!controller.signal.aborted) setFailed({ query, message: cause instanceof Error ? cause.message : "Could not load the dashboard." });
      } finally {
        running = false;
      }
    };
    void load();
    const refreshVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    const interval = mode === "snapshot" ? globalThis.setInterval(refreshVisible, refreshInterval) : undefined;
    if (mode === "snapshot") document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      controller.abort();
      if (interval !== undefined) globalThis.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [query, mode, attempt]);

  useEffect(() => {
    if (mode !== "replay" || !isPlaying || !data || active >= lastIndex) return;
    const timer = globalThis.setTimeout(() => {
      const next = Math.min(active + 1, lastIndex);
      setTickIdx(next);
      if (next === lastIndex) setIsPlaying(false);
    }, 460);
    return () => globalThis.clearTimeout(timer);
  }, [active, lastIndex, isPlaying, mode, data]);

  function resetReplay() {
    setIsPlaying(false);
    setTickIdx(0);
  }

  function showCity(id: City) {
    if (compare || activeCity !== id) resetReplay();
    setActiveCity(id);
    setCompare(false);
  }

  function moveCityTab(event: KeyboardEvent<HTMLButtonElement>, id: City) {
    const other = id === "berlin" ? "bengaluru" : "berlin";
    const destinations: Record<string, City> = { ArrowLeft: other, ArrowRight: other, Home: "berlin", End: "bengaluru" };
    const destination = destinations[event.key];
    if (!destination) return;
    event.preventDefault();
    showCity(destination);
    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>("#city-tab-" + destination)?.focus();
  }

  function download() {
    if (!data) return;
    const exported = datasets.flatMap((dataset) => dataset.rows.slice(0, active + 1)
      .map((row) => csvRow(row, mode, data.asOf, levers, sensitive)));
    const url = URL.createObjectURL(new Blob([formatCsv(exported)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "observatory-" + city + "-" + mode + ".csv";
    link.click();
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <main>
    <header className="topbar"><div className="page-width topbar-inner">
      <a href="#overview" className="brand"><span className="brand-icon"><Activity size={19} aria-hidden="true" /></span> Environmental Observatory</a>
      <nav aria-label="Sections"><a href="#overview">Overview</a><a href="#events">Events</a><a href="#trends">Trends</a><a href="#simulator">Simulator</a><a href="#audit">Audit</a></nav>
      <a href="#threshold-alerts" className="header-alerts" data-active={alerts.length > 0} aria-live="polite"
        aria-label={data ? `${alerts.length} threshold ${alertNoun}` : "Loading alerts"}>
        <Bell size={14} aria-hidden="true" />
        {data ? <span>{alerts.length} <span className="alert-qualifier">threshold </span>{alertNoun}</span> : "Loading alerts"}
      </a>
    </div></header>

    <div className="page-width body-content">
      <section className="overview-heading" id="overview" aria-labelledby="overview-title">
        <h1 id="overview-title">Monitoring overview</h1>
        <p>{compare ? "Central Berlin and BTM Layout, Bengaluru" : CITIES[activeCity].area}
          {!compare && <span>{CITIES[activeCity].point}</span>}
        </p>
      </section>
      <div className="city-navigation">
        <div role="tablist" aria-label="Cities" className="city-tablist">
          {cityIds.map((id) => <button key={id} type="button" role="tab" id={"city-tab-" + id}
            aria-selected={activeCity === id} aria-controls={"city-panel-" + id} tabIndex={activeCity === id ? 0 : -1}
            onClick={() => showCity(id)} onKeyDown={(event) => moveCityTab(event, id)}>
            <MapPin size={17} aria-hidden="true" />
            <span><strong>{CITIES[id].name}</strong><small>{citySubtitles[id]}</small></span>
          </button>)}
        </div>
        <button type="button" className="action compare-toggle" aria-pressed={compare} onClick={() => { resetReplay(); setCompare((on) => !on); }}>
          <Columns2 size={17} aria-hidden="true" /> Compare cities
        </button>
      </div>
      {cityIds.filter((id) => id !== activeCity).map((id) =>
        <div key={id} role="tabpanel" id={"city-panel-" + id} aria-labelledby={"city-tab-" + id} hidden />,
      )}
      <div role="tabpanel" id={"city-panel-" + activeCity}
        aria-labelledby={compare ? undefined : "city-tab-" + activeCity} aria-label={compare ? "City comparison" : undefined}>
      <section className="panel controls" aria-label="Dashboard controls">
        <label>Window<select value={window} onChange={(event) => { resetReplay(); setWindow(event.target.value as Window); }}>
          <option value="12h">12 hours</option><option value="24h">24 hours</option><option value="48h">48 hours</option>
        </select></label>
        <label>Mode<select value={mode} onChange={(event) => { resetReplay(); setMode(event.target.value as Mode); }}>
          <option value="snapshot">Snapshot</option><option value="replay">Replay</option>
        </select></label>
        {mode === "replay" && <label>Replay period<select value={period} onChange={(event) => { resetReplay(); setPeriod(event.target.value as ReplayPeriod); }}>
          <option value="review">29 Dec archive</option><option value="grid-gap">24 Dec grid gap</option>
        </select></label>}
        <div className="control-actions">
          {mode === "snapshot" && <div className="refresh-status">
            <button type="button" className="action" onClick={() => setAttempt((n) => n + 1)} aria-label="Check for new readings" title="Check for new readings">
              <RefreshCw size={15} aria-hidden="true" />
            </button>
            <span title="The dashboard checks for updates every minute while open. Each reading retains its own source time.">
              {data ? <>Last checked <time dateTime={data.checkedAt}>{sourceTime(data.checkedAt ?? data.asOf, activeCity)}</time></> : "Checking for readings"}
            </span>
          </div>}
          <button type="button" className="action fill" onClick={download} disabled={!data}><ArrowDownToLine size={16} /> Export CSV</button>
        </div>
        {mode === "replay" && <div className="replay-controls">
          <button type="button" className="action" disabled={!data || active >= lastIndex} onClick={() => setIsPlaying((p) => !p)}>
            {isPlaying ? <Pause size={15} /> : <Play size={15} />}{isPlaying ? "Pause" : "Play"}
          </button>
          <button type="button" className="action" disabled={!data || active >= lastIndex} onClick={() => { setIsPlaying(false); setTickIdx(Math.min(active + 1, lastIndex)); }}>
            <SkipForward size={15} /> Step
          </button>
          <button type="button" className="action" disabled={!data} onClick={resetReplay}><RotateCcw size={15} /> Reset</button>
          <label className="scrubber">Frame <input type="range" min={0} max={lastIndex} value={active} disabled={!data}
            onChange={(event) => { setIsPlaying(false); setTickIdx(Number(event.target.value)); }} /></label>
          <span className="frame-count">{data ? active + 1 + " / " + (lastIndex + 1) : "—"}</span>
        </div>}
      </section>

      {error && <div className="panel message" role="alert">{error} <button type="button" className="action" onClick={() => setAttempt((n) => n + 1)}>Retry</button></div>}
      {!data && !error && <div className="panel message" role="status">Loading observations…</div>}

      {data && <>
        <div className="overview-grid" data-compare={compare}>
          <section className="overview-section" aria-labelledby="csi-title">
            <div className="overview-label"><h2 id="csi-title">Sustainability score</h2>
              <a className="text-link" href="#method" onClick={() => {
                if (methodRef.current) methodRef.current.open = true;
              }}><CircleHelp size={15} aria-hidden="true" /> Method</a>
            </div>
            <div className="csi-grid">{selectedRows.map((row, i) => <CityScore key={row.city} row={row} evaluation={scenarios[i]} />)}</div>
          </section>
          <section className="overview-section" aria-labelledby="pillars-title">
            <div className="overview-label"><h2 id="pillars-title">Environmental readings</h2>
              {hasScenario && <span>Policy scenario</span>}
            </div>
            <div className="pillar-grid">{PILLARS.map((pillar) =>
              <PillarCard key={pillar} pillar={pillar} rows={hasScenario ? selectedRows.map((row) => ({
                ...row, ...simulate(row, levers),
              })) : selectedRows} evaluations={scenarios} asOf={data.asOf} />,
            )}</div>
          </section>
        </div>

        <EventAlerts rows={selectedRows} />

        <details className="panel alert-panel" id="threshold-alerts" open={alerts.length > 0}>
          <summary><Bell size={17} aria-hidden="true" /><strong>{alerts.length ? alerts.length + (alerts.length === 1 ? " threshold alert" : " threshold alerts") : "No threshold alerts"}</strong>
            <span>{hasScenario ? "Policy scenario" : "Selected observations"} <ChevronDown size={15} /></span></summary>
          {alerts.length > 0 && <ul>{alerts.map((alert) => <li key={alert.city + alert.id}>
            <BadgeLabel badge={alert.severity} />
            <div><strong>{CITIES[alert.city].name} · {alert.title}</strong><p>{alert.recommendation}</p></div>
          </li>)}</ul>}
        </details>

        <section className="section-block" id="trends">
          <div className="section-heading"><div><h2>Observation trends</h2><p>Source readings through the selected frame, in each city’s local time.</p></div></div>
          <div className="trend-controls">
            <div className="segmented" role="group" aria-label="Trend metric">{PILLARS.map((pillar) => {
              const { icon: Icon, name } = definitions[pillar];
              return <button type="button" key={pillar} data-pillar={pillar} aria-pressed={metric === pillar} onClick={() => setMetric(pillar)}>
                <Icon size={15} aria-hidden="true" />{name}
              </button>;
            })}</div>
            {metric === "air" && <label className="pollutant-select">Pollutant
              <select value={pollutant} onChange={(event) => setPollutant(event.target.value as Pollutant)}>
                {Object.entries(pollutantLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>}
          </div>
          <div className="trend-grid">{datasets.map((dataset) => <Trend key={dataset.city} dataset={dataset}
            rows={dataset.rows.slice(0, active + 1)} pillar={metric} pollutant={pollutant} asOf={data.asOf} />)}</div>
        </section>

        <section className="section-block" id="simulator">
          <div className="section-heading"><div><h2>What-if policy simulator</h2><p>Explore assumed responses for the selected frame.</p></div></div>
          <div className="sim-grid">
            <div className="panel levers">
              <div className="panel-title"><h3><SlidersHorizontal size={17} /> Policy levers</h3>
                <button type="button" className="action" disabled={!hasScenario} onClick={() => setLevers(BASELINE)}>Reset levers</button></div>
              {leverInfo.map(({ key, title, unit, detail }) => <div className="lever" key={key}>
                <span><label htmlFor={"lever-" + key}><strong>{title}</strong></label><output htmlFor={"lever-" + key}>{levers[key]}{unit}</output></span>
                <input type="range" id={"lever-" + key} aria-describedby={"lever-detail-" + key} min={0} max={LEVER_LIMITS[key]} value={levers[key]}
                  onChange={(event) => setLevers((current) => ({ ...current, [key]: Number(event.target.value) }))} />
                <small id={"lever-detail-" + key}>{detail}</small>
              </div>)}
            </div>
            {selectedRows.map((row, index) => <article className="panel radar-panel" key={row.city}>
              <h3>{CITIES[row.city].name}</h3>
              <p>Baseline {value(baseline[index].composite)} <ArrowRight size={14} /> Scenario {value(scenarios[index].composite)}</p>
              {PILLARS.every((pillar) => scenarios[index].pillars[pillar].score !== null) ? <div className="radar-box">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={210}>
                  <RadarChart data={PILLARS.map((pillar) => ({
                    pillar: pillarLabels[pillar],
                    baseline: baseline[index].pillars[pillar].score,
                    scenario: scenarios[index].pillars[pillar].score,
                  }))} outerRadius="72%">
                    <PolarGrid stroke="#d8e4db" gridType="circle" />
                    <PolarAngleAxis dataKey="pillar" tick={{ fontSize: 12, fill: "#3d5850" }} />
                    <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                    <Radar name="Scenario" dataKey="scenario" stroke="#1c8067" fill="#1c8067" strokeWidth={2} fillOpacity={0.24} isAnimationActive={false} />
                    <Radar name="Baseline" dataKey="baseline" stroke="#526b95" strokeDasharray="4 3" fill="none" strokeWidth={2} isAnimationActive={false} />
                    <Tooltip /><Legend />
                  </RadarChart>
                </ResponsiveContainer>
              </div> : <dl aria-label="Pillar scores with incomplete coverage">
                {PILLARS.map((pillar) => <ScorePair key={pillar} pillar={pillar} baseline={baseline[index]} scenario={scenarios[index]} />)}
              </dl>}
            </article>)}
          </div>
        </section>

        <section className="section-block" id="audit">
          <div className="section-heading"><div><h2>Audit &amp; export</h2><p>Each 15-minute slot shows the available source values. Hover over a reading to see its observation timestamp.</p></div>
            <button type="button" className="action" onClick={download}><ArrowDownToLine size={16} /> Export CSV</button></div>
          <div className="audit-stack">{datasets.map((dataset) => <Audit key={dataset.city} dataset={dataset}
            rows={dataset.rows.slice(0, active + 1)} asOf={data.asOf} levers={levers} sensitive={sensitive} />)}</div>
        </section>

        <details id="method" ref={methodRef} className="panel method">
          <summary><CircleHelp size={18} /> Formula &amp; source provenance <span><ChevronDown size={16} /></span></summary>
          <div className="method-body">
            <label className="toggle"><input type="checkbox" checked={sensitive} onChange={(event) => setSensitive(event.target.checked)} />
              Use alternate weights and 30% weakest-pillar sensitivity</label>
            <div className="formula-grid">{PILLARS.map((pillar) => <div key={pillar}>
              <strong>{definitions[pillar].name}</strong><span>{(sensitive ? SENSITIVITY[pillar] : WEIGHTS[pillar]) * 100}%</span>
            </div>)}</div>
            <p>The Sustainability Score (CSI) is the weighted mean of four normalized indicators. Source periods and coverage areas vary by indicator. Sensitivity mode blends 70% of the alternate weighted mean with 30% of the lowest indicator score. An incomplete indicator leaves the score blank.</p>
            <ul>
              <li>Air = 100 − 20 × worst ratio to the WHO 24-hour guideline. The score can use an hourly value when a complete mean is unavailable. Air alerts require a complete 24-hour mean.</li>
              <li>Noise = 100 − 2 × max(0, loudest available Leq − 40).</li>
              <li>Energy = 100 − 60 × (MW − reference load) ÷ reference span + up to 15 points for irradiance. Berlin uses 36,000 and 32,000 MW. Karnataka uses 9,500 and 9,500 MW.</li>
              <li>Waste = 100 − simulated bin fill percent. BBMP’s annual waste estimate provides historical context.</li>
              <li>SDG 11 = 55% air and 45% noise. SDG 12 = waste. SDG 13 = 75% energy and 25% air. Each is a project indicator on a 0–100 scale.</li>
            </ul>
            <p>Badge order {PRECEDENCE.join(" > ")}. Readings become stale after 24 hours for hourly data, 6 hours for quarter-hour or delayed data, and 45 days for monthly data. Annual data keeps its anchor tag. Replay staleness is assessed as of 29 Dec 2026.</p>
            <h3>Bayesian event confidence</h3>
            <p>Each candidate starts with a {EVENT_PRIOR * 100}% prior. The model multiplies the prior odds by each evidence group’s likelihood ratio raised to its reliability weight. It counts correlated readings from a single group once and uses source timestamps to test overlap. Assumed likelihoods make these prototype confidence estimates.</p>
            <p>Only the latest snapshot can create an in-app review record. It needs at least {AUTO_CONFIDENCE}% confidence, two independent evidence groups from the last 90 minutes, and a measured signal. Replay, simulated readings and the What-If controls cannot initiate a response.</p>
            {selectedRows.map((row) => <div className="provenance" key={row.city}><h3>{CITIES[row.city].name}</h3>
              {Object.entries(row.readings).map(([key, reading]) => reading && <div className="provenance-row" key={key}>
                <strong>{readingName[key as Metric]}</strong><span>{value(reading.value)}</span>
                <BadgeLabel badge={reading.provenance} /><SourceRecord reading={reading} city={row.city} asOf={data.asOf} />
              </div>)}
              {!!data.datasets.find((dataset) => dataset.city === row.city)?.context.length &&
                <h4>Additional archive and station records</h4>}
              {data.datasets.find((dataset) => dataset.city === row.city)?.context.map((reading) =>
                <div className="provenance-row" key={reading.source}><strong>{reading.source}</strong><span>{value(reading.value)}</span>
                  <BadgeLabel badge={reading.provenance} /><SourceRecord reading={reading} city={row.city} asOf={data.asOf} /></div>,
              )}
            </div>)}
          </div>
        </details>
      </>}
      </div>
    </div>
  </main>;
}
