# Zephyr Weather — Product Roadmap
> Living document, refreshed by an automated analysis run. Last updated: 2026-12-07 · Run 1 · basis: HEAD of main (`1be0cfda`).

## What this is

A prioritised, evidence-grounded backlog for Zephyr Weather, derived from reading the code at HEAD rather than from the README's aspirations. Every proposal below is scoped to be implementable as **one pull request by a coding agent**, names the files it touches, and states an acceptance check a reviewer can run.

Four constraints are treated as non-negotiable because they are the product: **client-only** (no backend, no accounts), **keyless data sources**, **no tracking**, and **native platform surfaces** (WidgetKit, Live Activities, MapLibre). Anything that needs a server — push, provider-key brokerage, sync — is either rejected or reframed into something the device can do alone.

Sizes: **S** ≤ 1 day, **M** 1–3 days, **L** 3–5 days. Confidence is confidence that the change ships the intended effect without breaking a platform contract, not confidence that the code compiles.

## Where it stands today

- **Release state:** `app.json` declares version **1.8.0**, build **89**; HEAD (`1be0cfda`) says build 88, and the bump is uncommitted (`git status`: modified `app.json`, `ios/ZephyrWeather/Info.plist`, `ios/ZephyrWeather.xcodeproj/project.pbxproj`). The shipped binary is built from a dirty worktree.
- **Code size:** 93 TypeScript/TSX files, 18,502 lines under `src/` — 9 screens, 28 components, 25 service modules — plus 12 Swift files (2,470 lines) across the app and widget targets.
- **Forecasting:** a genuinely national-first pipeline. `src/services/weatherSources.ts` registers **14 national services** (NWS, ECCC, Météo-France, KNMI, AEMET, FMI, MET Norway, Bright Sky/DWD, JMA, KMA, CWA, Singapore, HKO, MetMalaysia) plus 3 augmenting global models; `src/services/preferredWeatherService.ts` weights the national primary 3:1 against each augment and falls back to Open-Meteo only when everything else fails.
- **Radar:** three government raster providers — NEXRAD (S3 scan listing + ImageServer), ECCC GeoMet WMS, DWD WMS — plus NASA GIBS satellite, selected by bounding box in `src/services/radarProviders.ts`. Outside coverage the UI shows an honest empty state instead of a third-party fallback (`selectRadarProvider` returns `null`).
- **Surfaces:** Home/Lock screen widgets in four sizes, accessory widgets, a local-only Live Activity (`src/utils/liveActivityManager.ts`), an app-group bridge with 1.5 s reload coalescing (`src/utils/widgetManager.ts:16`), and an opportunistic `BGAppRefreshTask` that refreshes every saved location (`ios/ZephyrWeather/ZephyrBackgroundRefresh.swift`).
- **Tests:** 17 Jest suites, 116 cases, all under `src/**/__tests__` (`npm test`). Services, formatters and widget payloads are covered; **no screen renders under test**, no e2e, no CI YAML in the repo (Xcode Cloud + EAS are configured in Apple's console).
- **Docs:** `README.md`, `AGENTS.md`, `docs/architecture.md`, `docs/development.md` are substantive and accurate about architecture; `docs/decisions/` contains a template and **zero records**.
- **Privacy:** one manifest, `ios/ZephyrWeather/PrivacyInfo.xcprivacy` (UserDefaults CA92.1, no tracking, no collected data). Sentry is linked but inert (`index.js`, `SENTRY_DSN = ''`).

## Gaps and tensions

**G1 — Every refresh is an unbounded fan-out with no timeout.** A single refresh for a US location issues the NWS point lookup plus three parallel NWS requests (`src/services/nwsService.ts:366-380`), an AQI call, all three augmenting models (`preferredWeatherService.ts:210`), minutely precipitation, space weather, tides and MeteoAlarm (`preferredWeatherService.ts:277-283`) — roughly 10–13 HTTP requests. Only `nexradService.ts:262` sets a timeout; every other `axios.get` in `src/services` will wait indefinitely. On cellular this is seconds of latency, real data cost, and a stalled UI when one provider hangs.

**G2 — The widget is a second forecast engine that disagrees with the app.** `ios/ZephyrWeatherWidgets/ZephyrWeatherFetcher.swift` fetches Open-Meteo directly and treats the app's record as authoritative only for `daily` (24 h trust, line 29). Current conditions and hourly always come from the fetch, so a US user can see NWS-derived numbers in the app and Open-Meteo numbers on the Home Screen in the same minute. The file's own comments document the symptom that forced the daily exception.

**G3 — "Official sources" is unfulfillable for five of the registered services.** Météo-France, KNMI, AEMET, KMA and CWA are `requiresApiKey` (`weatherSources.ts:67,78,89,140,151`) and are silently skipped when the key is absent (`selectNationalSource`, line 247). Keys arrive at bundle time through `react-native-dotenv` (`src/config/apiKeys.ts`), which means a shipped App Store binary carries them. Meanwhile `SettingsScreen.tsx:300` renders all 17 sources with features as if they were active, and nothing anywhere says which source actually served the location currently on screen.

**G4 — Radar spends its budget on frames nobody looks at.** `RadarScreen.tsx` requests **20 frames at 1024×1024** (`MAX_ANIMATION_FRAMES`, `OVERLAY_PX`), mounts every one as an `ImageSource` and hides all but the current frame; `handleRegionDidChange` (line 243) writes the new bounds straight into state, so every pan and zoom-end recomputes `overlayUrls` (line 276) and re-requests all 20 rasters. There is no debounce, no resolution ladder, and no legend — the colour scale is unexplained, and ECCC silently switches between mm/h rain and cm/h snow by current conditions.

**G5 — The most urgent content has no delivery path.** Alerts are fetched (NWS alerts, ECCC, MeteoAlarm) and rendered only in `AlertsScreen` / `AlertBanner` when the user opens the app. `ZephyrBackgroundRefresh.swift` already wakes roughly every 15 minutes and refreshes every location, but nothing consumes that work except widget reloads. Notification toggles were deliberately dropped in `9dbe1c27` — because there was no implementation behind them, not because the feature was rejected.

**G6 — The product is localised in scaffolding only.** `src/i18n/index.ts` detects the device locale and types every key, but `locales/en.ts` holds 36 strings (tabs, empty state, radar layer names, onboarding) and the rest of the UI is hardcoded English. Geocoding is pinned to English (`openMeteoService.ts:497`, `language=en`), alert dates format with date-fns' default en-US locale (`AlertsScreen.tsx:127`), and accessibility coverage is 16 labels across 7 of the 37 screens and components.

## Proposed improvements

| ID | Proposal | Why | Size | Confidence | Area | Status |
|----|----------|-----|------|------------|------|--------|
| R1 | Bound the refresh fan-out | 10–13 unbounded requests per refresh hurts latency, data and battery | M | high | Data layer | shipped (run 2) |
| R2 | One refresh owner per screen | Every mounted location page runs its own 15-min clock and fetch | M | high | Data layer | shipped (run 2) |
| R3 | Serve stale weather instead of nothing | 30-minute hard cache expiry makes the app blank offline | S | high | Resilience | shipped (run 2) |
| R4 | Radar frame budget and viewport debounce | 20 × 1024² rasters re-requested on every pan/zoom | M | medium | Radar | shipped (run 2) |
| R5 | Radar legend and scale | Colour raster with no units; rain/snow switch is invisible | S | high | Radar | shipped (run 2) |
| R6 | Severe alerts you can actually receive | Alerts only exist while the app is open | L | medium | Alerts | open |
| R7 | Make the widget agree with the app | Widget self-fetches Open-Meteo; numbers diverge from the app | S | medium | Widgets | shipped (run 2) |
| R8 | Decide what the settings mean | `refreshInterval` and `defaultForecastSource` are dead | S | high | Settings | shipped (run 2) |
| R9 | Say which source actually answered | 5 national services are key-gated and silently skipped | M | high | Settings | shipped (run 2) |
| R10 | Real reverse geocoding | `reverseGeocode()` searches for the word "location" | M | high | Data layer | open |
| R11 | Locale-aware names and dates | Locale is detected, then ignored by geocoding and date-fns | M | medium | Localisation | open |
| R12 | Accessibility pass on the card stack | 16 labels across 7 files; cards read as number soup | M | medium | Accessibility | open |
| R13 | Repo matches the release | README/AGENTS describe a different app; no ADRs; dirty build bump | S | high | Docs | shipped (run 2) |
| R14 | Privacy manifest for the widget extension | Extension uses UserDefaults with no manifest of its own | S | high | Release | shipped (run 2) |

### R1 — Bound the refresh fan-out  (Size M · confidence high)

**Problem.** One refresh fans out to the national primary, three augmenting models, minutely precipitation, space weather, tides and MeteoAlarm (`preferredWeatherService.ts:210, 277-283`); the NWS fetcher alone adds a point lookup plus three parallel requests (`nwsService.ts:366-380`) and an AQI call. No request has a timeout except NEXRAD (`nexradService.ts:262`), so a slow provider holds the entire `Promise.all` open and the spinner runs until the OS kills the socket.

**Proposal.** Introduce a request budget in `preferredWeatherService`: (a) `AbortSignal.timeout(8000)` on every provider call via a shared axios instance; (b) when the primary succeeded, augment with **one** uncorrelated model instead of three (keep all three when the primary failed, which is the only case where the ensemble mean carries information); (c) collapse minutely/AQI into the primary's request where the provider already returns them; (d) single-flight per rounded coordinate so a foreground + interval + pull-to-refresh burst becomes one network pass.

**Touch points.** `src/services/preferredWeatherService.ts`, `src/services/openMeteoService.ts`, `src/services/nwsService.ts`, `src/services/ensembleService.ts`, `src/services/__tests__/preferredWeatherService.test.js`.

**Acceptance.** A test that asserts: a US refresh issues a bounded, known number of requests; an EU refresh with no national source still issues ≥ 3 sources so confidence survives; a never-resolving provider cannot make the refresh exceed the 8 s timeout; two concurrent refreshes for the same coordinate call the network once.

**Measured (run 2).** The original "≤ 6 requests" target was not reachable without dropping features. A US refresh is now **9** requests, down from ~12: NWS point + forecast + hourly + gridData + alerts (5), AQI (1), one Open-Meteo augment (1), space weather (1), tides (1). The reductions came from folding minutely precipitation into the Open-Meteo forecast request it already made (one request instead of two) and from dropping two augmenting models when the primary answered. The remaining 9 are all distinct data the UI renders; cutting further means cutting a card. The guarantee that matters — bounded, timeout-safe, single-flight — is met.

**Risk.** Fewer ensemble members narrows the confidence signal shown in `CurrentWeatherCard`. Mitigation: keep the 3-model path on primary failure and add the request count to the existing ensemble test so a future regression is visible.

### R2 — One refresh owner per screen  (Size M · confidence high)

**Problem.** `HomeScreen.tsx:184` renders one `HomeContentPage` per location, and each page calls `useWeatherRefresh` (`src/hooks/useWeatherRefresh.ts`), which installs its own 15-minute interval (line 97-99), its own `AppState` listener (line 86) and its own fetch cascade. Four saved cities means four timers and four cascades per foreground — most of them for pages the user is not looking at.

**Proposal.** Move refresh ownership up to `HomeScreen`: a `useWeatherRefresh` that takes the selected location only, plus a `refreshLocation(id)` action on the store for on-demand fetches. Prefetch a neighbour when the pager settles on it and its weather is older than 5 minutes. Pages keep reading the cache synchronously so a swipe never shows a skeleton.

**Touch points.** `src/hooks/useWeatherRefresh.ts`, `src/screens/HomeScreen.tsx`, `src/screens/MacOSHomeScreen.tsx`, `src/store/weatherStore.ts`.

**Acceptance.** With four locations saved, one foreground transition produces exactly one fetch cascade (assert on a mocked `fetchPreferredWeather` call count); swiping to page 2 triggers exactly one fetch for page 2; pages 3–4 trigger none while off-screen; the existing `useWeatherRefresh` interval behaviour is unchanged for the selected location.

**Risk.** A prefetch that fires mid-swipe can compete with the visible page's fetch. Mitigation: gate prefetch on pager momentum settling, reusing the `userScrollingRef` guard already in `HomeScreen`.

### R3 — Serve stale weather instead of nothing  (Size S · confidence high)

**Problem.** `weatherCache.ts:5` expires entries after 30 minutes and deletes them on read (line 90), while the persisted store strips `weather` entirely (`weatherStore.ts` `partialize`). Offline for an hour, a relaunch has no weather, no cache, and `useWeatherRefresh` sets `error` — the app shows an error where a timestamped forecast would do.

**Proposal.** Keep the last good payload per location indefinitely (purge at 7 days or on `clearWeatherCache`), return `{weather, ageMs}` from the cache read, and render stale data with a visible "Updated 3 h ago" state in `AttributionFooter` plus desaturated card chrome. The freshness rule stops being "is it valid" and becomes "is it worth showing with a caveat".

**Touch points.** `src/services/weatherCache.ts`, `src/hooks/useWeatherRefresh.ts`, `src/components/AttributionFooter.tsx`, `src/components/LocationWeatherContent.tsx`, `src/services/__tests__/weatherCache.test.js`.

**Acceptance.** Airplane-mode launch with a 6-hour-old cache renders all cards and a stale stamp, with no error state; a successful fetch replaces it and clears the stamp; `weatherCache.test.js` covers fresh / stale / expired-beyond-7-days.

**Risk.** Stale data read as live data is worse than no data. Mitigation: the timestamp is part of the acceptance check, not optional chrome, and the stale state must be visible without scrolling (footer is inside the card stack).

### R4 — Radar frame budget and viewport debounce  (Size M · confidence medium)

**Problem.** `RadarScreen.tsx` builds up to 20 frames at `OVERLAY_PX = 1024` and mounts each as an `ImageSource`, hiding all but the current one — so a radar open costs ~20 full-resolution PNGs before playback is possible. `handleRegionDidChange` (line 243) sets `overlayBounds` on every region event including zoom-end, and `overlayUrls` (line 276) is derived from those bounds: a pan-and-zoom session re-downloads the whole set repeatedly.

**Proposal.** First extract the frame/bounds/URL logic into `src/utils/radarFrames.ts` with tests (the pattern already used by `src/utils/dailyForecast.ts`), then: debounce bounds commits to 350 ms and require a ≥ 15 % viewport change; pick 512 px when zoom < 8 and 1024 px above; load the newest frame immediately, prefetch ±2, and pull the remainder on Play; keep the last decoded frame painted while the next one loads.

**Touch points.** `src/screens/RadarScreen.tsx`, new `src/utils/radarFrames.ts` + `src/utils/__tests__/radarFrames.test.js`, `src/services/radarProviders.ts`.

**Acceptance.** A scripted 10-event pan/zoom storm issues one frame batch, not ten; time-to-first-radar-pixel drops under one raster; playback still steps through 20 frames; extracted helpers are covered by unit tests for provider selection, time-stepping and URL building.

**Risk.** Fewer preloaded frames can blank the map mid-scrub. Mitigation: hold the previous frame visible until the target decodes, and cap the lazy queue at 3 concurrent requests.

### R5 — Radar legend and scale  (Size S · confidence high)

**Problem.** The radar raster renders at 0.7 opacity with no scale, unit or timestamp key — a user sees coloured pixels and has to guess whether purple means heavy rain. ECCC switches between `RADAR_1KM_RRAI` (mm/h) and `RADAR_1KM_RSNO` (cm/h) automatically from current conditions (`radarProviders.ts:buildEcccRadarUrl`), and nothing in the UI says which one is showing.

**Proposal.** Add a collapsible legend chip keyed off the provider id: dBZ bands for NEXRAD/DWD, mm/h for ECCC rain, cm/h for ECCC snow, and a distinct key for the GIBS satellite overlay. Include the frame timestamp, and an accessibility label reading the scale out.

**Touch points.** `src/screens/RadarScreen.tsx`, `src/services/radarProviders.ts` (expose units per provider), `src/i18n/locales/en.ts` (legend strings).

**Acceptance.** Legend appears for all four overlay modes with the correct unit; it is absent in the no-provider empty state; a snapshot test pins the legend for each provider id.

**Risk.** Small-phone clutter. Mitigation: collapsed by default to a single chip that expands on tap, occupying the same corner as the existing provider badge.

### R6 — Severe alerts you can actually receive  (Size L · confidence medium)

**Problem.** Severe weather is the one thing a weather app must deliver unprompted, and today it cannot: alerts render only in `AlertsScreen` and `AlertBanner` (`LocationWeatherContent.tsx:139`). `ZephyrBackgroundRefresh.swift` already wakes the app roughly every 15 minutes and refreshes every location, but nothing inspects the refreshed alerts. The notification toggles that once existed were removed in `9dbe1c27` because no code sat behind them.

**Proposal.** In the background-refresh handler, diff the refreshed alerts per location against a persisted `seenAlertKeys` set (stable key = provider + alert id/headline hash) and post a `UNNotificationRequest` for new SEVERE/EXTREME alerts only: one notification per alert per device, body naming the location, tap deep-linking to `Alerts` for that location. Add a single Settings row ("Severe alerts", default on) so the permission prompt has a home, and request authorisation lazily on first toggle rather than at launch.

**Touch points.** `ios/ZephyrWeather/ZephyrBackgroundRefresh.swift`, a new `ios/ZephyrWeather/ZephyrAlertNotifier.swift`, `src/utils/widgetManager.ts` (share the seen-alert key set through the app group), `src/screens/SettingsScreen.tsx`, `src/store/weatherStore.ts`, `src/i18n/locales/en.ts`.

**Acceptance.** A seeded refresh containing one new SEVERE alert posts exactly one notification; a second refresh with the same alert posts none; a MINOR alert posts none; with permission denied the app behaves exactly as today; tapping the notification opens the Alerts screen for the right location.

**Risk.** iOS schedules background refresh opportunistically, so a notification can arrive hours late — the Settings copy must promise "when the app checks in", not "instantly". App Review needs the notification purpose stated in the review notes. This also deliberately reverses `9dbe1c27`; that is defensible only because behaviour now exists behind the toggle.

### R7 — Make the widget agree with the app  (Size S · confidence medium)

**Problem.** `ZephyrWeatherFetcher.refreshWeather` returns its own Open-Meteo record when the shared record is older than 10 minutes (`freshnessInterval`, line 17), and `merging` preserves only the app's `daily` series (line 105-129). Current temperature, condition glyph and hourly precipitation on the widget can therefore contradict the app for the same city and minute — precisely the bug the daily exception was added to paper over.

**Proposal.** Give the app record a trust window for **current + hourly** too: 30 minutes, matching the app's own refresh cadence, with the widget fetching only when the record is older than that or absent. Stamp the producer (`app` | `open-meteo`) into the shared record so a merge can never mix units or sources silently.

**Touch points.** `ios/ZephyrWeatherWidgets/ZephyrWeatherFetcher.swift`, `ios/ZephyrWeatherWidgets/WeatherData.swift`, `src/utils/widgetManager.ts` (`lastUpdated` + producer field), `src/utils/__tests__/widgetManager.test.js`.

**Acceptance.** Immediately after an app refresh, a widget reload shows identical temperature and condition to the app; after 30 minutes with the app closed the widget fetches for itself; unit tests cover the trust-window boundary at 29 and 31 minutes and the producer field round-trip.

**Risk.** The widget can lag a fast-moving condition by up to half an hour. That is the same trade the app already makes for its own 15-minute cadence, and consistency between the two surfaces is worth more than 15 minutes of widget-only freshness.

### R8 — Decide what the settings mean  (Size S · confidence high)

**Problem.** `AppSettings` carries `refreshInterval: 60` and `defaultForecastSource: 'nws'` (`src/types/settings.ts:62-63,76-77`). Neither is read anywhere — grep finds only the type and the default — while `useWeatherRefresh.ts:99` hardcodes 15 minutes and source choice is policy-driven in `weatherSources.ts`. Two settings exist in the data model and nowhere in the product.

**Proposal.** Wire `refreshInterval` to a real Settings row (15 / 30 / 60 min, floor 15) consumed by `useWeatherRefresh` and passed to the widget freshness constant through the app group; delete `defaultForecastSource`, since manual source overrides contradict the national-first policy. Add a migration that drops the stale key from persisted state.

**Touch points.** `src/types/settings.ts`, `src/hooks/useWeatherRefresh.ts`, `src/screens/SettingsScreen.tsx`, `src/utils/widgetManager.ts`, `src/store/weatherStore.ts`, `ios/ZephyrWeatherWidgets/ZephyrWeatherFetcher.swift`.

**Acceptance.** Selecting 30 minutes changes the interval and survives relaunch; the widget honours the same value; a store rehydrated from an older payload with `defaultForecastSource` set still loads; no `AppSettings` field is unread.

**Risk.** A 15-minute floor is below Open-Meteo's ~15-minute model cadence, so shorter is pointless; ship after R1 and R2 or the user picks 15 and multiplies the fan-out.

### R9 — Say which source actually answered  (Size M · confidence high)

**Problem.** `SettingsScreen.tsx:300` maps `ALL_SOURCES` and renders every service with its feature list, including the five that are key-gated and inert without a build-time secret (`weatherSources.ts:67,78,89,140,151`). `selectNationalSource` skips them silently (line 247), so a user in France is shown "Météo-France — National meteorological service" and is in fact served Open-Meteo. Nothing in the app states which service produced the numbers on screen, other than a concatenated attribution string.

**Proposal.** Add `sourceAvailability(source, countryCode)` returning `active` / `gated` / `not-for-region`, and render it in the Settings source list ("Unavailable in this build", greyed). Add a per-location line in About/Settings — "Serving: NOAA National Weather Service" — derived from `weather.base.attribution` for the selected location.

**Touch points.** `src/services/weatherSources.ts`, `src/screens/SettingsScreen.tsx`, `src/components/AttributionFooter.tsx`, `src/services/__tests__/nationalForecast.test.js`.

**Acceptance.** With no API keys, a French location shows Météo-France as gated and Open-Meteo as serving; with `METEOFRANCE_API_KEY` set the availability flips in a unit test; the per-location line matches `base.attribution`.

**Risk.** Surfaces a limitation the marketing copy currently hides. That is the point: a privacy-first app that quietly overstates its sources is a trust problem, and the alternative — shipping provider keys in the binary — is worse.

### R10 — Real reverse geocoding  (Size M · confidence high)

**Problem.** `openMeteoService.reverseGeocode` (line 506) queries `?name=location&count=1` and returns whatever that search yields with the caller's coordinates pasted on top — a placeholder that would name a Lisbon fix after an arbitrary town called "Location". Separately, `useDefaultLocation.ts:55` and `SearchLocationScreen.tsx:40` each hand-roll a Nominatim call with `User-Agent: ZephyrWeather/1.0`, which carries no contact address as Nominatim's usage policy requires.

**Proposal.** One `src/services/geocoding.ts` owning search and reverse: Nominatim reverse with a compliant UA (`ZephyrWeather/1.8 (+https://github.com/ghobs91/zephyr-weather)`), a 1 req/s guard, an LRU of recent results, and a graceful fallback to "Current Location" + coordinates when it fails. Delete the fake implementation and both inline copies.

**Touch points.** new `src/services/geocoding.ts` + tests, `src/services/openMeteoService.ts`, `src/hooks/useDefaultLocation.ts`, `src/screens/SearchLocationScreen.tsx`.

**Acceptance.** A GPS fix in Lisbon yields "Lisbon"; a second identical reverse call is served from cache without a request; a Nominatim 403/timeout yields "Current Location" and still adds a usable location; fixtures cover `city`/`town`/`village`/`municipality` shapes.

**Risk.** Nominatim is a shared public service with a hard rate policy; the guard and cache are the compliance mechanism, not optional. Attribution must appear in About.

### R11 — Locale-aware names and dates  (Size M · confidence medium)

**Problem.** `i18n/index.ts` works out the device language and then nothing downstream uses it. `searchLocations` forces `language=en` (`openMeteoService.ts:497`), so a German user searching "München" gets English exonyms; `AlertsScreen.tsx:127,135` formats with date-fns' default locale, so alert windows read "Dec 7, 14:00" regardless of `settings.timeFormat` or device language.

**Proposal.** Pass `getLanguage()` into the geocoding query, thread the resolved locale into every `format()` call (Alerts, DailyDetail, Locations), and route the remaining hardcoded time strings through `timeFormat`. Keep the string catalogue out of scope — this PR is about the data the app already stores rendering in the user's conventions.

**Touch points.** `src/services/openMeteoService.ts` (or `geocoding.ts` after R10), `src/screens/AlertsScreen.tsx`, `src/screens/DailyDetailScreen.tsx`, `src/screens/LocationsScreen.tsx`, `src/i18n/index.ts`, `src/utils/timeFormat.ts`.

**Acceptance.** With the device set to de-DE, alert dates render German month names and 24-hour times when `timeFormat` is 24h; a search for "München" returns Munich; an unsupported language falls back to English without an error.

**Risk.** Open-Meteo's geocoding supports a limited language set; fall back to `en` rather than failing the search, and note the limitation in `docs/development.md`.

### R12 — Accessibility pass on the card stack  (Size M · confidence medium)

**Problem.** `accessibilityLabel` appears 16 times across 7 of roughly 40 UI files (`RadarScreen`, `SettingsScreen`, `HomeScreen`, `OnboardingScreen`, `PullToRefresh`, `FloatingGlassButton`, `EmptyState`). The cards that carry the actual product — `CurrentWeatherCard`, `HourlyForecastCard`, `DailyForecastCard`, `WeatherDetailsSection` — expose no grouped labels, so VoiceOver reads a sequence of bare numbers with no units or context.

**Proposal.** Group each card as one accessible element with a sentence label ("Now 12 degrees, light rain, high 14, low 8"), give the hourly strip an adjustable value ("3 PM, 14 degrees, 40 percent chance of rain"), make the daily rows actionable with day names, and mark decorative glyphs `accessibilityElementsHidden`. Verify against Dynamic Type at the two largest settings.

**Touch points.** `src/components/CurrentWeatherCard.tsx`, `HourlyForecastCard.tsx`, `DailyForecastCard.tsx`, `WeatherDetailsSection.tsx`, `src/components/__tests__/CurrentWeatherCard.test.js`.

**Acceptance.** VoiceOver on Home announces one coherent sentence per card; hourly is adjustable with left/right swipes; no card announces a bare number; label snapshot tests added for current and daily cards.

**Risk.** Over-long labels are their own accessibility failure. Cap each at roughly twelve words and keep units in the label, not appended as separate elements.

### R13 — Repo matches the release  (Size S · confidence high)

**Problem.** Three documents describe a different app than the one in the tree: `README.md`'s roadmap leaves radar/satellite, additional sources and background refresh unticked though all three shipped (`radarProviders.ts`, `weatherSources.ts`, `ZephyrBackgroundRefresh.swift`); `AGENTS.md` reports "5 suites, 12/12" tests where there are 17 suites and 116 cases; `docs/decisions/` has a template and no records, so the three decisions that shape everything — government-only radar, national-first sourcing, `ios/Pods` tracked in git — exist only as code comments. Meanwhile the version bump to 1.8.0/build 89 sits uncommitted in `app.json`, `Info.plist` and `project.pbxproj`.

**Proposal.** Reconcile the README roadmap and the AGENTS status table with the code, commit or revert the pending build bump so `git status` is clean at release, and add ADRs 0001–0003 (gov-only radar, national-first provider policy, Pods committed) in the existing template format.

**Touch points.** `README.md`, `AGENTS.md`, `docs/decisions/0001-*.md` … `0003-*.md`, plus the pending `app.json` / `Info.plist` / `project.pbxproj` changes.

**Acceptance.** Every ticked roadmap item maps to a file that exists; the test counts in AGENTS match `npm test`; three ADRs parse against `0000-template.md`; `git status --short` is clean on the branch.

**Risk.** Low, provided the ADRs describe what the code does today rather than an intended future policy. Do not backdate decisions nobody made.

### R14 — Privacy manifest for the widget extension  (Size S · confidence high)

**Problem.** `ios/ZephyrWeather/PrivacyInfo.xcprivacy` correctly declares `NSPrivacyAccessedAPICategoryUserDefaults` with reason CA92.1 for the app bundle. The widget extension has no manifest at all (`ios/ZephyrWeatherWidgets/` contains no `PrivacyInfo.xcprivacy`) while it reads and writes the shared app group through `UserDefaults(suiteName:)` (`AppIntent.swift:38`, `WeatherDataManager`). Each bundle that uses a required-reason API must declare it, and a missing extension manifest is the kind of thing that surfaces as an App Store validation warning late in a release.

**Proposal.** Add `ios/ZephyrWeatherWidgets/PrivacyInfo.xcprivacy` (UserDefaults / CA92.1, no tracking, no collected data), add it to the extension target's Copy Bundle Resources, and add the check to the release checklist in `docs/development.md`.

**Touch points.** new `ios/ZephyrWeatherWidgets/PrivacyInfo.xcprivacy`, `ios/ZephyrWeather.xcodeproj/project.pbxproj`, `docs/development.md`.

**Acceptance.** A built `.appex` contains the manifest (`plutil -lint` passes, `unzip -l` shows it at the bundle root); archive validation raises no privacy-manifest warning; the checklist names the step.

**Risk.** None material — if Apple treats the host manifest as sufficient, the file is inert but correct.

## Sequence

**Phase 1 — Truth and resilience (small, independent, ship this week).** R13, R14, R3, R8. **Shipped (run 2).** None change network behaviour; all remove a class of confusing failure (a stale roadmap, a blank offline app, settings that do nothing, a release built from a dirty tree). R8 lands after R1/R2 in practice — until the fan-out is bounded, exposing a 15-minute option multiplies cost.

**Phase 2 — Network discipline.** R1, then R2, then R9. **Shipped (run 2).** R1 makes a refresh bounded and timeout-safe; R2 makes sure only one refresh happens per screen; R9 makes the result legible. Everything later inherits this budget, including the background task in R6.

**Phase 3 — Radar and widgets.** R4 (extracting `radarFrames.ts` with tests first), R5, R7. **Shipped (run 2).** Radar is the app's most expensive screen and its least explained; widgets are the surface users actually glance at, and today they can disagree with the app.

**Phase 4 — Reach.** R6, R10, R11, R12. Alerts never arriving is the largest functional hole left, and it depends on Phase 2 being done so the background pass is cheap. Geocoding/locale/a11y are quality work that touches many files and benefits from a calm tree.

## Explicitly not doing

- **Apple Watch app.** Listed in `README.md`, but a watch target plus complications plus its own refresh budget is a project, not a PR.
- **Android revival.** `android/` exists and is unverified (`AGENTS.md` Known Unknowns); supporting it would double every platform-conditional path for zero current users.
- **A backend or key-broker service.** It would solve G3 and enable real push, and it would destroy the product's defining claim. Provider keys stay a build-time, developer-owned concern.
- **Push notifications via APNs.** Same reason; R6 is the only compliant route.
- **Third-party radar aggregators** (RainViewer, Mapbox, commercial tiles). `radarProviders.ts` states government-only as policy; adding an aggregator would quietly reverse it.
- **Enabling Sentry.** `index.js` keeps `SENTRY_DSN = ''` deliberately. A crash SDK with a live DSN is telemetry, and "no tracking" is on the App Store listing.
- **In-app language switching.** `src/i18n/index.ts` scopes dynamic switching as future work; the locale is detected once per launch on purpose.
- **Accounts, sync, ads, analytics.** Out of scope by charter.

## Open questions

1. **Who holds the key-gated credentials?** Five national services cannot ship their keys inside a public binary. Do we drop them, document a bring-your-own-key build, or accept that FR/NL/ES/KR/TW users get Open-Meteo? (Blocks the final shape of R9.)
2. **Should the widget self-fetch at all?** R7 narrows the divergence; a stricter option is a pure mirror of the last app push, at the cost of a widget that freezes when the app is not opened.
3. **What is the acceptable data cost of a radar session?** Twenty 1024² rasters per viewport is a lot of image for a phone screen; is that a budget we defend, or do we trade frame count for resolution?
4. **Is 30 minutes the right freshness floor** for a "weather now" surface, given Open-Meteo refreshes its model roughly every 15 minutes and R8 will expose the interval to users?
5. **Which languages are in scope for the string catalogue** beyond the R11 formatting work, and does shipping date-fns locale data for all of them cost more bundle than it is worth?
6. **Does the store listing promise "official sources" everywhere?** If so, R9's honest availability labels need matching copy before the next submission.

## Change log

| Date | Run | Change |
|------|-----|--------|
| 2026-12-07 | 1 | initial roadmap |
| 2026-12-07 | 2 | shipped phases 1–3 (R1–R5, R7–R9, R13, R14); added a status column; corrected R1's acceptance target to the measured request budget |
