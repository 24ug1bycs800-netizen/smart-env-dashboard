"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Wind,
  Volume2,
  Zap,
  Trash2,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Radio,
  Download,
  LayoutDashboard,
  Table2,
  Clock,
  Sliders,
  MapPin,
  TrendingUp,
  ArrowRight,
} from "lucide-react";
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  Bar,
  BarChart,
  Cell,
  LabelList,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  ScatterChart,
  Scatter,
  ZAxis,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
  Brush,
} from "recharts";

const SERIF = { fontFamily: '"Times New Roman", Times, Georgia, serif' };
const CARD = "bg-white border border-[#E5E2DC] rounded-2xl p-6 shadow-sm";
const GRID = "#E5E2DC";
const TOOLTIP = {
  backgroundColor: "#fff",
  borderColor: GRID,
  borderRadius: 10,
  fontSize: 12,
};
const AXIS = { stroke: "#64748b", fontSize: 11, tickLine: false };

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const shortTime = (t: unknown) =>
  String(t ?? "").match(/\d{1,2}:\d{2}/)?.[0] ?? String(t ?? "");
const scoreColor = (s: number) =>
  s >= 75 ? "#059669" : s >= 50 ? "#d97706" : "#e11d48";

const SOURCE_STYLE: Record<string, string> = {
  measured: "bg-emerald-100 text-emerald-900",
  modelled: "bg-sky-100 text-sky-900",
  delayed: "bg-amber-100 text-amber-900",
  estimated: "bg-amber-100 text-amber-900",
  simulated: "bg-rose-100 text-rose-800",
};

function SourceBadge({ source = "unknown" }: { source?: string }) {
  return (
    <span
      className={`inline-block px-2 rounded text-[10px] font-bold uppercase ${SOURCE_STYLE[source] ?? "bg-slate-100 text-slate-700"}`}
    >
      {source}
    </span>
  );
}

/* Used when /public/hero.jpg is missing, so the banner is never a broken icon. */
function Skyline() {
  const towers = [
    [20, 90],
    [75, 130],
    [130, 70],
    [185, 150],
    [245, 105],
    [300, 170],
    [365, 85],
    [420, 140],
    [480, 110],
    [540, 160],
    [605, 75],
    [660, 120],
    [720, 95],
  ];
  return (
    <svg
      viewBox="0 0 780 220"
      preserveAspectRatio="xMidYMax slice"
      className="w-full h-full"
      role="img"
      aria-label="Illustrated city skyline"
    >
      <rect width="780" height="220" fill="#d1fae5" />
      <circle cx="690" cy="45" r="24" fill="#fbbf24" />
      {towers.map(([x, h], i) => (
        <g key={x}>
          <rect
            x={x}
            y={200 - h}
            width="44"
            height={h}
            rx="3"
            fill={i % 2 ? "#065f46" : "#0f766e"}
          />
          {Array.from({ length: Math.floor(h / 22) }).map((_, r) => (
            <g key={r} fill="#fef3c7">
              <rect x={x + 9} y={210 - h + r * 20} width="8" height="9" />
              <rect x={x + 27} y={210 - h + r * 20} width="8" height="9" />
            </g>
          ))}
        </g>
      ))}
      <rect y="200" width="780" height="20" fill="#334155" />
    </svg>
  );
}

/* Shows /public/<kind>.jpg, or the drawing below if that file is missing. */
function CardImage({ kind }: { kind: "air" | "noise" | "grid" | "bin" }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <CardArt kind={kind} />;
  return (
    <img
      src={`/${{ air: "air", noise: "noise", grid: "energy", bin: "waste" }[kind]}.jpg`}
      alt=""
      onError={() => setFailed(true)}
      className="w-full h-24 object-cover rounded-xl"
    />
  );
}

