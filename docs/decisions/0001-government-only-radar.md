# 0001. Radar and satellite imagery comes only from government sources

- **Status:** accepted
- **Date:** 2026-12-07

## Context

The Radar tab (`src/screens/RadarScreen.tsx`) needs a raster weather layer for
an arbitrary coordinate, animated over the last two hours, with no accounts, no
API keys, no backend and no per-request cost. Commercial tile providers
(Mapbox Weather, RainViewer, Windy, Tomorrow.io) would work technically, but
each requires a key and an account, and their terms impose request caps or
attribution on an app that is deliberately client-only.

Official national meteorological services publish the same underlying
observations as keyless, versioned raster endpoints:

- **NOAA NEXRAD** — `mapservices.weather.noaa.gov` ImageServer, time-parameterised
  reflectivity (`src/services/nexradService.ts`).
- **ECCC GeoMet** — North American 1 km composite, rain and snow variants, Open
  Government Licence – Canada (`src/services/radarProviders.ts`).
- **DWD Geoserver** — `dwd:Niederschlagsradar` 1 km reflectivity composite
  including a 0–2 h nowcast.
- **NASA GIBS** — satellite layers (GOES-East/West, VIIRS) for the satellite mode.

## Decision

All radar and satellite imagery is fetched **exclusively** from government or
intergovernmental services. `selectRadarProvider()` resolves a provider by
footprint (DWD bbox → ECCC → NEXRAD, otherwise no radar layer), and `RadarScreen`
renders only those endpoints. Third-party aggregators are not used even as a
fallback.

## Consequences

- No API keys, no accounts, no quotas, no vendor lock-in, and no revenue
  dependency for the radar feature.
- Coverage is uneven: the rest of Europe has no layer. EUMETNET OPERA's
  pan-European composite exists but ships as ODIM HDF5 / COG through the ORD S3
  API with no government-run tile renderer — documented as a follow-up in
  `src/services/radarProviders.ts`, deliberately not wired.
- Every provider has its own projection, timeline and layer naming, so the frame
  builder must stay per-provider (`wmsTimeSteps`, `buildEcccRadarUrl`,
  `buildDwdRadarUrl`, `buildGibsSatUrl`).
- Attribution must name the actual source plus the basemap (OpenFreeMap /
  OpenStreetMap), which the radar screen renders per provider.

## Alternatives Considered

- **RainViewer / Mapbox Weather tiles** — keyed, quota'd, and the composite is
  itself derived from the same national radars; rejected as a paid, rate-limited
  indirection with weaker sourcing guarantees.
- **Ship no radar at all** — rejected: radar is the tab's entire value, and
  government sources were available without keys.
- **EUMETNET OPERA via ORD S3 with client-side COG rendering** — no tile server
  to lean on and a much larger client-side raster pipeline; deferred until there
  is a government-hosted renderer.
