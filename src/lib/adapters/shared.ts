import type { Reading } from "@/types/observatory";
import { SLOT } from "@/lib/scoring";

export type Series = Map<number, Reading>;

export function reading(value: number, ms: number, meta: Omit<Reading, "value" | "at">): Reading {
  return { ...meta, value, at: new Date(ms).toISOString() };
}

export function timestamps(end: number, slots: number) {
  return Array.from({ length: slots }, (_, index) => end - (slots - 1 - index) * SLOT);
}

export function latest(series: Series, at: number) {
  let timestamp = -Infinity;
  for (const time of series.keys()) if (time <= at && time > timestamp) timestamp = time;
  return series.get(timestamp);
}

export async function json<T>(url: string, headers?: HeadersInit): Promise<T | undefined> {
  try {
    const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
    return response.ok ? await response.json() as T : undefined;
  } catch {
    return undefined;
  }
}

export function ttl<T>(milliseconds: number, fetcher: () => Promise<T>) {
  let cached: { expires: number; request: Promise<T> } | undefined;
  return () => {
    if (cached && cached.expires > Date.now()) return cached.request;
    const request = fetcher().catch((error: unknown) => {
      if (cached?.request === request) cached = undefined;
      throw error;
    });
    cached = { expires: Date.now() + milliseconds, request };
    return request;
  };
}