function CardArt({ kind }: { kind: "air" | "noise" | "grid" | "bin" }) {
  const art = {
    air: (
      <>
        <rect width="240" height="90" fill="#e0f2fe" />
        <circle cx="196" cy="22" r="12" fill="#fbbf24" />
        <g fill="#fff">
          <circle cx="60" cy="34" r="15" />
          <circle cx="80" cy="28" r="20" />
          <circle cx="102" cy="36" r="13" />
          <rect x="60" y="34" width="42" height="15" />
        </g>
        <g stroke="#0284c7" strokeWidth="4" strokeLinecap="round" fill="none">
          <path d="M30 64h105q14 0 10-12" />
          <path d="M70 77h110q16 0 11-13" />
        </g>
      </>
    ),
    noise: (
      <>
        <rect width="240" height="90" fill="#fef3c7" />
        <path d="M58 34h20l24-20v62L78 56H58z" fill="#b45309" />
        <g stroke="#d97706" strokeWidth="5" strokeLinecap="round" fill="none">
          <path d="M116 31q11 14 0 28" />
          <path d="M134 21q21 24 0 48" />
          <path d="M153 12q30 33 0 66" />
        </g>
      </>
    ),
    grid: (
      <>
        <rect width="240" height="90" fill="#d1fae5" />
        <g stroke="#065f46" strokeWidth="3" fill="none">
          <path d="M45 82 65 12l20 70M52 58h26M58 38h14M40 26h50" />
          <path d="M175 82l20-70 20 70M182 58h26M188 38h14M170 26h50" />
          <path d="M90 26q40 24 80 0" />
        </g>
        <path d="M128 30 108 58h16l-8 24 28-34h-17l11-18z" fill="#f59e0b" />
      </>
    ),
    bin: (
      <>
        <rect width="240" height="90" fill="#ede9fe" />
        <g fill="#6d28d9">
          <rect x="92" y="28" width="56" height="54" rx="6" />
          <rect x="84" y="17" width="72" height="9" rx="4" />
          <rect x="108" y="9" width="24" height="9" rx="3" />
        </g>
        <g stroke="#ede9fe" strokeWidth="5" strokeLinecap="round">
          <path d="M106 39v32M120 39v32M134 39v32" />
        </g>
        <rect y="82" width="240" height="8" fill="#a78bfa" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 240 90"
      preserveAspectRatio="xMidYMid slice"
      className="w-full h-24 rounded-xl"
      aria-hidden="true"
    >
      {art[kind]}
    </svg>
  );
}

function ChartCard({
  title,
  note,
  children,
  className = "",
  height = "h-72",
}: {
  title: string;
  note: string;
  children: React.ReactElement;
  className?: string;
  height?: string;
}) {
  return (
    <div className={`${CARD} ${className}`}>
      <div className="border-b border-[#E5E2DC] pb-3 mb-4">
        <h3 className="text-lg font-bold">{title}</h3>
        <p className="text-xs text-slate-500">{note}</p>
      </div>
      <div className={height}>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [hours, setHours] = useState(24);
  const [tab, setTab] = useState<"observations" | "simulator" | "logs">(
    "observations",
  );
  const [loading, setLoading] = useState(true);
  const [liveClock, setLiveClock] = useState("");
  const [heroFailed, setHeroFailed] = useState(false);
  const [trafficReduction, setTrafficReduction] = useState(15);
  const [solarBoost, setSolarBoost] = useState(20);
  const [extraPickups, setExtraPickups] = useState(1);
  const requestId = useRef(0);

  const loadData = useCallback(async () => {
    const id = ++requestId.current; // ignore slow, outdated responses
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard?hours=${hours}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`API returned ${res.status}`);
      const json = await res.json();
      if (id !== requestId.current) return;
      setData(json);
      setError(null);
    } catch (err) {
      if (id !== requestId.current) return;
      setError(
        err instanceof Error ? err.message : "Failed to load dashboard data.",
      );
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [hours]);

  useEffect(() => {
    loadData();
    const timer = setInterval(loadData, 60000);
    return () => clearInterval(timer);
  }, [loadData]);

  useEffect(() => {
    const tick = () =>
      setLiveClock(
        new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/Berlin" }) +
          " Berlin",
      );
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  if (!data) {
    return (
      <div
        style={SERIF}
        className="min-h-screen bg-[#F8F7F4] text-slate-900 flex flex-col items-center justify-center gap-4 p-6 text-center"
      >
        {loading ? (
          <>
            <RefreshCw className="w-10 h-10 text-emerald-800 animate-spin" />
            <p className="text-xl">Loading Urban Observatory...</p>
          </>
        ) : (
          <>
            <AlertTriangle className="w-10 h-10 text-amber-700" />
            <p className="text-xl font-bold">Unable to load dashboard data</p>
            <p className="text-sm text-slate-600">
              {error || "Check that /api/dashboard is running."}
            </p>
            <button
              onClick={loadData}
              className="px-4 py-2 rounded-lg bg-emerald-900 text-white text-sm font-bold"
            >
              Retry
            </button>
          </>
        )}
      </div>
    );
  }

  const {
    csi = 0,
    scores = { airScore: 0, noiseScore: 0, energyScore: 0, wasteScore: 0 },
    latest = {
      pm25: 0,
      pm10: 0,
      no2: 0,
      noiseDb: 0,
      gridMw: 0,
      solar: 0,
      wasteFillPct: 0,
    },
    hourlySeries = [],
    liveNoiseStations = [],
    noiseSensorCount = 0,
    decisions = [],
    updatedAt = "",
  } = data;

  const sources: Record<string, string> = latest.sources ?? {};

  const stations = liveNoiseStations.map((s: any) => ({
    ...s,
    lat: Number(s.lat),
    lon: Number(s.lon),
    laeq: Number(s.laeq),
  }));

  /* Simulator: apply only the CHANGE caused by the levers to the server's scores,
     so zero levers always equals the live baseline. */
  const model = (traffic: number, solar: number, pickups: number) => {
    const air =
      Math.max(latest.pm25 / 15, latest.pm10 / 45, latest.no2 / 25) *
      (1 - traffic * 0.008);
    const noise = latest.noiseDb - traffic * 0.22;
    // Panels only help when the sun is out. 600 W/m² = full effect (an assumption).
    const sun = Math.min(1, Math.max(0, latest.solar / 600));
    const grid = latest.gridMw * (1 - solar * 0.004 * sun);
    const waste = Math.max(
      Math.min(12, latest.wasteFillPct),
      latest.wasteFillPct - pickups * 18,
    );
    return {
      air: clamp(100 - (air / 5) * 100),
      noise: clamp(100 - Math.max(0, noise - 40) * 2),
      energy: clamp(
        100 -
          ((grid - 36000) / 32000) * 60 +
          Math.min(15, Math.round((latest.solar + solar * 6 * sun) / 40)),
      ),
      waste: clamp(100 - waste),
    };
  };
  const base = model(0, 0, 0);
  const next = model(trafficReduction, solarBoost, extraPickups);
  const sim = {
    air: clamp(scores.airScore + next.air - base.air),
    noise: clamp(scores.noiseScore + next.noise - base.noise),
    energy: clamp(scores.energyScore + next.energy - base.energy),
    waste: clamp(scores.wasteScore + next.waste - base.waste),
  };
  const weigh = (a: number, n: number, e: number, w: number) =>
    0.3 * a + 0.25 * n + 0.25 * e + 0.2 * w;
  const simCsi = clamp(
    csi +
      weigh(sim.air, sim.noise, sim.energy, sim.waste) -
      weigh(
        scores.airScore,
        scores.noiseScore,
        scores.energyScore,
        scores.wasteScore,
      ),
  );

  const pillars = [
    {
      subject: "Air",
      weight: 0.3,
      baseline: scores.airScore,
      simulated: sim.air,
    },
    {
      subject: "Noise",
      weight: 0.25,
      baseline: scores.noiseScore,
      simulated: sim.noise,
    },
    {
      subject: "Energy",
      weight: 0.25,
      baseline: scores.energyScore,
      simulated: sim.energy,
    },
    {
      subject: "Waste",
      weight: 0.2,
      baseline: scores.wasteScore,
      simulated: sim.waste,
    },
  ];

  const kpis = [
    {
      source: sources.pm25,
      label: "Air (PM2.5)",
      value: latest.pm25,
      unit: "µg/m³",
      sub: `PM10: ${latest.pm10} · NO₂: ${latest.no2}`,
      score: scores.airScore,
      Icon: Wind,
      art: "air" as const,
    },
    {
      source: sources.noiseDb,
      label: "Noise",
      value: latest.noiseDb,
      unit: "dB(A)",
      sub: "Limit: 65 dB",
      score: scores.noiseScore,
      Icon: Volume2,
      art: "noise" as const,
    },
    {
      source: sources.gridMw,
      label: "German Grid",
      value: latest.gridMw,
      unit: "MW",
      sub: `Solar: ${latest.solar} W/m²`,
      score: scores.energyScore,
      Icon: Zap,
      art: "grid" as const,
    },
    {
      source: sources.wasteFillPct,
      label: "Bin Fill",
      value: latest.wasteFillPct,
      unit: "%",
      sub: "Assumed fill rate",
      score: scores.wasteScore,
      Icon: Trash2,
      art: "bin" as const,
    },
  ];

  const downloadCsv = () => {
    const keys = [
      "timestamp",
      "pm25",
      "pm10",
      "no2",
      "noiseDb",
      "gridMw",
      "solar",
      "wasteFillPct",
    ];
    const header =
      "timestamp,pm25,pm10,no2,noise_db,grid_mw,solar_wm2,bin_fill_pct,air_source,noise_source,grid_source,solar_source,waste_source";
    const rows = hourlySeries.map((r: any) =>
      [
        ...keys.map((k) => r[k]),
        ...["pm25", "noiseDb", "gridMw", "solar", "wasteFillPct"].map(
          (k) => r.sources?.[k],
        ),
      ]
        .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
        .join(","),
    );
    const url = URL.createObjectURL(
      new Blob([[header, ...rows].join("\n")], { type: "text/csv" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `sdg11_log_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const timeAxis = (
    <XAxis
      dataKey="timestamp"
      tickFormatter={shortTime}
      minTickGap={32}
      {...AXIS}
    />
  );
  const tooltip = <Tooltip contentStyle={TOOLTIP} />;
  const legend = (
    <Legend
      verticalAlign="top"
      height={28}
      iconType="circle"
      wrapperStyle={{ fontSize: 12 }}
    />
  );
  const grid = (
    <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
  );

  const levers = [
    {
      label: "Traffic calming (% less traffic)",
      value: trafficReduction,
      set: setTrafficReduction,
      max: 40,
    },
    {
      label: "Solar microgrid boost (%)",
      value: solarBoost,
      set: setSolarBoost,
      max: 50,
    },
    {
      label: "Extra waste collection sweeps",
      value: extraPickups,
      set: setExtraPickups,
      max: 2,
    },
  ];
  const tabs = [
    { id: "observations", label: "Observations", Icon: LayoutDashboard },
    { id: "simulator", label: "What-If Simulator", Icon: Sliders },
    { id: "logs", label: "Log Table", Icon: Table2 },
  ] as const;

  return (
    <div
      style={SERIF}
      className="min-h-screen bg-[#F8F7F4] text-slate-900 p-4 md:p-8"
    >
      <div className="max-w-7xl mx-auto space-y-6">
        <header className="bg-white border border-[#E5E2DC] rounded-2xl overflow-hidden shadow-sm">
          <div className="h-48 md:h-72">
            {heroFailed ? (
              <Skyline />
            ) : (
              <img
                src="/hero.jpg"
                alt="City skyline"
                onError={() => setHeroFailed(true)}
                className="w-full h-full object-cover"
              />
            )}
          </div>
          <div className="p-6 md:p-8 space-y-4">
            <div className="flex flex-wrap justify-between gap-2 text-xs">
              <span className="font-bold uppercase tracking-widest text-emerald-900">
                UN SDG 11 · Sustainable Communities
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <Clock className="w-3.5 h-3.5" /> {liveClock || updatedAt}
              </span>
            </div>
            <h1 className="text-3xl md:text-5xl font-bold tracking-tight">
              Smart Environmental Monitoring Observatory
            </h1>
            {error && (
              <p className="text-sm text-rose-700 font-bold">
                Sync failed ({error}). Showing the last data received.
              </p>
            )}
            <div className="flex flex-wrap justify-between gap-3 border-t border-[#E5E2DC] pt-4">
              <div className="flex flex-wrap gap-2">
                {tabs.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    onClick={() => setTab(id)}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold ${tab === id ? "bg-emerald-900 text-white" : "bg-[#F8F7F4] border border-[#E5E2DC]"}`}
                  >
                    <Icon className="w-4 h-4" /> {label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                {[12, 24, 48].map((h) => (
                  <button
                    key={h}
                    onClick={() => setHours(h)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold ${hours === h ? "bg-emerald-900 text-white" : "bg-[#F8F7F4] border border-[#E5E2DC]"}`}
                  >
                    {h}H
                  </button>
                ))}
                <button
                  onClick={loadData}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border border-[#E5E2DC]"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
                  />{" "}
                  Sync
                </button>
              </div>
            </div>
          </div>
        </header>

        {tab === "observations" && (
          <div className="space-y-6">
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {/* Upgraded Sustainability Index Card */}
              <div className="sm:col-span-2 lg:col-span-1 bg-white border border-[#E5E2DC] rounded-2xl overflow-hidden shadow-sm flex flex-col justify-between">
                <div>
                  <div
                    className="h-2 w-full"
                    style={{ backgroundColor: scoreColor(csi) }}
                  />
                  <div className="p-5 pb-0 flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
                      Sustainability Index
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                        csi >= 75
                          ? "bg-emerald-50 text-emerald-900 border-emerald-200"
                          : csi >= 50
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-rose-50 text-rose-800 border-rose-200"
                      }`}
                    >
                      {csi >= 75 ? "Optimal" : csi >= 50 ? "Watch" : "Action"}
                    </span>
                  </div>
                </div>

                <div className="px-5 my-4 text-center">
                  <div className="inline-flex items-baseline justify-center">
                    <span
                      className="text-6xl font-bold tracking-tight"
                      style={{ color: scoreColor(csi) }}
                    >
                      {csi}
                    </span>
                    <span className="text-lg text-slate-400 font-normal ml-1">
                      /100
                    </span>
                  </div>

                  <p className="text-sm font-bold text-slate-900 mt-1">
                    {csi >= 75
                      ? "Optimal Sustainability"
                      : csi >= 50
                        ? "Moderate, keep watch"
                        : "Intervention Required"}
                  </p>

                  {/* 3-Zone Visual Threshold Bar */}
                  <div className="mt-4">
                    <div className="relative h-2.5 w-full rounded-full overflow-hidden flex bg-[#F8F7F4] border border-[#E5E2DC]">
                      <div className="w-1/2 bg-rose-200/80 border-r border-white" />
                      <div className="w-1/4 bg-amber-300/90 border-r border-white" />
                      <div className="w-1/4 bg-emerald-600/85" />
                    </div>
                    <div className="relative h-3 w-full">
                      <div
                        className="absolute -top-1 -translate-x-1/2 w-3 h-3 rounded-full bg-slate-900 border-2 border-white shadow"
                        style={{ left: `${Math.min(98, Math.max(2, csi))}%` }}
                      />
                    </div>
                    <div className="relative h-4 text-[10px] text-slate-400 mt-0.5">
                      <span className="absolute left-0">0</span>
                      <span className="absolute left-1/2 -translate-x-1/2">
                        50
                      </span>
                      <span className="absolute left-3/4 -translate-x-1/2">
                        75
                      </span>
                      <span className="absolute right-0">100</span>
                    </div>
                  </div>
                </div>

                <div className="bg-[#F8F7F4] border-t border-[#E5E2DC] px-5 py-3 text-[11px] text-slate-600 flex items-center justify-between">
                  <span>4-Pillar Composite</span>
                  <span className="font-bold text-slate-800">UN SDG 11</span>
                </div>
              </div>
              {kpis.map(
                ({ label, value, unit, sub, score, Icon, art, source }) => (
                  <div key={label} className={`${CARD} space-y-2`}>
                    <CardImage kind={art} />
                    <div className="flex justify-between text-xs font-bold uppercase text-slate-600">
                      {label} <Icon className="w-4 h-4" />
                    </div>
                    <div className="text-2xl font-bold">
                      {value}{" "}
                      <span className="text-xs font-normal text-slate-500">
                        {unit}
                      </span>
                    </div>
                    <SourceBadge source={source} />
                    <div className="text-xs text-slate-500">
                      {sub} · Score {score}
                    </div>
                    <div className="h-1.5 rounded bg-slate-200">
                      <div
                        className="h-full rounded"
                        style={{
                          width: `${clamp(score)}%`,
                          background: scoreColor(score),
                        }}
                      />
                    </div>
                  </div>
                ),
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <ChartCard
                title={`Air Quality (${hours}H)`}
                note="µg/m³, hourly model output. Dashed line: WHO 24-hour PM2.5 guideline of 15."
              >
                <ComposedChart data={hourlySeries}>
                  <defs>
                    <linearGradient id="pmFill" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor="#0284c7"
                        stopOpacity={0.45}
                      />
                      <stop
                        offset="100%"
                        stopColor="#0284c7"
                        stopOpacity={0.03}
                      />
                    </linearGradient>
                  </defs>
                  {grid}
                  {timeAxis}
                  <YAxis {...AXIS} />
                  {tooltip}
                  {legend}
                  <ReferenceLine
                    y={15}
                    stroke="#e11d48"
                    strokeDasharray="5 5"
                  />
                  <Area
                    type="monotone"
                    dataKey="pm25"
                    name="PM2.5"
                    stroke="#0284c7"
                    strokeWidth={2}
                    fill="url(#pmFill)"
                  />
                  <Line
                    type="monotone"
                    dataKey="pm10"
                    name="PM10"
                    stroke="#7c3aed"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="no2"
                    name="NO₂"
                    stroke="#059669"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Brush
                    dataKey="timestamp"
                    height={20}
                    stroke="#065f46"
                    tickFormatter={shortTime}
                  />
                </ComposedChart>
              </ChartCard>

              <ChartCard
                title={`Grid Load vs Solar (${hours}H)`}
                note="Left: Germany-wide load in MW (recent slots carry the last published value). Right: Berlin solar W/m²."
              >
                <ComposedChart data={hourlySeries}>
                  {grid}
                  {timeAxis}
                  <YAxis yAxisId="mw" domain={["auto", "auto"]} {...AXIS} />
                  <YAxis yAxisId="sun" orientation="right" {...AXIS} />
                  {tooltip}
                  {legend}
                  <Area
                    yAxisId="sun"
                    type="monotone"
                    dataKey="solar"
                    name="Solar"
                    stroke="#f59e0b"
                    fill="#fde68a"
                    fillOpacity={0.6}
                  />
                  <Line
                    yAxisId="mw"
                    type="monotone"
                    dataKey="gridMw"
                    name="Grid MW"
                    stroke="#065f46"
                    strokeWidth={2.5}
                    dot={false}
                  />
                </ComposedChart>
              </ChartCard>

              <ChartCard
                title={`Noise and Bin Fill (${hours}H)`}
                note="Noise history is estimated from the current reading; bin fill is simulated."
              >
                <ComposedChart data={hourlySeries}>
                  {grid}
                  {timeAxis}
                  <YAxis
                    yAxisId="db"
                    domain={[30, (max: number) => Math.max(80, Math.ceil(max))]}
                    {...AXIS}
                  />
                  <YAxis
                    yAxisId="pct"
                    orientation="right"
                    domain={[0, 100]}
                    {...AXIS}
                  />
                  {tooltip}
                  {legend}
                  <ReferenceLine
                    yAxisId="db"
                    y={65}
                    stroke="#e11d48"
                    strokeDasharray="5 5"
                  />
                  <Bar
                    yAxisId="pct"
                    dataKey="wasteFillPct"
                    name="Bin fill %"
                    fill="#c4b5fd"
                  />
                  <Line
                    yAxisId="db"
                    type="monotone"
                    dataKey="noiseDb"
                    name="Noise dB"
                    stroke="#b45309"
                    strokeWidth={2.5}
                    dot={false}
                  />
                </ComposedChart>
              </ChartCard>

              <ChartCard
                title="Pillar Scores"
                note="Out of 100. Green is good, amber needs watching, red is bad."
              >
                <BarChart
                  data={pillars}
                  layout="vertical"
                  margin={{ right: 30 }}
                >
                  <XAxis type="number" domain={[0, 100]} {...AXIS} />
                  <YAxis
                    type="category"
                    dataKey="subject"
                    width={60}
                    {...AXIS}
                  />
                  {tooltip}
                  <Bar dataKey="baseline" name="Score" radius={[0, 8, 8, 0]}>
                    {pillars.map((p) => (
                      <Cell key={p.subject} fill={scoreColor(p.baseline)} />
                    ))}
                    <LabelList
                      dataKey="baseline"
                      position="right"
                      fontSize={12}
                    />
                  </Bar>
                </BarChart>
              </ChartCard>
            </div>

            {decisions.length > 0 && (
              <div className={CARD}>
                <h3 className="flex items-center gap-2 text-lg font-bold mb-4">
                  <ShieldAlert className="w-5 h-5" /> Policy Recommendations
                </h3>
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {decisions.map((item: any, i: number) => (
                    <div
                      key={i}
                      className="flex gap-2 bg-[#F8F7F4] border border-[#E5E2DC] rounded-xl p-3.5 text-xs"
                    >
                      {item.priority === "OPTIMAL" ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-800 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                      )}
                      <div>
                        <div className="font-bold">
                          {item.title}{" "}
                          <span className="text-slate-500">
                            · {item.priority}
                          </span>
                        </div>
                        <div className="text-slate-600">{item.action}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <ChartCard
                title="Noise Sensor Positions"
                note={`Up to 12 of ${noiseSensorCount} sensors near central Berlin. Red is above 65 dB.`}
                className="lg:col-span-7"
              >
                <ScatterChart margin={{ bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
                  <XAxis
                    type="number"
                    dataKey="lon"
                    name="Longitude"
                    domain={["auto", "auto"]}
                    {...AXIS}
                  />
                  <YAxis
                    type="number"
                    dataKey="lat"
                    name="Latitude"
                    domain={["auto", "auto"]}
                    {...AXIS}
                  />
                  <ZAxis
                    type="number"
                    dataKey="laeq"
                    name="Noise (dB)"
                    range={[80, 400]}
                  />
                  {tooltip}
                  <Scatter data={stations}>
                    {stations.map((s: any, i: number) => (
                      <Cell
                        key={`${s.id}-${i}`}
                        fill={s.laeq > 65 ? "#e11d48" : "#059669"}
                        fillOpacity={0.75}
                      />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ChartCard>
              <div className={`${CARD} lg:col-span-5`}>
                <h3 className="flex items-center gap-2 text-lg font-bold mb-3">
                  <Radio className="w-5 h-5" /> Stations{" "}
                  <MapPin className="w-4 h-4 text-slate-400" />
                </h3>
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {stations.length === 0 && (
                    <p className="text-xs text-slate-500">
                      No live sensors right now. Noise values are simulated.
                    </p>
                  )}
                  {stations.map((s: any, i: number) => (
                    <div
                      key={`${s.id}-${i}`}
                      className="flex justify-between bg-[#F8F7F4] border border-[#E5E2DC] rounded-xl px-3 py-2 text-xs"
                    >
                      <div>
                        <b>Station #{s.id}</b>
                        <div className="text-slate-500">
                          {s.lat.toFixed(2)}°N, {s.lon.toFixed(2)}°E
                        </div>
                      </div>
                      <div className="text-right">
                        <b>{s.laeq} dB(A)</b>
                        <div className="text-slate-500">
                          {s.lmax ? `Peak ${s.lmax} dB` : "LAeq"}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "simulator" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className={`${CARD} lg:col-span-5 space-y-6`}>
              <h2 className="text-xl font-bold">Policy Levers</h2>
              {levers.map((l) => (
                <label key={l.label} className="block text-sm font-bold">
                  <span className="flex justify-between">
                    <span>{l.label}</span>
                    <span>{l.value}</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={l.max}
                    value={l.value}
                    onChange={(e) => l.set(Number(e.target.value))}
                    className="w-full accent-emerald-800"
                  />
                </label>
              ))}
              <button
                onClick={() => levers.forEach((l) => l.set(0))}
                className="w-full py-2 rounded-xl border border-[#E5E2DC] text-xs font-bold"
              >
                Reset to baseline
              </button>
              <p className="text-xs text-slate-500">
                Illustrative estimates from assumed coefficients, not a
                validated model. The solar lever is applied to national load,
                which overstates what a local microgrid could do, and has no
                effect without sunlight.
              </p>
              <div className="flex items-center justify-around bg-[#F8F7F4] rounded-xl p-4 text-3xl font-bold">
                <span>{csi}</span>
                <ArrowRight className="w-6 h-6" />
                <span className="text-emerald-900">{simCsi}</span>
                <span className="flex items-center gap-1 text-sm">
                  <TrendingUp className="w-4 h-4" />
                  {simCsi >= csi ? "+" : ""}
                  {simCsi - csi}
                </span>
              </div>
            </div>
            <ChartCard
              title="Baseline vs Scenario"
              note="Pillar scores out of 100"
              className="lg:col-span-7"
              height="h-96"
            >
              <RadarChart data={pillars}>
                <PolarGrid stroke={GRID} />
                <PolarAngleAxis dataKey="subject" tick={{ fontSize: 12 }} />
                <PolarRadiusAxis
                  domain={[0, 100]}
                  tick={false}
                  axisLine={false}
                />
                <Radar
                  name="Baseline"
                  dataKey="baseline"
                  stroke="#64748b"
                  fill="#94a3b8"
                  fillOpacity={0.25}
                />
                <Radar
                  name="Scenario"
                  dataKey="simulated"
                  stroke="#065f46"
                  fill="#10b981"
                  fillOpacity={0.35}
                />
                {tooltip}
                <Legend />
              </RadarChart>
            </ChartCard>
          </div>
        )}

        {tab === "logs" && (
          <div className="space-y-6">
            <div className={`${CARD} overflow-x-auto`}>
              <h2 className="text-xl font-bold mb-3">Weighting Matrix</h2>
              <table className="w-full text-sm text-right">
                <thead>
                  <tr>
                    <th className="text-left py-2">Indicator</th>
                    <th>Score</th>
                    <th>Weight</th>
                    <th>Contribution</th>
                  </tr>
                </thead>
                <tbody>
                  {pillars.map((p) => (
                    <tr key={p.subject} className="border-t border-[#E5E2DC]">
                      <td className="text-left py-2">{p.subject}</td>
                      <td>{p.baseline}</td>
                      <td>{p.weight * 100}%</td>
                      <td className="font-bold">
                        {(p.baseline * p.weight).toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={CARD}>
              <div className="flex flex-wrap justify-between gap-3 mb-3">
                <h2 className="text-xl font-bold">
                  Telemetry Log ({hourlySeries.length} readings)
                </h2>
                <button
                  onClick={downloadCsv}
                  className="inline-flex items-center gap-2 bg-emerald-900 text-white text-xs font-bold px-4 py-2 rounded-xl"
                >
                  <Download className="w-4 h-4" /> Download CSV
                </button>
              </div>
              <div className="overflow-auto max-h-96">
                <table className="w-full text-xs text-right whitespace-nowrap">
                  <thead className="sticky top-0 bg-[#F8F7F4]">
                    <tr>
                      {[
                        "Time (Berlin)",
                        "PM2.5",
                        "PM10",
                        "NO₂",
                        "Noise",
                        "Grid MW",
                        "Solar",
                        "Bin %",
                        "Status",
                      ].map((h) => (
                        <th key={h} className="p-2">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...hourlySeries].reverse().map((r: any, i: number) => {
                      const alert =
                        r.noiseDb > 65 ||
                        r.pm25 > 15 ||
                        r.pm10 > 45 ||
                        r.no2 > 25 ||
                        r.wasteFillPct >= 75;
                      return (
                        <tr key={i} className="border-t border-[#E5E2DC]">
                          {[
                            r.timestamp,
                            r.pm25,
                            r.pm10,
                            r.no2,
                            r.noiseDb,
                            r.gridMw,
                            r.solar,
                            r.wasteFillPct,
                          ].map((v, j) => (
                            <td key={j} className="p-2">
                              {v}
                            </td>
                          ))}
                          <td className="p-2">
                            <span
                              className={`px-2 rounded font-bold ${alert ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-900"}`}
                            >
                              {alert ? "Watch" : "Normal"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
