# Smart Environmental Monitoring Observatory

Compare four environmental indicators for central Berlin and Bengaluru’s BTM Layout. Inspect source periods and geographic coverage, replay archived observations, test policy levers, and export the selected scenario and elapsed replay frames as CSV.

## Run locally

Use Node.js 22 or newer and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Use `npm run lint` and `npm run build` to check the source, or `npm start` after a production build. The project uses standard Next.js Node runtime on Vercel. The Bengaluru archive is included in the API route’s deployment trace.

## Dashboard and data

- **Snapshot** checks both cities once a minute while the dashboard is visible and checks again when it regains visibility. Berlin uses its public feeds with server-side caches. Bengaluru fetches hourly Open-Meteo air and weather data near BTM Layout and reads the latest published KPTCL demand workbooks for the Karnataka grid. Model inputs are cached for five minutes, and workbook discovery is cached for ten. The dashboard distinguishes its refresh time from each reading’s source time.
- **Replay** aligns both cities on the same UTC timeline with per-city local time labels. Berlin replay uses deterministic fixtures. Bengaluru replay uses archive intervals and explicit gaps. Select **24 Dec grid gap**, then open the energy chart or audit table to inspect the missing Karnataka workbook day.
- **Berlin sources** include [Open-Meteo air](https://open-meteo.com/en/docs/air-quality-api), [Open-Meteo weather](https://open-meteo.com/en/docs), [SMARD](https://www.smard.de/en/energy-data-compact/electricity), and [Sensor.Community](https://sensor.community/). Bin fill and reconstructed noise history are simulated. The SMARD fallback profile is in `data/berlin/smard_fallback.json`.
- **Bengaluru sources** include [Open-Meteo](https://open-meteo.com/en/docs), the [KPTCL load curve index](https://loadcurve.kptcl.net/LoadCurveUpload/lcdownloadview.asp), and the supplied `data/bengaluru/Bengaluru-Data.zip`. A same-named ZIP at the project root or matching extracted CSVs under `data/bengaluru/` can override files by case-insensitive basename. The KSPCB noise series and BBMP annual waste reference come from the local archive. CPCB residential noise limits are 55 dB(A) day and 45 dB(A) night. The October BTM Layout report gives 65.7 day and 61.0 night. The Bengaluru bin-fill time series is a separate simulation.
- **Optional configuration**. Set `SMARD_ENDPOINT` to a server-side URL returning `{"series":[[1767000000000,48000]],"unit":"MW"}`. Timestamps are epoch milliseconds and values are MW unless `unit` is `MWh` for quarter-hour totals. Set `OPENAQ_API_KEY` to include nearby station PM2.5 as an independently sourced record in the provenance drawer. Both integrations work with the default configuration when these variables are absent.

## API

`GET /api/dashboard?city=compare&window=24h&mode=snapshot`

| Parameter | Values |
| --- | --- |
| `city` | `berlin`, `bengaluru`, `compare` |
| `window` | `12h`, `24h`, `48h` |
| `mode` | `snapshot`, `replay` |
| `period` | `review`, or `grid-gap` in replay |

The response contains a dataset per city with ISO timestamps, nullable inputs, source metadata, gap reasons, baseline scores and baseline alerts. A separate `checkedAt` timestamp identifies API response generation time. CSV uses the exact column order specified in the brief. Missing inputs and undefined indices are empty fields. Both snapshots export modelled US AQI when it is available. Replay and PM2.5 scenarios leave AQI blank.

## Method

The CSI is an illustrative project index using 30% air, 25% noise, 25% energy and 20% waste. The sensitivity option applies weights of 30%, 20%, 25% and 25%, then blends 70% of that result with 30% of the weakest pillar. Where evidence for a pillar is missing, the composite is blank. The Karnataka energy normalizer uses a 9,500 MW base and a 9,500 MW span to reflect the scale of the state grid. Berlin retains the prototype’s 36,000 MW base and 32,000 MW span.

The air alert uses complete 24-hour averages. The air score can use hourly samples when a complete average is unavailable. Air averages that contain fallback hours carry simulated provenance. Snapshot and replay clocks are documented in the interface, and individual source timestamps remain visible in the audit and provenance drawer. City indices combine neighbourhood, model-grid, state or national and municipal data with different observation periods. Interpret them as scenario aids within each city.

Policy adjustments are clamped to their documented bounds and preserve gaps. The same evaluation computes scenario scores, thresholds, alert text and CSV counts. Annual values remain historical anchors. The KSPCB monthly noise readings appear as reference levels and in their own monthly chart.

## Event detection and response

The event layer evaluates each city and frame independently using the original observations. It checks unusually large PM2.5 increases against up to 12 hours of earlier, distinct source samples. It also evaluates 24-hour air exceedances, noise limits, concurrent high demand and low irradiance, and simulated waste capacity. The API returns ranked events alongside the baseline and its threshold alerts. Existing CSV alert counts continue to describe the threshold alerts for the selected policy scenario.

The prototype starts each event at a 12% prior probability. It updates the prior odds with reliability-weighted likelihood ratios. Correlated signals in an evidence group contribute at most once. The model combines an air spike and noise exceedance when their observation times are within 90 minutes. Historical or older sources contribute less, and simulated values have zero evidential weight. The prior, likelihoods and weights are design assumptions that have yet to be calibrated against labelled cases.

The response gate creates an in-app review record only for the newest snapshot, at 85% confidence or higher, with at least two recent independent evidence groups and at least one measured source. Replay and hypothetical adjustments cannot trigger a response. Review records are generated for the returned frame and use deterministic identifiers. The prototype has no external actuator or persistent action store.
