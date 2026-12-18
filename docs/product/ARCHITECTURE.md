# Architecture

This document records product-level technical constraints and the foundational stack choices for Red Light RNG.

## Stack

- Client: **React Native + Expo + TypeScript**
- Target platforms: **Android and iOS**
- Development/runtime model: **Expo Development Builds**, not Expo Go for real background-location testing
- Background location: **`expo-location` + `expo-task-manager` initially**
- Persistence: **local SQLite via `expo-sqlite`**
- Server: **none for initial versions**
- Mapping SDK: **MapLibre React Native initially, isolated from route/timing/domain logic**
- Native escape hatch: **Expo Modules API**, using Kotlin on Android and Swift on iOS when platform-specific behavior is required
- External services: **none required for recording, persistence, timing, or analytics; basemap/style/tile requests may use network access**

Do not replace the selected mobile stack or add a backend/cloud dependency in unrelated feature work. Map rendering is replaceable behind the project-owned map boundary described below.

## Cross-platform principle

Most product logic should remain shared TypeScript. Platform-specific operating-system behavior must sit behind narrow interfaces rather than leaking throughout the domain model.

In particular, background location should be treated as a platform-sensitive adapter behind a shared abstraction such as:

```ts
interface LocationTracker {
  startTracking(): Promise<void>;
  stopTracking(): Promise<void>;
  getState(): TrackingState;
}
```

The exact interface can evolve with implementation, but route matching, timing, splits, PB calculations, and analytics should not directly depend on Android/iOS location APIs.

Start with Expo's location/task APIs. If field testing shows that one platform requires capabilities Expo does not expose reliably enough, add a small native module through Expo Modules API rather than rewriting the application.

## System boundaries

The initial application is a single local-first mobile system with several conceptual responsibilities:

