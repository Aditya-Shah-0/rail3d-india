# Rail3D India — Live 3D Indian Train Tracker

A dark-theme 3D interactive Indian Railways tracker inspired by *Where is my Train*, powered by **live RailRadar API v1 data** (`https://railradar.in/docs`) — with zero hardcoded trains or stations.

## Stack
- **Frontend**: React + TypeScript + Vite + Three.js (`@react-three/fiber`, `@react-three/drei`) + Tailwind CSS
- **Backend**: Node.js + Express proxy with TTL caching and point-in-polygon Indian state detection

## Features
- **100% Live RailRadar API Proxy** (`server/services/railradar.js`):
  - `GET /api/stations?q=` → `/v1/lookup/search/stations`
  - `GET /api/trains/search?q=` → `/v1/lookup/search/trains`
  - `GET /api/trains/between?from=&to=` → `/v1/trains/between/:from/:to`
  - `GET /api/trains/:number` → `/v1/trains/:number` + `/v1/trains/:number/route?format=geojson&stops=true` (real track geometry!)
  - `GET /api/trains/:number/live` → `/v1/trains/:number/live` (live GPS position, delay, speed, ETA)
  - Built-in TTL caching (12h stations, 24h route geometry, 20s live status) to protect your API quota.
- **Full Free-Tilt 3D Camera Controls**:
  - Left-drag: 360° rotate & tilt (from near top-down down to dramatic low horizon!)
  - Right-drag: Pan smoothly across India's ground plane
  - Scroll: Zoom in/out (`minDistance: 1.9` to `68`)
  - Quick angle presets: **3D**, **Top**, **Tilt**, **Follow**, and **Reset**
- **Distinct Always-Visible Start & End Terminuses**:
  - **START (Origin)**: Emerald twin-platform departure terminus with arched canopy, sky beam, and always-visible `START · CODE` badge.
  - **END (Destination)**: Rose-crimson arrival terminus dome pavilion, sky beam, and always-visible `END · CODE` badge.
- **Zoom-Based Station Level of Detail (LOD)**:
  - Intermediate stations stay clean and hidden when zoomed out over all of India.
  - As you zoom in closer, major junctions gradually fade & scale up first (`dist < 25`), followed by minor stops (`dist < 15`).
- **Dynamic Highlighted State**: Automatically resolves and smoothly elevates/glows the exact Indian state the train is crossing.

## Setup

### 1. Configure your RailRadar API Key
Get a free API key from [https://railradar.in/docs](https://railradar.in/docs) (keys start with `rg_`), then edit `server/.env`:
```env
RAILRADAR_API_KEY=rg_your_api_key_here
PORT=5000
```

### 2. Start Backend & Frontend
```bash
# Terminal 1 — Express API proxy
cd server
npm install
npm start

# Terminal 2 — React 3D frontend
cd client
npm install
npm run dev
```
Open `http://localhost:5173`.
