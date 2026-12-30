import { berlinAdapter } from "@/lib/adapters/berlin";
import { bengaluruAdapter } from "@/lib/adapters/bengaluru";
import { detectEvents, EVENT_LOOKBACK_SLOTS } from "@/lib/events";
import { evaluate, GAP_END, REVIEW_END, SLOT } from "@/lib/scoring";
import type { City, CitySelection, DashboardPayload, Mode, ReplayPeriod, Window } from "@/types/observatory";

const windows = { "12h": 48, "24h": 96, "48h": 192 };
const adapters = { berlin: berlinAdapter, bengaluru: bengaluruAdapter };

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const legacyHours = query.get("hours");
  const city = query.get("city") ?? (legacyHours ? "berlin" : "compare");
  const window = query.get("window") ?? (legacyHours ? legacyHours + "h" : "24h");
  const mode = query.get("mode") ?? "snapshot";
  const period = query.get("period") ?? "review";
  if (!["berlin", "bengaluru", "compare"].includes(city)
    || !Object.hasOwn(windows, window) || !["snapshot", "replay"].includes(mode)
    || !["review", "grid-gap"].includes(period) || (mode === "snapshot" && period !== "review")) {
    return Response.json({ error: "Use city=berlin|bengaluru|compare, window=12h|24h|48h, mode=snapshot|replay; replay accepts period=review|grid-gap." }, { status: 400 });
  }

  const selected = city as CitySelection;
  const selectedMode = mode as Mode;
  const selectedWindow = window as Window;
  const now = Date.now();
  const replayEnd = period === "grid-gap" ? GAP_END : REVIEW_END;
  const asOf = new Date(selectedMode === "replay" ? REVIEW_END : now).toISOString();
  const targets: City[] = selected === "compare" ? ["berlin", "bengaluru"] : [selected];
  const datasets = await Promise.all(targets.map(async (id) => {
    const end = selectedMode === "replay" ? replayEnd : Math.floor(now / SLOT) * SLOT;
    const { rows, context, monthlyNoise } = await adapters[id](end, windows[selectedWindow] + EVENT_LOOKBACK_SLOTS, selectedMode);
    const visible = rows.slice(EVENT_LOOKBACK_SLOTS);
    return {
      city: id,
      context,
      monthlyNoise,
      rows: visible.map((row, index) => ({
        ...row,
        baseline: evaluate(row, asOf),
        events: detectEvents(row, rows.slice(index, index + EVENT_LOOKBACK_SLOTS), {
          mode: selectedMode, asOf: Date.parse(asOf), isLatest: index === visible.length - 1,
        }),
      })),
    };
  }));
  const payload: DashboardPayload = {
    datasets, window: selectedWindow, mode: selectedMode, period: period as ReplayPeriod, asOf, checkedAt: new Date().toISOString(),
  };
  return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
}