1. **Place model** — saved named endpoints with independent departure and arrival radii and archive state.
2. **Journey model** — directional origin + destination + transportation mode pools, official endpoint timing, PB/rank/history.
3. **Route / path-variant model** — optional reference path, start/end zones, checkpoints used for compatible-path analytics only.
4. **Run/recording recorder** — background location sampling and lifecycle state for path-variant creation and official attempts.
5. **Location adapter** — shared interface over Expo/native background location behavior.
6. **Course matching** — optional progress along a saved path variant; never the competitive validity gate for an A→B journey.
7. **Timing engine** — path-free place start/finish plus optional variant checkpoint crossings re-anchored to the journey window.
8. **Analytics engine** — journey PBs/ranking always; Gold/Sum-of-Best/ghost/wait when a compatible variant exists.
9. **Local persistence** — stores places, settings, routes, runs/recordings, raw telemetry, and derived/cached results in SQLite.
10. **Competitive checkpoint / segment model (DEC-016)** — versioned per-pool checkpoint configurations and a pure, platform-free derivation (`src/domain/segment-derivation.ts`) that turns raw GPS plus an attempt into boundary times and segment results, stored as derived rows (`attempt_segment_result`); partial attempts carry `kind = 'partial'`. Every full-route query defaults to the EFFECTIVE `full` kind (stored `full` and not start-corrected). A post-run start correction (`attempt_start_correction`, schema v16, backup format 4) is a durable user-confirmed overlay that makes a full attempt an effective partial from its checkpoint onward without changing its stored kind or official times.
11. **UI** — place/settings management and journey analysis before/after a run. Active-run UI should remain minimal. Red Light RNG 2.0 structure (presentation only, no domain/persistence change): `src/ui/theme.ts` (tokens) and `primitives.tsx` (Screen with sticky header/footer, buttons, chips, rows, status badges, tab bar); `AppRoot.tsx` owns routing and services; `navigation-shell.ts` and `system-back.ts` are the pure tab/back policy; pure selectors `result-presentation.ts`, `journey-view.ts`, `start-presentation.ts`, `settings-groups.ts`, `elapsed.ts` feed the screens. Screens: Start (`HomeScreen`, `CheckpointStartPanel`), armed/active (`AttemptScreen`), recording/review, result (`ResultFlow` owns the per-attempt segment load and share state; `ResultScreen`, `AnalysisScreen`, `DiagnosticsScreen`), Journeys (`JourneysScreen`, `JourneyDetailScreen`, `HistoryScreen`, `CheckpointsScreen`, `RouteDetailScreen`, `CourseEditorScreen`), Settings (`SettingsScreen`, `PlacesScreen`, `PlaceEditorScreen`). The full old-to-new inventory is `docs/specs/redesign-2.0.md`.
12. **Android home-screen widget (#87)** — a small Android-only AppWidget (`modules/red-light-widget`, a local Expo module autolinked on every clean `expo prebuild`/EAS build; nothing is hand-edited in the generated `/android`). Shared code owns the behavior: `src/domain/widget-state.ts` is a pure, read-only projection of committed lifecycle state (idle / armed / active / finalizing / result / recording, with the unknown fallback) containing no coordinates or traces; `AttemptRuntime.setLifecycleObserver` fires after committed arm / activate / finish / cancel / DNS-DNF / abandon / reconcile / acknowledge (and route-recording and mode changes), including from the headless background-location task, and `WidgetPublisher` re-reads canonical state, coalesces requests and only writes the native display cache when what the widget shows changed (never per GPS sample). The only JS file that touches the native module is `src/product/widget-native-bridge.ts`, a no-op on iOS. Widget taps are requests, not commands: a non-exported trampoline activity stores ONE consume-once request (`start` or `view`) and opens the app; after startup/resume reconciliation `AppRoot` consumes it (`WidgetCommandInbox`: expiry, malformed/duplicate rejection) and runs the SAME `runGlobalStart` the in-app START button uses, only when the app is idle. `AttemptRuntime.start` is serialized in-process, so a concurrent widget and in-app START cannot both call `tracker.startTracking`; the loser re-checks canonical state, gets `code: 'already-open'` and (widget only) opens the existing ride. View taps never start anything.
11. **Map rendering** — renders project-owned geometry through an isolated `RouteMap`-style boundary; map-SDK types must not leak into domain/persistence/timing code.

These are conceptual boundaries, not a requirement to create nine modules immediately.

## Data principles

Raw data is more durable than derived analytics. A completed run or route-source recording should preserve timestamped location samples rather than only saving aggregate or cleaned geometry.

A raw location sample should be able to represent at least:

- timestamp
- latitude
- longitude
- horizontal accuracy
- speed when available
- heading/course when available

Derived values such as a cleaned reference path, route distance, start/finish zones, checkpoint crossing time, segment time, stopped time, route progress, and PB delta should be reproducible from stored telemetry when practical.

Recording sessions should carry a purpose/kind discriminator so route-creation recordings are distinguishable from future official attempts. Route-source telemetry and the reusable route/reference course are separate concepts: deleting or reprocessing derived route data should not silently destroy the source telemetry.

History recalculation (#77, schema v13) is a product-layer service (`src/product/history-recalculation.ts`) over a `RecalculationJobStore` (SQLite and in-memory twins). The pure decision logic replays traces through `place-timing`; publication is one store-level atomic step (SQL transaction / atomic swap) that also writes split/variant reassignment. Its job and staging tables are local operational state outside the portable backup.

SQLite schema evolution should use an explicit versioned migration mechanism once durable product data exists. Do not rely only on `CREATE TABLE IF NOT EXISTS` for future schema changes.

A conceptual domain model is:

```text
RecordingSession
├── kind / purpose
├── state
└── raw_points[]

Route
├── name
├── transportation_mode
├── source_recording_id
├── reference_path[]
├── start_zone
├── end_zone
└── checkpoints[]

Run
├── route_id
├── state / validity
├── started_at
├── finished_at
├── raw_points[]
└── derived_results
```

The final SQLite schema should be normalized appropriately rather than storing this literal nested shape.

## Map rendering

Use MapLibre React Native initially for route review/detail, behind a project-owned component/interface such as `RouteMap`.

`RouteMap` should receive project-owned geometry such as:

- `LatLng[]` / reference path;
- start/end zones;
- later checkpoints;
- optional display metadata.

MapLibre coordinates, sources, layers, camera objects, and other SDK-specific types must remain UI implementation details.

Basemap/style/tile availability must not become a dependency of route recording, local persistence, route derivation, or analysis. V0.1 does not require offline tile packs. If map resources cannot load, route data must remain safe/saveable and the UI should clearly degrade rather than losing product state.

The attempt map (`src/map/AttemptLiveMap.tsx`) is a read-only consumer of the attempt engine's own snapshot (`ProcessActiveAttemptResult.liveMap`: latest persisted sample and the exact `placesForAttempt` set from the same call). It must not add a location watcher, current-position poll, MapLibre user-location provider, extra place query or extra session. Its pure policy (marker freshness, viewport, camera, interactivity, visibility) lives in `src/domain/attempt-live-map.ts`. While displayed, OpenFreeMap tile requests expose the live vicinity to that service.

Journey delay hotspots (`RouteWorkspace.analyzeJourneyHotspots`) read raw samples for every attempt in the pool, so they are hydrated only after the journey shell has painted and never on `loadJourney` (first paint keeps `listSamples === 0`). The result is memoized for the latest derivation key (attempts, places, routes, rolling-window membership and sample identities) and is read-only: it does not touch attempts, validity, PB or official timing.

## Route matching

A route is not an exact sequence of GPS coordinates. GPS measurements vary between attempts.

The system should eventually model:

- progress along a reference path;
- an accepted corridor/tolerance around that path;
- checkpoint crossing based on geography/progress rather than exact coordinate equality;
- optional path-variant matching for splits/ghost when a recorded path is compatible;
- path divergence never invalidating an otherwise valid A→B journey.

Continuous progress along a compatible path variant enables position-based ghost/delta analysis, not just checkpoint-based comparison. Unmatched paths still compete on journey official time.

## Timing principles

- Pressing **START** does **not** start the timer.
- START may start the OS background-location tracking session while the app is foregrounded.
- Start timing is based on inferred physical departure from a saved place.
- Finish timing occurs when another saved place is entered after becoming eligible; parking/stopping afterward should not count.
- Path choice between those places does not invalidate the attempt.
- Detection may occur slightly after the true event; when possible, the event timestamp should be reconstructed from recorded samples rather than using the moment the software made the decision.

Route-creation start/end zones are provisional derived setup data, not official competitive timing decisions. They may use simple deterministic quality/movement filtering and should remain recomputable from preserved source telemetry until a later ticket adds explicit timing/editing behavior.

## Background-location constraints

Background location is the riskiest technical dependency and requires real-device validation for any platform-specific success claim.

Current architectural assumptions:

- Android locked/background recording has been field-validated for the current development phase.
- iOS remains an intended supported target but is explicitly unvalidated until a physical iPhone is available.
- V0.1 uses explicit foreground user actions (path-variant recording; global `START` for timed attempts) before the phone goes into a pocket/locks.
- The app then continues recording location while backgrounded/locked.
- The initial implementation should not depend on the OS relaunching an app that the user force-terminated.
- Fully passive detection from a terminated/not-opened app is a later problem and may require different platform-specific strategies.
- Expo Go is not an acceptable validation environment for background-location capability; use actual development/preview builds.

## Testing strategy

The architecture should make route/timing/analytics logic testable without physically riding a route.

Prefer:

- deterministic tests using recorded/synthetic GPS traces;
- fixtures for noisy GPS, pauses, detours, poor-accuracy points, and checkpoint crossings;
- replaying stored traces through newer route/timing/analytics logic;
- testing cleaned/reference geometry separately from immutable raw telemetry;
- separating pure route/timing calculations from OS location APIs;
- real-device field tests for background GPS and lifecycle behavior on Android now and iOS when hardware is available.

The initial Android background-location spike is complete enough to proceed with Android-first product work. iOS must remain labeled unvalidated until real-device evidence exists.

## Environment assumptions

- Initial product supports Android and iOS as product targets.
- No network connection should be required to record, persist, or analyze a run/route, aside from optional map basemap/style/tile behavior.
- Local persistence is SQLite.
- Real-device validation is part of the development process because background behavior varies by OS/device.
- Native Kotlin/Swift code is allowed when a small platform-specific adapter is demonstrably needed.
