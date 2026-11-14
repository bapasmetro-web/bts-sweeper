# PRD — RF Sweeper (Mobile RF Telemetry, Live Field-Tracking & BTS Sector Sweeping)

## Original problem statement
Build a mobile field app that runs continuously in the background (foreground service + sticky notification), reads cellular radio parameters (MCC, MNC, LAC/TAC, CID, Band, EARFCN, RSRP, RSRQ, RSSI, SINR, RxLev — serving & neighbor cells), tracks location in real time, maps BTS target sectors (V-shape cone 60–120°, directional guide), filters stable data (MCC=510, LAC>0, CID>0, RSRP>-115, SINR>-3, GPS acc ≤25 m), buffers offline and auto-syncs to a backend. Operator presets for Indonesia: Telkomsel (10, #E1142B), Indosat (01/21/89, #FFC400), XLSmart (11/08, #0055A5), Smartfren (09/28, #E6007E). CSV/JSON/KML export/import, CLF v4 tower import. Dark/neon live team map with heatmap. No ghost mode.

## User choices
- Native cell reader + simulated data (sim used in Expo Go / web)
- No login (device self-registration with Bearer token)
- No admin panel in app (field app only)
- BTS lookup from local CLF v4 DB using LAC, CID and coordinates

## Architecture
- Backend FastAPI + MongoDB (`/app/backend/server.py`): collections `devices`, `telemetry`, `location_history`, `towers`. Endpoints: `/api/devices/register`, `/api/location`, `/api/team`, `/api/telemetry/batch|import|export|heatmap|stats`, `/api/telemetry`, `/api/towers/import|search|stats`. Server re-applies stable filter. 24 demo towers seeded around Monas (Jakarta).
- Expo app (tabs: Sinyal, Peta, BTS, Log + setup screen). State in `src/state/rf.tsx`; offline buffer `src/lib/buffer.ts`; background task (expo-location foreground service) `src/lib/tracking.ts`; geometry `src/lib/geo.ts`; filter + simulator + native bridge `src/lib/telemetry.ts`; Leaflet map (WebView native / iframe web) with Esri Dark Gray tiles.
- Native Kotlin local Expo module `modules/rf-telemetry` (TelephonyManager.getAllCellInfo for LTE/NR/WCDMA/GSM + RfGeometry: bearing, sector cone, isStableTelemetry). Works only in an Android build.

## Implemented (2026-06)
- Setup/registration + permission flow (fine/background location, Doze exemption, Open Settings when blocked)
- Live signal dashboard, operator filter chips, stable filter verdict, neighbor cells
- Live team map: avatars with speed/battery, RSRP heatmap, sector cone, dashed guide line, compass, in-sector status, beamwidth 60/90/120
- BTS search by LAC/CID/coordinates, CLF v4 import, lock target
- Tracking toggle, offline buffer + 15 s auto-sync, stats, CSV/JSON/KML export, log import
- Testing: iteration 1 passed (backend 18/19 → fixed), frontend all flows

## Backlog
- P1: Admin web dashboard (live fleet, LAC/CID filter, anomaly alerts)
- P1: Verify native reader + background service on a real Android build
- P2: Signal anomaly alerts, SQLite buffer for very large offline sessions, tower DB per-team access control
