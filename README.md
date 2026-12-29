# Smart Environmental Monitoring Observatory

BCSP508 Review 2 · BMSIT&M CSE

Guided by Prof. Vishakha Yadav

Ananya Priyadarshini, Kaniska Raj, Shashikala T and Sinchana S R

Compare four environmental pillars for central Berlin and Bengaluru’s BTM Layout. Inspect source periods and geographic coverage, replay the review windows, test policy levers, and export the selected scenario and elapsed replay frames as CSV.

## Run locally

Use Node.js 22 or newer and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Use `npm run lint` and `npm run build` to check the source, or `npm start` after a production build. The project uses standard Next.js Node runtime on Vercel. The Bengaluru archive is included in the API route’s deployment trace.

## Dashboard and data

- **Snapshot** shows current Berlin inputs and the Bengaluru review archive through 29 December 2026 at 06:30 IST. Berlin fetches are cached server-side for up to five minutes, with a one-minute TTL for noise. The browser refreshes the snapshot once a minute.
- **Replay** aligns both cities on the same UTC timeline with per-city local time labels. Berlin replay uses deterministic fixtures. Bengaluru replay uses archive intervals and explicit gaps. Select **24 Dec grid gap**, then open the energy chart or audit table to inspect the missing Karnataka workbook day.
- **Berlin sources** include [Open-Meteo air](https://open-meteo.com/en/docs/air-quality-api), [Open-Meteo weather](https://open-meteo.com/en/docs), [SMARD](https://www.smard.de/en/energy-data-compact/electricity), and [Sensor.Community](https://sensor.community/). Bin fill and reconstructed noise history are simulated. The SMARD fallback profile is in `data/berlin/smard_fallback.json`.
- **Bengaluru sources** include the supplied `data/bengaluru/Bengaluru-Data.zip`. A same-named ZIP at the project root or matching CSVs extracted anywhere under `data/bengaluru/` can override files by case-insensitive basename. CPCB residential noise limits are 55 dB(A) day and 45 dB(A) night. October BTM Layout reports 65.7 day and 61.0 night. BBMP’s reported 5,500 t/day is an annual reference for FY 2023–24. The Bengaluru bin-fill time series is a separate simulation.
- **Optional configuration**. Set `SMARD_ENDPOINT` to a server-side URL returning `{"series":[[1767000000000,48000]],"unit":"MW"}`. Timestamps are epoch milliseconds and values are MW unless `unit` is `MWh` for quarter-hour totals. Set `OPENAQ_API_KEY` to include nearby station PM2.5 as an independently sourced record in the provenance drawer. Both integrations work with the default configuration when these variables are absent.

## API

`GET /api/dashboard?city=compare&window=24h&mode=snapshot`

| Parameter | Values |
| --- | --- |
| `city` | `berlin`, `bengaluru`, `compare` |
| `window` | `12h`, `24h`, `48h` |
| `mode` | `snapshot`, `replay` |
| `period` | `review`, or `grid-gap` in replay |

The response contains a dataset per city with ISO timestamps, nullable inputs, source metadata, gap reasons, baseline scores and baseline alerts. CSV uses the exact column order specified in the brief. Missing inputs and undefined indices are empty fields. Berlin exports modelled US AQI when the upstream value is available. The Bengaluru archive and PM2.5 scenarios leave AQI blank.

## Method

The CSI is an illustrative project index using 30% air, 25% noise, 25% energy and 20% waste. The sensitivity option applies weights of 30%, 20%, 25% and 25%, then blends 70% of that result with 30% of the weakest pillar. Where evidence for a pillar is missing, the composite is blank. The Karnataka energy normalizer uses a 9,500 MW base and a 9,500 MW span to reflect the scale of the state grid. Berlin retains the prototype’s 36,000 MW base and 32,000 MW span.

The air alert uses complete 24-hour averages. The air score can use hourly samples when a complete average is unavailable. Air averages that contain fallback hours carry simulated provenance. Snapshot and replay clocks are documented in the interface, and individual source timestamps remain visible in the audit and provenance drawer. City indices combine neighbourhood, model-grid, state or national and municipal data with different observation periods. Interpret them as scenario aids within each city.

Policy adjustments are clamped to their documented bounds and preserve gaps. The same evaluation computes scenario scores, thresholds, alert text and CSV counts. Annual values remain historical anchors. The KSPCB monthly noise readings appear as reference levels and in their own monthly chart.
