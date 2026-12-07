# 0002. National weather service first, global models augment

- **Status:** accepted
- **Date:** 2026-12-07

## Context

Weather data for a coordinate can come from a national meteorological service
(NOAA/NWS, ECCC, MET Norway, DWD/Bright Sky, Météo-France, KNMI, AEMET, FMI,
JMA, KMA, CWA, SG, HKO, MY) or from a global model (Open-Meteo, MET Norway
global, Bright Sky global). National services run higher-resolution local
models, own the official alert feed, and publish in the country's own timezone
and units. Global models cover anywhere, but at coarser resolution and without
official warnings.

A single provider is brittle: one outage or one missing variable (pollen, air
quality, tides, gusts) would blank the screen.

## Decision

- `src/services/weatherSources.ts` declares every source with a tier
  (`national` | `augmenting`), a country list (`countries`), a footprint
  (`covers`) and an optional API key (`requiresApiKey`).
- `selectNationalSource(countryCode, lat, lon)` picks the **first** national
  source matching the location, skipping sources whose key is not configured.
  National sources are ordered by specificity of their footprint.
- `src/services/preferredWeatherService.ts` runs the national source as the
  **primary** and global models as **augmenting** sources, and combines them
  with weights (`PRIMARY_WEIGHT = 3`, `AUGMENT_WEIGHT = 1`) so the national
  model dominates the merged hourly series while disagreement between models is
  still observable as a lower consensus confidence.
- Alerts come from the primary national service (NWS/MET Norway/EUMETNET
  MeteoAlarm) — never from an aggregator.

## Consequences

- A location with no national coverage still works: the augmenting models alone
  produce a forecast.
- Merged output can mix sources, so the UI must surface `base.attribution`
  (which lists every contributing source) rather than a fixed "data by" line.
- Weighted combination means a bug in one primary changes values everywhere in
  that country, so per-source fetchers stay isolated and independently tested.
- Adding a country means adding a `WeatherSourceDef` plus a fetcher; the
  selection and combine logic needs no changes.
- Keyed services (Météo-France, KNMI, AEMET, KMA, CWA) are only used when a key
  exists — the app never blocks a screen on a missing key.

## Alternatives Considered

- **Single global model (Open-Meteo only)** — simplest and best coverage, but
  loses official alerts and national-model resolution, and creates one point of
  failure for every screen.
- **Average all available sources equally** — a coarse global model would drag
  national values; rejected in favour of weights.
- **Ask the user to choose a provider** — an implementation detail, and the
  choice would need per-location validation against coverage; rejected in favour
  of automatic selection.
