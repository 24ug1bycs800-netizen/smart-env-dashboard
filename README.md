# Smart Environmental Monitoring Observatory

A centralized, full-stack urban sustainability dashboard aligned with **UN Sustainable Development Goal 11 (Sustainable Cities and Communities)**. Built with Next.js 16, TypeScript, Tailwind CSS, and Recharts, it unifies live air quality, ambient acoustic noise, national power grid demand, solar irradiance, and simulated solid waste telemetry into a single decision-support interface.

- **Live Deployment:** https://vercel.app
- **Source Repository:** https://github.com

---

## Problem Statement
Integrate air quality, noise, energy, and waste data into a centralized dashboard and generate sustainability indicators for decision-making.

---

## Key Features
- **Real-Time Observations:** Displays a numeric **Composite Sustainability Index (0–100)** with a 3-zone visual threshold bar, automated municipal **Decision-Support Alerts**, four illustrated pillar cards with live data-provenance badges, multi-metric trend charts with interactive zoom brushes, and a geospatial scatter plot of active acoustic stations.
- **What-If Policy Simulator:** Interactive sliders for **Low-Emission Traffic Calming**, **Community Solar Microgrid Boost**, and **Extra EV Waste Collection Sweeps** that model before-and-after index scores alongside a comparative 4-axis **Radar Chart**.
- **15-Min Log Table & Audit Export:** Presents the transparent **SDG 11 Indicator Weighting Matrix** (`30% / 25% / 25% / 20%`), timestamped multi-sensor readings, and **1-click CSV session log download**.
- **Fault-Tolerant Serverless Pipeline:** Concurrent `Promise.allSettled()` data ingestion with 60-second auto-refresh across **12H, 24H, and 48H** time horizons and automatic fallback continuity.

---

## Data Sources & Provenance
To ensure unauthenticated, sub-hourly telemetry without proprietary API key restrictions, environmental feeds are anchored to **Central Berlin (`52.52°N, 13.405°E`)** and **Germany's national grid**, paired with an internal waste-fill model:

| Pillar | Parameters | Upstream Source | Data Nature & Resolution | UI Badge |
| :--- | :--- | :--- | :--- | :--- |
| **Air Quality** | PM2.5, PM10, NO2 (μg/m³) | Open-Meteo Air Quality API (Berlin) | Modelled, hourly | `MODELLED` |
| **Solar & Weather** | Solar Irradiance (W/m²), Temperature (°C) | Open-Meteo Weather API (Berlin) | Modelled, 15-minute | `MODELLED` |
| **Grid Energy** | Realized Electricity Load (MW) | SMARD Bundesnetzagentur (Filter `410`, all Germany) | Delayed, 15-minute | `DELAYED` |
| **Ambient Noise** | LAeq, Lmax (dB(A)), Lat/Lon | Sensor.Community (within 25 km of central Berlin) | Current reading measured (`20–130 dB`); history estimated | `MEASURED` |
| **Solid Waste** | District Container Fill (%) | Internal deterministic formula (`/api/dashboard`) | Simulated, 15-minute | `SIMULATED` |

*(If any external feed experiences latency or downtime, a deterministic fallback formula populates continuity data and sets that metric's badge to `SIMULATED`.)*

---

## Sustainability Scoring Model (0–100 Scale)
All four pillars are normalized onto a unified `0–100` scale (higher = better):

- **Air Score:** `100 - 20 × (worst pollutant ratio to WHO 24-hour guideline)`
- **Noise Score:** `100 - 2 × (dB - 40)`
- **Energy Score:** `100 - 60 × ((MW - 36,000) / 32,000) + up to 15 pts for solar irradiance`
- **Waste Score:** `100 - Bin Fill %`
- **Composite Sustainability Index:** `(0.30 × Air) + (0.25 × Noise) + (0.25 × Energy) + (0.20 × Waste)`

**Threshold Zones:** `75–100` Optimal Sustainability · `50–74` Moderate, keep watch · `< 50` Intervention Required.

---

## Tech Stack
- **Framework:** Next.js 16 (App Router), React, TypeScript
- **Styling:** Tailwind CSS (Civic Editorial palette with Times New Roman typography)
- **Visualizations & Icons:** Recharts, Lucide React
- **Deployment:** Vercel

---

## Running Locally

```bash
git clone https://github.com
cd smart-env-dashboard
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. No `.env` API keys are required.

---

## Methodological Limitations
- Solid waste container fill percentages are simulated via a calibrated accumulation formula because municipal ultrasonic bin sensors are proprietary city infrastructure.
- SMARD grid load reflects nationwide German electricity demand rather than local neighborhood-level distribution feeders.
- What-If Policy Simulator adjustments use assumed linear responsiveness coefficients, and the `30 / 25 / 25 / 20` index weights represent custom project design choices rather than an official statutory standard.
