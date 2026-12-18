# Red Light RNG 2.0 — redesign design specification

Issue: #85 (one issue, one PR, staged commits). Baseline: main including #82 competitive checkpoints / post-run start correction and #84 shareable result cards.
Status of this document: stage 0 deliverable. Stages 1-6 are implemented by different agents who rely on this file; if reality contradicts it, fix the document in the same commit and say so in the commit message.

Everything here is **presentation and navigation only**. Tracking, GPS acceptance, background service, official timing, PB/ranking, segment derivation, correction overlay, route-variant algorithms, schema, migrations, backup format, persistence, permissions, signing, app ID and credentials are out of scope and must not change. Source line references are against the stage-0 baseline (`src/ui/AppRoot.tsx` 2407 lines); they drift as stages land, so search by symbol name when a number is stale.

Contents: 1 Design brief, 2 Shared visual system, 3 Current-app inventory, 4 Old to new mapping, 5 Mock elements not applicable, 6 Wireframes, 7 Stage plan and ownership, 8 Cross-cutting rules, 9 Risks and open questions.

---

## 1. Design brief (condensed from the approved issue)

Goal: a daily flow that feels like a premium personal fitness / racing-game performance app. **Performance first, analysis second, diagnostics third.** Today the post-trip result looks like a debug screen with the official time buried; fix that without losing any capability.

### 1.1 Visual direction (dark-first)
- Backgrounds `#111111`; restrained surfaces `#1e1e1e` / `#232323`; separators `#333333`; white primary text; muted gray secondary text.
- Green `#4ade80` = primary action, success, genuine improvement. Amber = waiting / caution / stale / partial. Red = actual failure or destructive only.
- One dominant metric per screen. Sparse, purposeful cards. Numbers and timers use tabular numerals.
- Meaning is never colour alone: always icon/glyph + text (see `StatusBadge`).
- Must work with Android safe areas, status/nav bars, keyboard, small displays, large fonts, contrast, 48dp touch targets and scrolling. Dark-first only: no new theme setting. The repo currently has no appearance setting (no `useColorScheme` / `Appearance` use); `app.json` has `userInterfaceStyle: "light"` which is outside this redesign (app.json is not edited by this work).

### 1.2 Sections A–H (what each area must do)
- **A Main navigation.** Three root destinations: **Start | Journeys | Settings** in a bottom bar on root screens. Deeper screens use contextual back. Armed / active / result flows are focused (no tab switching distraction). Preserve recovery, deep-link, Android hardware back, restoration of navigation state, and access to an unfinished attempt or pending result. No second START path; never require choosing a destination before ordinary START.
  - Start → armed/active → result → analysis → diagnostics.
  - Journeys → directional journey/mode dashboard → board/segment selector → leaderboard/history → attempt result/analysis; route variants, route analytics and checkpoint configuration reachable contextually.
  - Settings → saved places, transportation modes, tracking/timing settings, data/recalculation, backup/export/import, developer tools. Reorganise only existing supported settings; no placeholders; do not implement backlog #36/#37/#44.
- **B Start / Home.** Header `RED LIGHT RNG`, then "Ready to go?" with real location/readiness status. Transportation-mode card (persisted mode). Competitive-start card: ordinary full flow by default, optional Start at checkpoint where eligible (keep proximity suggestion + manual override). Large green START dominant. Compact last-attempt summary (time, journey, PB delta / rank only if available). Recent result opens details. Real GPS/permission/setup/error states stay clear. Maps of current location and saved places/checkpoints stay accessible in the start/armed flow as today; no fabricated route/destination.
- **C Armed / active.** Canonical state label (waiting for departure / active / other actual states); origin → ? until destination known. A big elapsed display only where a trustworthy presentation timer can be derived from existing canonical timestamps; distinguish elapsed from official result. Map of current location plus actual recorded trace / place / checkpoint markers; never predictive routes or progress. Compact state messages; checkpoint "passed" only from valid actual evidence, never a new detector. Cancel / End & Inspect / recovery stay reachable with existing guards. No raw GPS counters on the default surface. Background/locked-screen operation and permissions exactly preserved.
  - **DEC-002 (accepted):** ARMED may keep the interactive current-location map (pan, zoom, recenter). The ACTIVE map/trace is passive, non-interactive (no gestures, no controls), non-required, never obstructs status/Cancel/End & Inspect, and is unmounted while the app is backgrounded or the screen is locked. The elapsed display is passive and glanceable, derived from canonical timestamps (as `RecordingScreen` derives it today), must not tick or re-render while backgrounded or locked, and no recording/timing/finish behaviour may depend on it. No live splits, checkpoint buttons or new active-run interactions.
- **D Completed result (highest priority).** First viewport, no scrolling, normal Android size/text: completed status, effective competitive route name, Full/Partial label when needed, **large official competitive time**, genuine PB/delta and rank when valid; concise first-run / unranked / pending / unavailable states otherwise. Genuine PB gets a restrained trophy/record treatment; non-PB gets neutral comparison, no fake celebration. For partials / corrected starts the HERO is the measured effective segment duration; never the original full recorded duration; recorded vs effective provenance lives in secondary details. Potential full-route estimate = visually distinct secondary card (best-case, typical, actual PB, sample count / insufficient-data), clearly hypothetical, never an official PB, not a confidence interval. Supporting distance/map/performance only if reliable and relevant; never label full recorded distance as segment distance. **Change competitive start** discoverable for eligible completed full attempts, plus valid undo/revert (also from historical details), preserving preview/confirmation, eligibility, interlocks, no double counting, unavailable states and raw timing; hero/estimates/actions refresh after apply/revert. Share (#84) stays easy to reach, keeping its canonical privacy/preview/export flow. View analysis = separate intentional action. Done/Back immediately actionable, never blocked by analytics or scrolling; prefer sticky bottom Done / Share. In history context use real back, not dismissal to home. DNF/DNS/invalid/unavailable/pending: concise honest states, no fabricated rank/PB, existing details/actions reachable, no SHARE for ineligible results.
- **E Journeys list and dashboard.** List: compact journey/mode cards with primary PB, attempts count, last result or truthful trend only where supported; never merge incompatible modes/directions/boards. Dashboard: route title, one prominent selector Full route / available checkpoint segments; the selected board drives hero PB, rank/median/count, history, leaderboard and charts consistently; never reuse a full-route trend on a segment; keep full-route default, directional pools, weekday/time filters, stale/unavailable segment state and manual recalculation affordance. Compact top-leaderboard preview + link to full history. Route variants, heatmaps, recurring waits, analytics and the competitive checkpoint editor reachable here. Keep competitive checkpoints and analytics/path-variant checkpoints distinct.
- **F History / leaderboard.** Result-first rows (time, date/time, PB/rank/delta where meaningful), Chronological / Ranked control, existing weekday/time-of-day filters, #80 canonical rank, full-vs-partial eligibility, partial rows with segment-board provenance, navigation to the exact original attempt. Keep hide/delete DNF actions with their confirmation/undo. Keep filter/selection/scroll when returning from detail where practical. No new ranking computation.
- **G Run analysis / route analytics.** Separate deliberate analysis screen: compact header (route/time/record state), existing interactive map, measured movement/wait breakdown, stops and splits when supported, existing path variants / comparisons / traffic / wait / heatmap features at proper scope. Corrected/partial runs respect analytics exclusions. Preserve one colour per route (no chopped strips), recurring-wait visibility controls, map interactions. Lazy-load heavy analytics with independent loading/error/retry states; never block back/done.
- **H Settings / diagnostics.** Groups: Your world (places, modes), Tracking (GPS/timing: only existing relevant settings), Data (recalculate history/segments, backup/export/import), App/Advanced. Checkpoint config also reachable from the journey. Independent inbound/outbound radii, manual resumable jobs, progress/cancel/retry/interlocks, backups unchanged. A separate **Technical diagnostics** screen reachable from run analysis/detail overflow and the existing developer-tools entry; all existing diagnostic fields preserved; never in the normal daily result.

### 1.3 Non-negotiables
- Presentation/navigation only (list at top of this document). Upgrade compatibility with installed data.
- No new paid services; no new dependencies unless genuinely needed and approved. Stage 0 added none.
- Thin presentation selectors/adapters may reuse existing domain outputs. Anything that needs a new calculation or reveals a missing feature must be deferred or raised for an owner decision.
- Do not use real location/trip traces as design fixtures; use synthetic data.
- No fake data features; no non-functional placeholders (see section 5).
- No merge, no physical-QA claims by agents.

---

## 2. Shared visual system (stage 0, in code)

Files: `src/ui/theme.ts` (pure tokens + helpers, no RN import, unit tested in `tests/ui-theme.test.ts`), `src/ui/primitives.tsx` (components), `src/ui/styles.ts` (legacy shared StyleSheet, now fed from the tokens).

### 2.1 Tokens (`theme.ts`)
| Token | Value | Use |
|---|---|---|
| `colors.bg` | `#111111` | app background |
| `colors.surface` / `surfaceRaised` | `#1e1e1e` / `#232323` | cards / raised, inputs, selected |
| `colors.separator` | `#333333` | hairlines, outlines |
| `colors.text` / `textSoft` / `textMuted` | `#ffffff` / `#c5c8ce` / `#9aa0a6` | primary / body copy / secondary (all AA on all three surfaces, asserted in tests) |
| `colors.primary` + `onPrimary` | `#4ade80` + `#052e16` | primary action, success, genuine improvement; dark text ON green |
| `colors.caution` + `onCaution` | `#fbbf24` + `#2b1d00` | waiting, stale, partial, caution |
| `colors.danger` / `dangerFill` | `#f87171` / `#b42318` | failure text / destructive fill with white text |
| `colors.info` | `#4fc3f7` | neutral accent (restore links) |
| `spacing` | xxs2 xs4 sm8 md12 lg16 xl20 xxl24 xxxl32 huge48 | 4dp base; `SCREEN_GUTTER` = 20 |
| `radii` | sm8 md12 lg16 pill | |
| `MIN_TOUCH_TARGET` | 48 | every pressable primitive; `TAB_BAR_HEIGHT` 64 |
| `typography` | hero 56/800, display 34, title 24, heading 18, body 16, bodyStrong, caption 14, label 12 (uppercase, `LABEL_LETTER_SPACING` 1.2), button 16 | `heroFontSizeFor(text)` shrinks long times (`1:07:21`) and never goes below `display` |
| `TABULAR_NUMS` | `['tabular-nums']` | any time/number that changes or is compared |
| `STATUS_TONES` | success / caution / danger / neutral / info with glyph `✓ ! ✕ • i`, spoken prefix, fg/bg | `statusAccessibilityLabel(tone, label)` |
| `resolveScreenInsets` | Android: `StatusBar.currentHeight` (fallback 24) top; bottom = max(24, plausible screen-minus-window gap, re-evaluated on dimension change); iOS 50/20 | see 2.3 |
| `ROOT_TABS` | `start` Start `▶`, `journeys` Journeys `⌁`, `settings` Settings `⚙` | vocabulary only |

Sizes are `sp`: layouts must use `minHeight`, never fixed heights around text, and wrap or truncate with `numberOfLines` plus an accessible full label for long place/route names.

### 2.2 Primitives (`primitives.tsx`) — use these, do not re-style per screen
| Component | Notes |
|---|---|
| `Screen` | Dark container with top inset; `scroll` (default true), sticky `footer` (pinned above bottom inset or tab bar, never scrolls: Done / Share / START live here), `tabBar` slot, `noTopInset`, `contentStyle`, `keyboardShouldPersistTaps` default `handled` |
| `ScreenHeader` | `kicker`, `title` (accessibility header), `subtitle`, `onBack` (renders a 48dp `‹ Back` target), `trailing` |
| `Card` | variants `default raised outlined accent caution`; `onPress` makes the whole card one target |
| `Row` | label / detail / tabular `value` / leading / trailing, optional `onPress` (48dp), `separator`, `valueTone` |
| `SectionHeader` | uppercase label + trailing slot |
| `PrimaryButton` / `SecondaryButton` / `DangerButton` | `size="large"` for START; `width` fill/inline; always pass `disabled` for busy; destructive actions keep their existing confirmation |
| `Chip`, `ChipRow` | filter/mode; selected = green outline + check glyph + `accessibilityState.selected` |
| `SegmentedControl` | equal-width single select (Chronological/Ranked, Full route/Segments) with radio semantics |
| `StatValue` | `size` hero/display/heading/body, `label`, `tone`, tabular numerals, single line with auto-shrink, explicit `accessibilityLabel` for ambiguous values. **`hero` is for the one dominant metric per screen.** |
| `StatusBadge` | glyph + text pill by tone; never colour only |
| `EmptyState`, `ErrorState` (with Retry), `LoadingState` | independent, non-blocking sections; must never cover or disable Back/Done |
| `BottomTabBar` | presentation only: `activeTab`, `onSelect`, `disabled`; tab roles + selected state; stage 1 wires routing and decides visibility |
| `useScreenInsets` | the inset hook used by `Screen` and the tab bar |

### 2.3 Insets (decision and risk)

**PR #86 review update (insets).** RN 0.86 core has no bottom-inset API: Android `SafeAreaView` is a plain `View`, `StatusBar.currentHeight` is the top of the real status-bar/navigation-bar/cutout insets captured once at module load (portrait-locked app, so it does not go stale), and only `Dimensions.get('screen')` (real display) versus `window` (app window) differ by the bars. `useScreenInsets` now subscribes through `useWindowDimensions` (no mount-once memo) and `resolveScreenInsets` takes the screen-minus-window gap as the bottom bar when it is plausible (0 < gap <= 96 dp), never below the 24 dp allowance (forced edge-to-edge can report a zero gap while the nav bar still overlaps). The measurement can only over-estimate, the safe direction. The tab bar uses `minHeight` so large text grows it instead of clipping. **Blocker for a fully correct solution:** exact per-device bottom/cutout/gesture-area insets, keyboard (IME) insets and landscape cutouts need `react-native-safe-area-context` (native) or an `expo-edge-to-edge`-style module; neither is installed and no dependency is authorized. Owner decision needed if device QA shows the fallback is inadequate. No rendered screenshots exist: there is no emulator, and `react-native-web` is not installed, so a web render would not prove native Android behaviour anyway.
`react-native-safe-area-context` is **not** installed (not in `package.json`, absent from `node_modules`). Adding a dependency was out of scope, so insets are approximated from RN core: `StatusBar.currentHeight` (Android) plus conservative bottom allowances. Legacy screens still use the hard-coded `styles.content.paddingTop: 56`. **Stage 1 must verify edge-to-edge behaviour on an emulator/device** (status bar overlap, three-button vs gesture navigation bar, keyboard) before relying on the allowance; if inadequate, raise the dependency question to the orchestrator rather than silently adding it.

### 2.4 Legacy `styles.ts`
Neutral palette values (`#111111 #1b1b1b #333333 #444444 #f5f5f5 #9aa0a6 #c5c8ce #f07178 #e6c07b #2e7d4f #2a2a2a #8a2f2f`) now read from tokens, so old screens already share the dark tokens with no behaviour change (cards `#1b1b1b`→`#1e1e1e`, danger/caution slightly brighter). Style names are unchanged (`tests/attempt-result-map.test.ts` greps some). Not touched: map colours, per-route variant colours, `AttemptScreen`'s local status colours, other literals. When a stage migrates a screen to primitives, delete the legacy style names it no longer uses (but never rename ones other screens still consume).

---

## 3. Current-app inventory (baseline)

### 3.1 Router / state machine (`src/ui/AppRoot.tsx`)
One `useState<AppScreen>` (`AppRoot.tsx:131-141`), `screenRef` mirror (`:213-216`), no navigator library, no stack: each handler hard-codes the next screen. `AppScreenKind` is in `src/ui/system-back.ts:1-17`.

| Kind | Payload | Rendered (AppRoot) | Component |
|---|---|---|---|
| `loading` | | `:1972-1977` | inline text + startup stage label |
| `init-error` | | `:1978-2000` | inline kicker/title/body, error, **TRY AGAIN** (`retryBootstrap :553`) |
| `home` | | `:2001-2087` | `HomeScreen` + `CheckpointStartPanel` as `startPanel` |
| `places` | | `:2088-2109` | `PlacesScreen` (+ `HistoryRecalculationPanel`) |
| `place-editor` | `placeId \| null` | `:2110-2144` | `PlaceEditorScreen` |
| `settings` | | `:2145-2164` | `SettingsScreen` |
| `recording` | | `:2165-2180` | `RecordingScreen` (path-variant recording) |
| `review` | `sessionId` | `:2181-2200` | `ReviewScreen` (save/discard recorded path variant) |
| `journey` | `pool` | `:2201-2239` | `JourneyDetailScreen` or `JourneyLoadingShell` (`:148-159`) |
| `checkpoints` | `pool` | `:2240-2255` | `CheckpointsScreen` (+ `SegmentRecalculationPanel`) |
| `detail` | `routeId` | `:2256-2274` | `RouteDetailScreen` (a path variant) |
| `attempt` | | `:2275-2291` | `AttemptScreen` (armed / active) |
| `attempt-result` | | `:2292-2330` | `AttemptResultScreen` (just-finished) |
| `history` | `pool` | `:2331-2354` | `HistoryScreen` or `JourneyLoadingShell` |
| `attempt-detail` | `pool, attemptId, returnTo?: 'journey', segmentKey?` | `:2355-2390` | `AttemptResultScreen doneLabel="BACK"` |
| `editor` | `routeId` | `:2391`-end | `CourseEditorScreen` (path-variant course editor) |

Types: `AppScreen` union `AppRoot.tsx:131`. `JourneyPoolId = {originPlaceId, destinationPlaceId, transportationMode}` (directional + mode pool).

### 3.2 Startup, recovery and lifecycle (must survive the redesign untouched in behaviour)
- Startup (`:567-615`): `startAppStartup` runs preparePersistence → recoverTracker → reconcileAttempts → loadHome → reconcilePendingAttempts with a watchdog; failure → `init-error` (retry bumps `startupNonce`). `applyStartupSnapshot :503-551` priority: **active/armed attempt → `attempt`; pending attempt result → `attempt-result`; active recording → `recording`; pending recording → `review`; else `home`.** This is the "unfinished attempt / pending result" access the issue requires; the shell must keep this precedence and must not show tabs over those.
- Resume (`:649-679`): on `AppState` becoming `active`: `workspace.recover()`, `refreshHome()`, then the same precedence; a result is reopened only if `resumeMayReopenAttempt(...)` allows (do not reopen one the user already closed).
- Timers: `:609-616` 1 s `getTrackingState()` while `recording`; `:618-647` **1 s `processActiveAttemptWithStartZoneStatus()` while `attempt`** (feeds status, GPS readiness, live map, origin name, and **transitions to the result when the attempt finishes**). These are not purely presentational: do not gate or throttle the `attempt` poll as part of "elapsed display" work without proving the finish transition / foreground processing is unchanged. `RecordingScreen.tsx:236-241` has its own 1 s `setInterval` for `nowMs` (elapsed + stale-fix age) that is **not AppState-gated**.
- Hardware back (`:1915-1955`, `system-back.ts`): table in 3.7.
- Result session gating (`resultSessionRef`, result-session helpers in `src/product/attempt-result-load.ts`): request ids / tokens guard stale async results across screens. Any new result/analysis/diagnostics screens must reuse `showAttemptResult` and the same gate; never fork loading.

### 3.3 Services/effects AppRoot owns that screens depend on
`refreshHome :251` (snapshot fan-out: places, journeys, incomplete, hiddenIncomplete, activeMode, pendingRecording, canStartNewRecording, canStartAttempt, failedReconciliationAttemptId); `loadJourney/commitJourneyLoad` with token + `activeJourneyPoolRef` guard; `showAttempt :359`; `showAttemptResult :391` (shell result immediately, then `loadAttemptResultSecondary` debug + path analytics in background, then `analyzeJourneyHeadline`); `applyPathAnalyticsUpdate` (cancelled / error / skipped / unavailable / ready); deferred hotspot hydration effect `:1348-1373` (only after `journeySnapshotReady`); `segmentsRefreshKey` bump on checkpoint/correction changes.

### 3.4 Per-screen inventory: controls, dialogs, settings, filters, maps, edge states

**HomeScreen** (`HomeScreen.tsx`, 284 lines)
- Header `RED LIGHT RNG` / `Start a journey` (`:76-77`); mode line is a button to Settings (`:78-83`).
- Pending/unsaved recording card button → `openReview` (`:85-96`), text differs interrupted vs unsaved.
- **START** (`:98-107`) disabled when `busy || !canStartAttempt`; helper copy differs when no active places (`:108-118`, "Create saved places…").
- `startPanel` slot: `CheckpointStartPanel` (`:120`).
- JOURNEYS list (`:122-144`): card per pool, title, mode icon+label, `PB`, `N ranked`; empty text; tap → `onOpenJourney`.
- INCOMPLETE list (`:146-162`) with open + **HIDE** (confirm via Alert `AppRoot:1026-1039`, `HIDE_INCOMPLETE_*`); collapsible **HIDDEN INCOMPLETE · n** with **RESTORE** (`:164-195`).
- `failedReconciliationAttemptId` card with **RETRY** (`:197-213`, `AppRoot:2062-2083`).
- Error text (`:215`).
- Bottom actions: **PLACES** (`:218-225`), **SETTINGS** (`:226-233`), **RECORD PATH VARIANT** (`:234-241`, disabled by `!canStartNewRecording`).
- Edge states: no places, no journeys, busy, `canStartAttempt=false`, pending recording, failed reconciliation.

**CheckpointStartPanel** (`CheckpointStartPanel.tsx`, 187 lines; rendered only when `workspace.segments`)
- Renders nothing if no journey of the active mode has checkpoints (`:91`). Journey chips when several (`:98-112`), nearest-journey + location-based suggestion (`:73-84`, position read once via `getCurrentPosition`, failures = no suggestion), option chips Full route / Start at <checkpoint> (`:119-136`, manual override), "BOARDS THIS RUN COUNTS ON" preview (`:153-168`), **START AT <NAME>** (`:172-179`, disabled by busy/!canStartAttempt), "Full route uses the normal START above" (`:183`).
- No map is rendered in this panel despite USER_FLOW describing one (documentation drift; do not invent one in the redesign: "maps … remain accessible as they are now").

**AttemptScreen** (`AttemptScreen.tsx`, 208 lines) — armed + active in one screen
- Kicker/title vary: armed/active × full/partial (`:97-102`); partial armed copy (`:105-107`); active shows `Origin → ?` and `Started automatically at HH:MM:SS` (`:110-116`).
- Armed only: GPS readiness row + start-zone row (`StatusRow`, dot colour + text; states waiting/poor/good, inside/outside/locating) (`:119-131`).
- `AttemptLiveMap` (`:133-137`): armed = interactive (280 high, recenter control), active = passive 170 high; foreground-only via `useForegroundAppState`; paused note while backgrounded; tile-failure fallback (`src/map/AttemptLiveMap.tsx:37-46, 112, 146, 227, 306-340`). DEC-002 enforcement lives there (`liveMapInteractivity`).
- "You can lock your phone…" note; error; **END & INSPECT** and **Cancel** (`:140-157`), disabled by busy. Hardware back = End & Inspect.
- No elapsed timer exists today.

**AttemptResultScreen** (`AttemptResultScreen.tsx`, 1268 lines) — result, history detail and diagnostics all in one scroll
Order of sections (competitive full result): header block `:901-` kicker `ATTEMPT COMPLETE/ENDED`, title (route), official time (`formatElapsed(official)`; `official = journey?.officialTimeMs ?? officialTimeMs(attempt)` so it shows immediately before analysis loads), `PB` badge, `± vs PB`, `± vs previous`, `Nth fastest of M` (`formatRankAmong`), `ResultExplanationBlock` (WHERE TIME WENT; availability states `no_comparison_target` / `headline_only` / empty / rows, linked rows select wait locations), path-analytics pending / error + **RETRY** / unavailable warning; `StartCorrectionPanel` (completed only, gated on `segments` + handlers); map pane `:962-` (RouteMap with reference path, zones, checkpoints, wait markers, recorded path, debug samples, official start/finish points, ghost preview point, segment highlight line colour `#ffb300`; page-scroll lock while scrubbing); `GhostDeltaChart` (focus eligible + ghost comparison); non-competitive branches `:1049-1066` (PARTIAL RUN / CORRECTED START copy; or DID NOT START / DID NOT FINISH / cancelled / abandoned subtitle via `incompleteSubtitle :107`); **PLACE TIMING DEBUG** panel (`PlaceDebugPanel :420`) with raw/accepted/poor-accuracy counts, origin candidate + overlap tie-break, departure samples/radial, qualifying departure, reconstructed start, per-destination eligibility/arrival, replay-radii note, armed/active timeout, end reason, engine lifecycle, per-sample card + PREV/NEXT; **TRACE DEBUG** (`DebugTracePanel :560`, path-variant trace: rejected by quality, progress min/max, start-zone evidence, `sawPreStart`, departure window, finish trigger, per-sample incl. accuracy/location/match/progress/distance/zones + PREV/NEXT); MOVEMENT (`MovementBreakdownBlock`: moving/waiting/stops, uncertain, coverage; wait rows selectable; non-displayable state); WAITING VS PB (`WaitingVsPbBlock`; unavailable reason); `AttemptSegmentsPanel` (SEGMENTS: rows with duration, pb status, rank/count/PB, selectable highlight, pending / stale / error / unconfigured); `PotentialRecordPanel` (partial/corrected completed only); TRANSPORTATION MODE chips (`onChangeMode`, reassigns pool); SPLITS (path-variant splits, GOLD, Sum of Best, PB, This run) or the PB / This run rows; Started / Finished times; error; `ShareCardPanel` (when share open); action row: **SHARE** (when `canShareAttempt` and not open), **HIDE INCOMPLETE** / **RESTORE INCOMPLETE**, **DONE** (or **BACK** in detail).
- Hero for non-competitive completed partial/corrected (`AttemptResultScreen:1049-1058`): **there is no time shown in the header today**; the effective time exists in `AttemptSegmentsView.correction.competitiveMs` and `competitiveElapsedMs(attempt)` (`domain/attempt.ts:101`) and segment rows; the original `official` only exists for `isJourneyCompetitive` (full + valid).
- Edge states: `debugPending` ("Loading debug trace…"), `debugError`, `pathAnalyticsPending/Error/Unavailable`, segment states, potential-record config-changed, correction `unavailable` with reason and block reason, stale evidence, DNS/DNF/cancelled/abandoned, hidden-incomplete.
- Props that must stay wired: `onDone`, `doneLabel`, `onRetryPathAnalytics`, `onHideIncomplete`, `onRestoreIncomplete`, `onChangeMode`, `segments`, `deriveSegmentsIfMissing` (only on the just-finished screen), `initialSegmentKey`, `onApplyStartCorrection`, `onRevertStartCorrection`, `originName`, `destinationName`.

**StartCorrectionPanel** (146 lines): renders nothing unless offer/applied/unavailable. Offer: "COMPETITIVE START", counted-from line, **CHANGE COMPETITIVE START** toggle, block reason warning, option rows (`Started from X` + suffix duration + summary) → Alert confirm (`startCorrectionConfirmMessage`) → apply. Applied/unavailable: "COMPETITIVE START · CORRECTED", started-from + effective time or "Correction evidence unavailable", recorded start provenance, **REVERT TO ORIGINAL START** → Alert confirm. Loads async; fails closed (renders nothing).
**AttemptSegmentsPanel** (106 lines), **PotentialRecordPanel** (78 lines: config-changed, hypothetical header, pbLine, sampleLine, rows best-case/typical/…, disclaimer), **ShareCardPanel** (111 lines: preview card, map-include `Switch` default off, privacy note, **SHARE IMAGE**, **CLOSE**, failure/unavailable messages; offline PNG via `ShareCard`/`expo-share-card-gateway`).

**JourneyDetailScreen** (348 lines; the directional dashboard)
Back `← JOURNEYS` (it actually goes to Home today), title, mode; map slot (`DeferredMapSlot` → `RouteMap`: path variants as coloured lines, start/finish zones, wait markers / heat, selection); PB / Last / Attempts rows; `JourneySegmentBoards` (when `segments` and checkpoints exist); `JourneyStatisticsDashboard` (STATISTICS: overall / weekday / time-of-day views, trend sparkline, group cards open filtered history); wait view switch (recurring list vs heatmap); `JourneyDelayHeat` (DELAY HEATMAP: frequency / total waiting chips, legend, summary card, "VIEW RECURRING WAIT DETAILS"); `JourneyDelayHotspots` (RECURRING WAITS: order chips Worst total / Frequent, expand/collapse, cards with per-attempt links → opens attempt-detail with `returnTo:'journey'`); PATH VARIANTS cards (colour swatch, attempts, variant PB, typical) → `detail`; last 3 history cards; **HISTORY** (primary) and **CHECKPOINTS & SEGMENTS** (secondary). Loading shell + error when journey missing ("This journey is no longer available" → home). Hotspots hydrate only after the shell is ready.
**JourneySegmentBoards** (166 lines): SEGMENTS chips (Full route + each segment with counts), stale-results warning button → checkpoints, selected-board card (title, count/PB/median), weekday/time-of-day chips (All + groups), Ranked / Newest chips, entries (rank, PB/ties PB, source label, date, time) → `onOpenAttempt(attemptId, boardKey)`; empty message with recalculate hint. Renders nothing without a checkpoint config.
**JourneyStatisticsDashboard**, **JourneyWaitViewSwitch**, **JourneyDelayHeat**, **JourneyDelayHotspots**: as above, pure presentation of existing analyses.

**HistoryScreen** (167 lines): `← JOURNEY`, title, "Attempt history", `JourneyStatisticsDashboard` with group selection (selecting a group sets `groupFilter`; `Clear group`), **Chronological / Ranked** chips (`historyMode`), rows (stamp, `time · PB | Nth`, unavailability reason warning) → `onOpenHistoryAttempt`; empty text; PARTIAL RUNS section (never ranked) with provenance (`label`, `from <checkpoint>`, time, `recorded` for corrected). **HIDE/RESTORE for DNF is done on the attempt detail (`AttemptResultScreen` HIDE INCOMPLETE) and on Home INCOMPLETE; history rows themselves have no delete action.** `historyMode`/`groupFilter` live in AppRoot (`:283-284`), reset in `onOpenHistory`/`onOpenGroupAttempts`; returning from detail goes through `loadJourney` again (list scroll is not preserved today).

**CheckpointsScreen** (408 lines): `← JOURNEY`, locked-editing warning (`lockReason`), map (rings, checkpoints, start/finish, tap to place/move), legend, start/finish cards, checkpoint cards (name input, radius input, ▲ / ▼ reorder, MOVE ON MAP, DELETE → Alert), **ADD ON MAP**, **USE MY LOCATION**, validation issues, SEGMENTS THIS CREATES preview, impact warning / no-impact note, **SAVE CHECKPOINTS** (Alert confirm with impact warning), **DISCARD CHANGES**, `SegmentRecalculationPanel` (preview/confirm, RECALCULATE SEGMENTS, RESUME, CANCEL RECALCULATION, RETRY FAILED (n), CONFIRM / NOT NOW, interlock errors for open run and running history job). Competitive checkpoints only; distinct from path-variant checkpoints in `CourseEditorScreen`.

**RouteDetailScreen** (187 lines, path variant): `← JOURNEY`, name, mode, map, name `TextInput`, stats (Variant PB, Last, compatible attempts, Sum of Best, Distance, Checkpoints), error, **SAVE NAME**, **EDIT COURSE**, **ARCHIVE PATH VARIANT** (Alert), **DELETE PATH VARIANT** (Alert; only `kind==='explicit'`). **CourseEditorScreen** (333 lines): map editing of path-variant start/finish/checkpoints (ADD CHECKPOINT HERE / PLACE HERE / DISCARD TAP / CANCEL MOVE, marker cards, radius inputs, checkpoint name, DELETE CHECKPOINT, validation reason), **SAVE COURSE**, **CANCEL**; back = cancel.

**PlacesScreen** (149 lines): `← HOME`, active place cards (name, departure/arrival radii, open editor, **DELETE PERMANENTLY** → count-aware Alert `AppRoot:1848-1874`), collapsible ARCHIVED, `HistoryRecalculationPanel` (preview/confirm, RECALCULATE HISTORY, RESUME, CANCEL, RETRY FAILED, interlock with open run; offered prominently after a radius/centre change via `radiiJustChanged`), **+ NEW PLACE**. **PlaceEditorScreen** (177 lines): name input, map tap to set centre with departure/arrival rings + legend, Departure radius / Arrival radius inputs (independent, `parseZoneRadiusInput`), **USE CURRENT LOCATION**, **SAVE PLACE**, **ARCHIVE** (Alert; editing only), **DELETE PERMANENTLY**, **CANCEL**; save refused while a run is armed/active.
**SettingsScreen** (142 lines): `← HOME`, TRANSPORTATION MODE chips (`setActiveTransportationMode`, persisted), DATA: privacy warning, **Export backup** (Alert confirm `BACKUP_EXPORT_CONFIRM_*`), **Restore backup** (file picker → BACKUP PREVIEW card with counts, replace warning, **RESTORE_CONFIRM_LABEL**, Cancel), notice, error. Only shown when `backupService` exists. **There are no GPS/timing/tracking settings today; the "Tracking" group has nothing to hold except links (radii are per-place in the place editor).**
**RecordingScreen** (98 lines) / **ReviewScreen** (142 lines): path-variant recording. Recording: elapsed, GPS points, health warnings (first fix / stale age / lastWarning / lastError), **FINISH RECORDING**, **END AND REVIEW PARTIAL RECORDING** (only when stale/error), **Cancel**; back = cancel. Review: map, distance/recorded/GPS points, warnings, name input, mode chips, **SAVE ROUTE** (disabled until valid), **DISCARD**, back.

### 3.5 Dialogs / confirmations (all `Alert.alert`; keep exact copy sources)
Hide incomplete (`AppRoot:1028`); export backup (`:1251`); permanent place deletion (`:1857`, count-aware); archive place (`:2124`); checkpoint delete / save (`CheckpointsScreen:159, 188`); path-variant archive / delete (`RouteDetailScreen:46, 61`); start-correction confirm / revert (`StartCorrectionPanel:62, 73`). In-screen confirmations (not Alerts): restore-backup preview card, history-recalculation and segment-recalculation confirm cards.

### 3.6 Edge states catalogue (every one needs a design in its screen)
App: loading + startup stage; init-error with retry. Home: no places, no journeys, `canStartAttempt=false`, `canStartNewRecording=false`, pending/interrupted recording, incomplete/hidden incomplete, failed reconciliation, error. Armed: GPS waiting/poor/good, start zone locating/inside/outside, tiles unavailable, map paused in background, no saved places. Active: map passive/paused/fallback. Result: shell before analysis, pending debug, pending/error/unavailable path analytics, headline-only / no-comparison explanation, movement not displayable, waiting comparison unavailable, segments pending/stale/unconfigured/error, potential record config-changed/unavailable, correction offer/applied/unavailable/blocked, first run (no PB delta), PB, non-PB, DNS, DNF, cancelled, abandoned, hidden incomplete, share ineligible reasons (`ShareCardNotShareableReason`: not_completed, not_valid, not_competitive, analysis_pending, time_unavailable, correction_evidence_unavailable). Journey: loading shell, missing journey, no checkpoints, stale segments (needs recalculation), empty board, hotspots loading/error/empty, heat unavailable. History: empty, filtered empty, unavailable attempt reason, partial section. Settings: no backupService, restore preview, notice/error, running recalculation jobs.

### 3.7 Hardware back table (`system-back.ts:42-77`, wired `AppRoot:1915-1955`)
loading/init-error/home → not handled (OS default: exits). places/settings/journey/review → `leaveToHome`. place-editor → places. detail → journey (or home). recording → **cancel recording**. editor → cancel editor (back to detail). history → journey. attempt → **End & Inspect**. attempt-result → acknowledge (Done). attempt-detail → history (or journey when `returnTo==='journey'`). checkpoints → journey. `tests/system-back.test.ts` locks this; stage 1 changes it deliberately and updates the test with the same truthful semantics for every focused flow (armed/active/result back behaviour is preserved verbatim).

---

## 4. Old → new mapping

Stage column = owner stage (section 7). "Keep" = behaviour/copy identical; only the container changes.

| Old (file:line) | New destination | Stage | Notes |
|---|---|---|---|
| `home` screen shell (`HomeScreen`) | **Start tab** | 1 shell / 4 content | stage 1 hosts the unchanged `HomeScreen` content inside the shell; stage 4 restyles |
| START button `HomeScreen:98` | Start: dominant green START (`PrimaryButton size=large`) | 4 | same `onStartAttempt`, same disabled rule |
| Header `Start a journey` | `RED LIGHT RNG` kicker + "Ready to go?" + real readiness | 4 | readiness must come from existing signals (`canStartAttempt`, active place count, permission/GPS state already available). Do not add polling to Start |
| Mode line → Settings `:78` | Transportation-mode card on Start (persisted mode; change inline via chips or link to Settings) | 4 | same `setActiveTransportationMode` |
| `CheckpointStartPanel` | Start: "Competitive start" card (default Full route; Start at checkpoint where eligible) | 4 | keep suggestion, override, boards preview, START AT; ordinary START unchanged |
| JOURNEYS list `HomeScreen:122` | **Journeys tab** list | 1 (move) / 3 (restyle) | |
| Pending recording card `:85` | Start: attention card | 4 | opens `review` |
| INCOMPLETE / HIDDEN INCOMPLETE `:146-195` | Start: "Needs attention" section (compact) | 4 | keep HIDE/RESTORE + Alert, open → result |
| Failed reconciliation card `:197` | Start: attention card | 4 | keep RETRY |
| PLACES button `:218` | **Settings → Your world → Places** | 1 (link) / 5 | |
| SETTINGS button `:226` | Settings tab (root) | 1 | |
| RECORD PATH VARIANT `:234` | Journeys tab header action (global action; disabled rule `canStartNewRecording`) | 1 (keeps working from wherever Start still hosts it) / 3 | also keep reachable from journey Path variants section if it fits; must stay reachable after every stage |
| Last-attempt summary (new) | Start compact card | 4 | source: most recent result already derivable from `journeys`/`incomplete`/a thin selector over existing `getAttempt`/summary data. If no cheap source exists, show nothing (do not invent) |
| `attempt` armed UI `AttemptScreen` | **Armed screen** (focused, no tabs) | 4 | keep GPS readiness + start-zone rows (now as `StatusBadge`), interactive map, END & INSPECT, Cancel, lock note |
| `attempt` active UI | **Active screen** (focused) | 4 | origin → ?, started time, passive map, optional elapsed (AppState-gated), END & INSPECT, Cancel |
| 1 s attempt poll `AppRoot:618` | unchanged | 4 | do not change cadence/gating without proof (see 3.2) |
| `RecordingScreen` 1 s interval | gate on `AppState` (inactive/background → clear interval; resume → restart) | 4 | planning note; path-variant recording only |
| Result header/hero (`AttemptResultScreen:901-`) | **Result screen** hero | 2 | first viewport |
| `+/- vs PB`, vs previous, rank | Result hero secondary line / rank chip | 2 | same `journey` fields |
| PB badge | Result record treatment (restrained trophy glyph + text) | 2 | only `journey.isPb` |
| `ResultExplanationBlock` | Analysis: "Where time went" | 2 | |
| path-analytics pending/error/unavailable | Result: small independent status line + Analysis section | 2 | retry kept, never blocks Done |
| `StartCorrectionPanel` | Result: "Change competitive start" row (full completed eligible) / "Revert" (corrected); also on history detail | 2 | alerts + service calls unchanged |
| map pane, GhostDeltaChart | Analysis screen | 2 | interactions unchanged (`cameraGesturesEnabled=false` on the result map today: preserve, then re-evaluate in Analysis only if currently interactive elsewhere) |
| MOVEMENT, WAITING VS PB | Analysis | 2 | |
| SEGMENTS panel | Result (headline row for partial) + Analysis list | 2 | |
| `PotentialRecordPanel` | Result: distinct secondary card (partial/corrected) | 2 | |
| TRANSPORTATION MODE chips on result | Result secondary section ("Change mode") or Analysis overflow | 2 | `onChangeMode` unchanged; reassign semantics preserved |
| SPLITS / Sum of Best / GOLD | Analysis | 2 | |
| Started / Finished rows | Result secondary details | 2 | |
| PB / This run rows | Result hero comparison | 2 | |
| PLACE TIMING DEBUG + TRACE DEBUG | **Technical diagnostics screen** | 2 | all fields kept; entry from Analysis overflow; Settings → Advanced entry in stage 5 |
| `ShareCardPanel` + SHARE | Result sticky footer secondary (eligible only) | 2 | `canShareAttempt` unchanged; preview opens as today |
| HIDE / RESTORE INCOMPLETE | Result (DNS/DNF states) secondary action | 2 | |
| DONE / BACK | Result sticky footer primary | 2 | Done keeps `resultExitDestination` (journey dashboard for pooled attempts, else Start); history context uses real back |
| `attempt-detail` | Same Result screen in history context, BACK = proper back | 2 / 3 | `returnTo`, `segmentKey` preserved |
| `JourneyDetailScreen` | **Journey dashboard** | 3 | |
| Full route / segment selector | One prominent `SegmentedControl`/chips | 3 | drives hero PB, rank/median/count, history, leaderboard, charts consistently |
| PB / Last / Attempts rows | Dashboard hero stats for the selected board | 3 | full route: existing values; segment: board summary only |
| STATISTICS + weekday/time-of-day | Dashboard filters | 3 | |
| Top leaderboard preview (3 history cards) | Compact leaderboard preview + "See all" | 3 | rows from existing ranked rows; no new ranking |
| HISTORY button | Dashboard link / full History screen | 3 | full board only; hidden on a segment board (PR #86) |
| `HistoryScreen` | **History / Leaderboard** | 3 | keep modes, filters, partial section, nav to exact attempt |
| Wait view switch, DELAY HEATMAP, RECURRING WAITS | Dashboard "Route analytics" section | 3 | lazy/deferred hydration preserved |
| PATH VARIANTS cards → `RouteDetailScreen` | Dashboard "Route variants" | 3 | colours preserved |
| CHECKPOINTS & SEGMENTS → `CheckpointsScreen` | Dashboard "Checkpoints" action (+ Settings link not required) | 3 | |
| `CheckpointsScreen`, `SegmentRecalculationPanel` | unchanged content, new primitives | 3 | |
| `RouteDetailScreen`, `CourseEditorScreen` | restyle only | 3 | |
| Review/Recording | restyle only (focused, no tabs) | 3 (or 6) | recording keeps hardware-back = cancel |
| `PlacesScreen`, `PlaceEditorScreen` | Settings → Your world → Places | 5 | keep radii, archive/delete, recalc panel |
| `HistoryRecalculationPanel` | Settings → Data → Recalculate history (and still after radius change in Places) | 5 | job semantics untouched |
| Mode chips in `SettingsScreen` | Settings → Your world → Transportation mode | 5 | |
| Export / Restore backup + preview card | Settings → Data | 5 | |
| Developer tools / debug entry | Settings → App/Advanced → Technical diagnostics entry only if a global entry exists | 5 | there is no global developer-tools screen in the baseline; link only to the diagnostics of the last/selected attempt if feasible, otherwise do not add a placeholder |
| `loading`, `init-error` | restyle (no tabs) | 1 | keep TRY AGAIN |

### 4.1 Result state matrix (stage 2 contract)
| State | Hero | Secondary | Actions |
|---|---|---|---|
| Full, genuine PB | `formatElapsed(official)` + record treatment | `-Δ vs previous PB` (existing `deltaVsPbMs`/`deltaVsPreviousMs` semantics), `Rank r/N` | Done, Share, View analysis, Change competitive start (if eligible) |
| Full, not PB | official time | neutral `+Δ vs PB`, rank | same |
| Full, first run / unranked | official time | "First run" or "Unranked" text only; no PB delta | same |
| Full, analysis pending | official time from `officialTimeMs(attempt)` immediately | "Loading…" line | Done always enabled; Share absent until eligible |
| Full corrected | `correction.competitiveMs` / `competitiveElapsedMs(attempt)` (effective) | "Corrected start from X"; recorded full time in details (`correction.recordedMs`) | Revert to original start |
| Partial (checkpoint start) | `competitiveElapsedMs(attempt)` | `Partial run` label; segment PB/rank only from `AttemptSegmentsView.rows` (`pbStatus`, rank/eligibleCount); never full-route PB/rank | Share when eligible; potential-record card |
| Correction evidence unavailable | no time claim beyond existing text | existing "evidence unavailable" message | Revert still offered per service |
| DNS / DNF / cancelled / abandoned | status title (`incompleteAttemptLabel`) | `incompleteSubtitle` text; no rank/PB | Hide/Restore incomplete, Done; no Share |
| Stale segments | hero unaffected | `SEGMENTS_STALE_MESSAGE` badge | |

---

## 5. Mock elements NOT applicable (do not build; no backing data or out of scope)

- Fabricated routes, predicted destinations, progress bars toward a destination, ETA, "x% complete", live split deltas, checkpoint-passed buttons or any new checkpoint detector.
- Illustrative numbers from the issue (Work → Home 07:21, 24s faster, Rank 1/28, 06:42, best 7:07 / median 7:22 / PB 7:45): examples only. Real values come from existing outputs.
- Any chart, trend, comparison or heat visual without an existing data source; reusing a full-route trend on a segment board.
- "Confidence interval" wording for the potential-record estimate (explicitly forbidden).
- Notification feedback / shortcuts (#36, #37, #44), accounts, social/sharing beyond #84, cloud features, new ranking, new GPS/timing settings, a theme switcher, a "Tracking" settings group with sliders that have no backing setting.
- A global "developer tools" screen: none exists in the baseline; do not fabricate one.
- Last-attempt summary fields (PB delta / rank) when no existing cheap source provides them: omit rather than compute anew.
- Mock tab icons from ChatGPT images: glyphs here are text; no icon library was approved.
- Android "navigation bar colour/gesture" theming beyond what RN/Expo already do.

---

## 6. Wireframes (textual; `[ ]` = pressable, `{ }` = sticky footer, `(…)` = optional/conditional)

Common: 20dp gutters, 16dp vertical rhythm, every pressable >= 48dp, long names wrap to 2 lines then ellipsize with full accessibility label. Root screens show the tab bar; focused flows (armed, active, result, review, recording, editors) do not.

### 6.1 Start (root, tab bar visible)
```
RED LIGHT RNG
Ready to go?                       [●] GPS ready / Locating… / Permission needed (StatusBadge + text)
┌ Transportation mode ───────────┐
│ 🛴 Scooter                [Change] │   (persisted mode; Change = chips inline or → Settings)
└─────────────────────────────────┘
(┌ Competitive start ─────────────┐   only when checkpoints exist for the mode
 │ Full route (default)  |  Start at <checkpoint>  (suggested: …)
 │ Boards this run counts on: …
 │ [START AT <NAME>]
 └─────────────────────────────────┘)
          [        START        ]      PrimaryButton size=large, green, disabled when busy/!canStartAttempt
(Last attempt  Work → Home · 7:21 · PB / Rank 3 of 28 →)   only with real data
(Needs attention: Unsaved recording → · DID NOT FINISH [HIDE] · Retry failed attempt [RETRY])
(Hidden incomplete · n ▸)
[Start] [Journeys] [Settings]
```
States: no places → helper copy + link to Places; busy; `canStartAttempt=false` shows why (existing reason strings from `startAttempt`).

### 6.2 Armed (focused)
```
ARMED  (· CHECKPOINT START)
Waiting for start              | Waiting to leave <checkpoint>
[! ] GPS: Waiting / Poor / Good        (StatusBadge tones caution/caution/success)
[✓/✕/•] IN START ZONE — HOME / OUTSIDE START ZONE / LOCATING…
┌ interactive map (280dp): current position, saved places with departure ring, Recenter ┐
Put the phone away. Official timing starts after genuine departure from a saved place.
You can lock your phone and put it in your pocket.
{ [END & INSPECT]  [Cancel] }
```
### 6.3 Active (focused, DEC-002)
```
RUN ACTIVE (· CHECKPOINT START)
Home → ?
Started automatically at 08:42:13
  08:31  ← optional passive elapsed (presentation only, from canonical startedAtMs, AppState-gated, labelled "Elapsed"; never "Official time")
┌ passive map 170dp: no gestures/controls; unmounted when backgrounded ┐
Put the phone away…
{ [END & INSPECT]  [Cancel] }
```
### 6.4 Result (focused; first viewport = everything above the footer, no scroll)
```
✓ Completed                      (StatusBadge success)   [Full route | Partial run]
Work → Home                       effective route name (or "Checkpoint 1 → Home")
            07:21                 StatValue hero (official / effective competitive time)
  🏆 Personal best · 0:24 faster than previous PB      (record treatment only if genuine)
  Rank 1 of 28
(Potential full-route record  best 7:07 · typical 7:22 · actual PB 7:45  — hypothetical, not awarded)
(Change competitive start ›)   |   (Corrected from <checkpoint> · [Revert to original start])
(Analysis loading… / unavailable — never blocks)
[View analysis ›]
{ [DONE]  [Share] }               Done primary, Share secondary only when eligible
```
Non-competitive: status badge `✕ Did not finish` + one sentence + `[Hide incomplete]`, Done, no rank/PB. Secondary details (below fold, scroll): started/finished, recorded vs effective, change mode, segments list.
### 6.5 Analysis (pushed from Result or history detail; back returns there)
```
‹ Back        Analysis                         [⋯ Diagnostics]
Work → Home · 07:21 · PB (compact header)
[ map: reference/recorded path, waits, ghost point, segment highlight ]   (existing interactions)
[ ghost delta chart ]  (only when comparison exists)
WHERE TIME WENT   rows (selectable → highlight on map)
MOVEMENT          Moving / Waiting / stops list · uncertain · coverage
WAITING VS PB     rows
SEGMENTS          rows (selectable, highlight)
SPLITS            (path variant) with GOLD / Sum of Best
Each section: independent loading / error[Retry] / unavailable text.
```
### 6.6 Technical diagnostics (pushed from Analysis overflow / Settings advanced)
```
‹ Back   Technical diagnostics
PLACE TIMING DEBUG  (all existing rows)  + sample card [PREV][NEXT]
TRACE DEBUG         (all existing rows)  + sample card [PREV][NEXT]
Map with debug samples (existing) · "Copy/export" only if the baseline supports it (it does not today: none found)
```
### 6.7 Journeys list (root)
```
Journeys                              [Record path variant]
┌ Work → Home        🛴 Scooter ┐
│ PB 7:21 · 28 attempts · last 7:45          (last = existing `lastTimeMs`)
└────────────────────────────────┘
Empty: "No journeys yet. Complete a START to see history here."
[Start] [Journeys] [Settings]
```
Never merge pools of different mode/direction.
### 6.8 Journey dashboard (pushed; back → Journeys)
```
‹ Journeys    Work → Home · 🛴 Scooter
[ Full route | Seg A→B | Seg B→C … ]     one selector, drives everything below
PB 7:21   Rank/Median/Count of selected board  (stale/unavailable badge → [Recalculate])
[ map (journey map as today) ]
Filters: [All] [weekday…] [time-of-day…]
LEADERBOARD preview (top 3) … [See all history ›]
Route analytics: [Recurring | Heatmap] …lazy
Route variants: cards (colour swatch)  [Record path variant]
[Checkpoints & segments]
```
### 6.9 History / Leaderboard (pushed)
```
‹ Journey    Work → Home — History
[Chronological | Ranked]   filters (weekday / time-of-day, Clear)
row: 07:21 · Fri 8 Aug 08:42 · 🏆 PB / #3 / +0:12     → opens exact attempt (result, history context)
row: DID NOT FINISH · date                              (Unavailable reason line)
PARTIAL RUNS (not ranked): Partial · from <checkpoint> · 06:42 (recorded 7:45)
```
### 6.10 Settings (root)
```
Settings
YOUR WORLD     Places ›  (count)      Transportation mode: chips
TRACKING       (only items that exist: e.g. "Place radii are set per place" → Places ›)   [no sliders]
DATA           Recalculate history ›   Export backup   Restore backup (preview card)   notice/error
APP / ADVANCED Technical diagnostics (only if a real entry point exists), app/schema version if available today (none: omit)
[Start] [Journeys] [Settings]
```
Places and place editor are pushed screens (no tabs; keyboard-safe).

---

## 7. Stage plan, file ownership and serialization

AppRoot changes are **serialized**: only one stage edits `src/ui/AppRoot.tsx` / `src/ui/system-back.ts` at a time. Parallel workers may only edit disjoint screen files and must hand AppRoot wiring to the stage owner. Every stage ends with `npm run lint`, `typecheck`, `test`, `build` green and **no capability unreachable** (a feature may live temporarily in its old place until its owning stage moves it).

| Stage | Deliverable | Owns (may edit) | Must not edit |
|---|---|---|---|
| 0 | this spec, `theme.ts`, `primitives.tsx`, `styles.ts` token palette, `tests/ui-theme.test.ts` | those files | AppRoot, screens |
| 1 Navigation shell | root tab state (Start/Journeys/Settings), `BottomTabBar` wired, tab visibility rules (hidden in armed/active/result/review/recording/editors/pushed screens), back-stack model replacing hard-coded `setScreen` destinations where needed, hardware-back table update, recovery precedence preserved, `Screen` adoption for `loading`/`init-error`; Journeys tab = existing journey list moved from Home; Settings tab = existing SettingsScreen + Places link; Home keeps START etc. | `AppRoot.tsx`, `system-back.ts`, `tests/system-back.test.ts`, new `src/ui/navigation.ts` (pure model + tests), tab placeholders only if they host real content | screen internals other than the minimal props to host them |
| 2 Result / analysis / diagnostics | new `ResultScreen` (hero, sticky Done/Share), `AnalysisScreen`, `DiagnosticsScreen`; refactor of `AttemptResultScreen` into those by moving (not rewriting) existing blocks; presentation selectors in a new `src/ui/result-view.ts` (+tests: hero selection by state, share eligibility passthrough, correction→hero refresh, partial hero never original duration) | `AttemptResultScreen.tsx` (split), `StartCorrectionPanel`, `PotentialRecordPanel`, `ShareCardPanel`, `AttemptSegmentsPanel` presentation, new result/analysis/diagnostics files; minimal AppRoot wiring for 2 new screen kinds (serialized, coordinated) | domain/product/persistence |
| 3 Journeys/history | Journeys list cards, dashboard (selector, hero stats, leaderboard preview), `HistoryScreen`, route variants, route analytics sections, checkpoint editor restyle, Record path variant entry, `RouteDetail`/`CourseEditor`/`Review`/`Recording` restyle | `JourneyDetailScreen`, `JourneySegmentBoards`, `JourneyStatisticsDashboard`, `JourneyDelay*`, `JourneyWaitViewSwitch`, `HistoryScreen`, `CheckpointsScreen`, `SegmentRecalculationPanel`, `RouteDetailScreen`, `CourseEditorScreen`, `ReviewScreen`, new `src/ui/journey-view.ts`; AppRoot only for history filter/selection restoration | ranking, `route-workspace` |
| 4 Start / armed / active | Start composition, mode card, competitive start card, last-attempt summary (only with real source), attention cards, armed/active layout, optional passive elapsed (AppState-gated), `RecordingScreen` interval gating | `HomeScreen.tsx`, `CheckpointStartPanel.tsx`, `AttemptScreen.tsx`, `RecordingScreen.tsx`, `src/ui/elapsed.ts` (pure derive + AppState gate helper + tests); AppRoot only for props | `AttemptLiveMap` interactivity rules (DEC-002) except layout, tracking, 1 s attempt poll |
| 5 Settings | grouped Settings (Your world / Tracking / Data / App-Advanced), Places + editor + recalc panel placement, backup/restore, diagnostics entry only if real | `SettingsScreen.tsx`, `PlacesScreen.tsx`, `PlaceEditorScreen.tsx`, `HistoryRecalculationPanel.tsx`; AppRoot wiring | backup/recalculation services |
| 6 Polish & integration | large-font/small-screen pass, long names, contrast, touch targets, empty/error states, remove dead legacy styles/`primaryFillLegacy`, cross-screen QA checklist, final regression, perf comparison notes, docs (`USER_FLOW.md`, `ARCHITECTURE.md` UI notes; DEC addendum only if behaviour changed) | any UI file, docs | domain/persistence |

Parallelism: stages 3, 4 and 5 touch disjoint screen files and may run in parallel **after** stage 1 merges into the branch, provided AppRoot edits are applied one at a time by the lead (stage owner prepares prop contracts; lead merges). Stage 2 depends on stage 1's navigation model (back/stack for result ↔ analysis ↔ diagnostics).

Testing approach: the node runner cannot render RN. Put every decision in a pure module and test it (hero selection, tab visibility, back targets, elapsed derivation, filter/selection restoration, share eligibility passthrough). UI components stay thin. Visual QA needs an emulator/screenshot tooling; if unavailable, state the exact blocker (never equate source checks with visual QA).

---

## 8. Cross-cutting rules for every stage

1. Reuse `showAttemptResult`, `loadJourney` and the result-session gates; never start a second loader for the same data. No duplicated fetches, no extra timers, no eager heavy analytics on tab switch (hotspots only after journey shell ready; segments boards already lazy).
2. Done/Back/Cancel/End & Inspect are always actionable; loading/error sections are independent and never `disabled`-couple the footer.
3. Destructive actions keep their existing confirmation and copy (section 3.5).
4. Never show diagnostic values (raw samples, radii, end reasons, timing reconstruction) in the daily result; they move to Diagnostics intact.
5. Partial/corrected: hero = effective competitive time; recorded duration only as provenance; no full-route rank/PB; full distance never labelled as segment distance.
6. Status = glyph + text. Red only for failure. Green only for success/primary/genuine improvement.
7. Keep existing accessibility labels where tests or QA depend on them; add labels for new icon-only controls.
8. No new dependencies. If insets/gesture needs justify one, stop and escalate.
9. Preserve the original Android application ID and EAS signing; do not touch `app.json`, `eas.json`, workflows.
10. Do not claim physical Android or iOS validation.
11. Synthetic fixtures only.

## 9. Risks and open questions (for later stages / owner)

1. **Insets**: no safe-area library; the allowance approach is unverified under edge-to-edge (Expo SDK 57 / RN 0.86). Verify in stage 1; escalate before adding a dependency. `app.json` `userInterfaceStyle: "light"` conflicts with a dark-first look for system UI (status bar style is set in code to light content); changing app.json is out of this issue's allowed scope without an explicit decision.
2. **Done destination**: today Done on a pooled result lands on the journey dashboard (`resultExitDestination`), else home. In the new IA that means "Journeys tab → dashboard" for pooled attempts. Preserve; do not silently change to Start.
3. **Hardware back on armed/active** = End & Inspect and on recording = cancel (existing). Redesign must keep them; consider a guard UI only if the owner asks.
4. **Attempt poll coupling**: the 1 s `processActiveAttemptWithStartZoneStatus` effect both refreshes presentation and drives the finish transition while foreground. Gating or removing it is not a presentation change. The elapsed display must derive from `attempt.startedAtMs` and a gated local ticker, independent of this poll.
5. **No global developer-tools / copy-export diagnostics** exist today; the issue's "existing developer-tools entry" and "copying/exporting debug info if currently supported" resolve to: diagnostics reachable from the result/analysis only. Do not invent export.
6. **Last-attempt summary and Journeys-list "last result"/trend** need an existing cheap data source (`JourneyPoolSummary.lastTimeMs`, incomplete list, journeys). Verify `HomeSnapshot` before promising rank/delta on Start; omit otherwise.
7. **History scroll/filter restoration** is not preserved today (`loadJourney` on return); "where practical" needs state lifted or the history screen kept mounted: stage 3 decision, document the result.
8. **Result screen size**: `AttemptResultScreen` is 1268 lines with many local `useState`s keyed by attempt id; splitting must keep those keyed-by-attempt guards (selection, ghost, segment key, share, scroll lock) to avoid stale state across attempts.
9. **Share on partial/corrected** depends on `AttemptSegmentsView` being loaded (`analysis_pending` otherwise); the new sticky footer must hide/disable Share exactly per `shareCardEligibility`.
10. **Map weight**: RouteMap/AttemptLiveMap are expensive; keep `DeferredMapSlot`, mount maps only on screens that show them, and keep the active map unmounted in background (DEC-002).
11. **`CheckpointStartPanel` has no map** though USER_FLOW says it does (doc drift). Keep as is; fix the doc in stage 6 or leave a note.
12. The `statusDot` colours in `AttemptScreen` (`#7dcea0`, `#e0a458`, `#f07178`) are local literals not in the tokens; stage 4 replaces them with `StatusBadge`.

---

## 10. Stage 1 status (navigation shell) — implemented

- Pure model: `src/ui/navigation-shell.ts` (tab to root-screen map, `isTabBarVisible`, `resolveTabSelection`, `isFocusedFlow`); tests in `tests/navigation-shell.test.ts` and extended `tests/system-back.test.ts`.
- New screen kind `journeys` (Journeys tab root, `src/ui/JourneysScreen.tsx`): the journey list moved from Home unchanged, plus a RECORD PATH VARIANT action. Home (Start tab) keeps START, CheckpointStartPanel, pending/incomplete/failed-reconciliation cards and RECORD PATH VARIANT; its JOURNEYS list and PLACES/SETTINGS buttons were removed (mode line still opens Settings).
- Settings (tab root) gained a PLACES button (Places, radii, recalculation, place editor remain reachable); its back arrow was removed. Backup/restore and mode unchanged. Stage 5 regroups.
- `BottomTabBar` is rendered by AppRoot on `home`, `journeys`, `settings` only. All other kinds (loading, init-error, recording, review, armed/active attempt, results, attempt-detail, places, place-editor, journey, detail, editor, history, checkpoints) have no tab bar, so tab switches are impossible during armed/active. Tab bar is disabled while `busy`. Tab switches reuse `leaveToRoot` (the same cheap `refreshHome` snapshot Home back-navigation always ran); no GPS or analytics.
- Deliberate hardware-back deviations (contextual-parent model): `journeys` and `settings` roots go to Start (as `settings` did); `places` goes to Settings (was Home); `journey` goes to the Journeys tab (was Home); the journey "missing" fallback from the list goes to Journeys. Start still exits the app; focused-flow backs (attempt = End & Inspect, result = acknowledge, recording = cancel, review = Start) unchanged. Done (`resultExitDestination`), startup/resume precedence, the single START path are untouched.
- Insets: pre-existing screens keep their own 56px top padding; the tab bar uses stage-0 `useScreenInsets` bottom allowance. Edge-to-edge behaviour is still unverified on a device (risk 1).
- Risks for later stages: JourneyDetail/History kickers still say `← JOURNEYS`/their own labels, now accurate; `Screen` adoption for loading/init-error was not done (left as-is, no behaviour need). Stage 3 owns restyling JourneysScreen; stage 4 owns HomeScreen content (remove now-unused `onOpenSettings` mode-line only if replaced by a mode card).

---

## 11. Stage 2 status (result / analysis / diagnostics) — implemented

Files: `src/ui/result-presentation.ts` (pure selector, `tests/result-presentation.test.ts`), `src/ui/ResultFlow.tsx` (per-attempt owner of the shared segment load, share preview and highlighted segment; keyed by attempt id in AppRoot), `src/ui/ResultScreen.tsx` (hero + sticky Done/Share), `src/ui/AnalysisScreen.tsx` + `src/ui/AnalysisBlocks.tsx`, `src/ui/DiagnosticsScreen.tsx` + `src/ui/DiagnosticsPanels.tsx`. `AttemptResultScreen.tsx` was split (moved, not rewritten) and deleted. `StartCorrectionPanel`, `PotentialRecordPanel`, `AttemptSegmentsPanel` were restyled with the stage-0 primitives; `Screen` gained an optional `scrollEnabled` (the ghost-chart scrub lock). The selector is named `result-presentation.ts` (spec section 7 said `result-view.ts`); the section 7 table is superseded by this note.

- **Navigation.** `attempt-result` and `attempt-detail` gained an optional `view: 'analysis' | 'diagnostics'` on the same screen record instead of two new screen kinds. Every result-session gate that keys on the kind (`resultSurfaceKind`, hide/restore/mode/correction reloads, acknowledge, history detail return) is therefore untouched. `systemBackAction(kind, view)` pops diagnostics -> analysis -> result before the unchanged result semantics (just-finished: acknowledge; history detail: back to history/journey). Opening analysis/diagnostics is pure navigation (no load, no acknowledge). Result is a focused flow: no tab bar, as in stage 1.
- **Result first viewport.** Status badge, optional scope badge (`Partial run` / `Corrected start`; none for a plain full run), effective route name, large tabular hero time, record block (trophy only for a genuine full-route PB with a previous PB, or a canonical segment `new_pb`; neutral `+Δ vs PB`/rank otherwise; `First run on this journey`, `Unranked`, `Loading comparison…`, `Segment ranking unavailable`), potential-record card (partial/corrected), change-start / revert card, path-analytics status line, `View analysis`, then (below the fold) Hide/Restore incomplete, Details (PB, vs previous, started/finished, competitive start, provenance), transportation mode chips. Sticky footer: Share (only when `shareCardEligibility` allows) + Done (BACK in history), never disabled by analytics; Share is disabled only while `busy`, as before. The #84 share preview replaces the body when open and keeps the Done footer.
- **Hero rules.** Full: `journey.officialTimeMs ?? officialTimeMs(attempt)`. Checkpoint start: `competitiveElapsedMs(attempt)`. Corrected: `competitiveElapsedMs` only once the segment view confirms `correction.state === 'applied'`; while it loads the hero is a `—:—` placeholder with "Checking the corrected start…"; unavailable/failed shows no time (fail closed). The original full duration appears only in Details provenance. The segment row used for a partial/corrected record is the canonical `C:<start checkpoint>>F` row.
- **Analysis/diagnostics.** Analysis: map (recorded path, official start/finish, wait markers, ghost point, segment highlight; `cameraGesturesEnabled={false}` as before), ghost chart, WHERE TIME WENT, MOVEMENT, WAITING VS PB, segment times, splits/Sum of Best/GOLD, path-analytics loading/error+Retry/unavailable lines, `Diagnostics` button. Diagnostics: both debug panels with every field, PREV/NEXT, and the debug-sample map overlay.

### Stage 2 deviations and risks

1. **Debug sample overlay left the analysis map.** The debug sample circles and tap-to-select-nearest-sample moved to the Diagnostics map. On Analysis, a map tap now selects waits/comparison locations (previously, with a debug trace loaded, the nearest-sample branch always won and wait taps by map position were unreachable). Marker taps and list rows are unchanged.
2. **No debug-trace retry.** The baseline has retry only for path analytics; none was added for the debug trace (it would need a new workspace call). Analysis/Diagnostics show the existing error text in an independent error card without Retry. Segment times gained a local Retry (re-calls the same `loadAttemptSegments`).
3. **One segment fetch.** The segment view is loaded once by `ResultFlow` (derive-if-missing only on the just-finished result, as before) and shared by the hero, share eligibility and the Analysis list; `AttemptSegmentsPanel` no longer fetches. The Segments section stays silent while the first load is in flight (unchanged behaviour) and is only on Analysis.
4. **Selection state resets** when leaving Analysis (selected wait, ghost scrub); it is per Analysis visit. Shared state (segments, share, highlighted segment) persists across result/analysis/diagnostics.
5. **Completed-but-not-official full attempts** (validity `pending`/`unranked`, or without saved places) show an honest status (`Result pending` / `Not an official run`) with no time, as the old screen showed no time for them.
6. **Not verified:** rendered visual QA (no emulator/screenshot tooling in this environment), first-viewport fit on a small device with large fonts, safe-area behaviour, and the trophy glyph rendering on devices. Layout was reasoned from token sizes only. Physical Android/iOS QA is not claimed.
7. **Corrected start whose evidence is pending/unavailable (PR #86 review).** The measured recording is still a completed run, but it is on no board, so the status badge is a neutral `Recorded` (never the success `Completed`), the record block says `Competitive result pending` / `Competitive result unavailable`, provenance keeps the recorded full-run time and explains the run is on no board until the evidence is valid or the correction is reverted, and no board-membership, PB, rank or potential-record claim is shown. The correction panel (revert) stays reachable; Share stays ineligible (`correction_evidence_unavailable`). On recovery to valid the badge returns to `Completed` with the counted provenance. Checkpoint-start / corrected provenance also only says "counts on segment boards" when the canonical segment row is present.
8. **Result vs analysis separation (PR #86 review).** Path-analytics loading / error / Retry / unavailable states were removed from the primary result (and from the result selector); they live only on Analysis. The result keeps the hero, comparison/correction/segment loading states, the correction action, `View analysis`, Share and sticky Done/Back.

---

## 12. Stage 3 status (journeys / dashboard / history) — implemented

Files: `src/ui/journey-view.ts` (pure selectors, `tests/journey-view.test.ts`), `JourneysScreen.tsx`, `JourneyDetailScreen.tsx`, `JourneySegmentBoards.tsx` (now the segment data hook + selector + segment filters), `HistoryScreen.tsx`, `JourneyDelayHotspots.tsx` (Retry), `primitives.tsx` (`Screen` gained an optional `scrollRef`), `AppRoot.tsx` wiring. The selector module is `journey-view.ts` as planned in section 7.

- **Journeys list.** One `Card` per directional pool + mode (`journeyCardViews`): title, mode, PB (own pool only), `N attempts` (from `rankedAttemptCount`), `last <time> · <date>` from the existing `lastTimeMs`/`lastFinishedAtMs`. No trend is shown (no cheap truthful source). Pools are never merged.
- **Dashboard.** Order: header (back to Journeys), the single board selector (Full route + one chip per segment with results; hidden without competitive checkpoints), hero card, map (still `DeferredMapSlot`), segment filters (segment boards only), Leaderboard preview (top 3, `SEE ALL HISTORY ›` for the full route; `SHOW ALL n` in place for a segment because segment history has no separate screen), full-route statistics dashboard (full route only), Route analytics (wait switch, heat, recurring waits; journey-wide), Route variants (swatch cards), Record path variant, HISTORY, CHECKPOINTS & SEGMENTS. `selectBoardView` yields ONE `BoardView` that drives hero PB/median/count/last+rank, the leaderboard rows and whether the full-route statistics apply; a segment view never carries a full-route number and the full-route trend/statistics are not rendered for it (a caption says so). Review fix (PR #86): the map, Route analytics (wait switch, heat, recurring waits), Route variants, RECORD PATH VARIANT and the generic full-route HISTORY button are full-route scoped and are **not rendered** on a segment board; a caption plus an explicit SHOW FULL ROUTE button switches boards (no implicit navigation to the full-route History screen). Segment history is the in-place SHOW ALL n list with its weekday/time-of-day filters and Ranked/Newest order. The selected board, segment filter, order and expansion are remembered per journey in AppRoot (in memory) and restored when returning from an attempt detail; scroll offset is not restored.
- **Stale/unavailable.** The selector shows a caution card with the existing "runs have no segment times" count and a RECALCULATE SEGMENTS button that opens Checkpoints & segments (where `SegmentRecalculationPanel` lives: recalculation stays explicit and manual). A vanished segment falls back to Full route with a visible notice. A segment load failure shows an independent error card with Retry; the full-route dashboard is unaffected. Hotspot analysis failure gained a Retry (`retryJourneyHotspots` bumps a key in the existing deferred effect).
- **History.** Result-first rows (time, date/time, PB/rank badge, delta vs PB for ranked non-PB rows only), Chronological/Ranked `SegmentedControl`, the existing weekday/time-of-day statistics dashboard behind a collapsible "Weekday and time-of-day filters" row (open when a group filter is active), Clear group, DNF/unavailable rows with reason and no fabricated time/rank, PARTIAL RUNS section unchanged in content. Ordering is the caller's pre-sorted lists (#80 canonical ranked order); `visibleHistoryRows` only selects and filters.
- **State restoration (risk 7 decision).** History mode and group filter were already AppRoot state and are not reset on the way back from an attempt (tested). The selected dashboard board is now AppRoot state keyed by journey pool, reset only when a journey is opened from the list, so a round trip to an attempt keeps it. Scroll position, segment group/sort and the heat/hotspot view are NOT restored (they would need new persistence or keeping screens mounted).

### Stage 3 deviations and risks

1. `RouteDetailScreen`, `CourseEditorScreen`, `ReviewScreen`, `CheckpointsScreen` and `SegmentRecalculationPanel` are reachable and unchanged in behaviour but were not restyled with the primitives (they are map/editor-heavy and already use the token palette through `styles.ts`); a polish pass in stage 6 should do it. The distinction between competitive checkpoints (Checkpoints & segments button) and analytics path variants (Route variants cards) is preserved and labelled separately.
2. `JourneyDelayHeat`, `JourneyDelayHotspots`, `JourneyWaitViewSwitch`, `JourneyStatisticsDashboard` keep their legacy-style internals (the hotspot scroll-to-card math depends on their layout); only a Retry was added.
3. `JourneyDetailScreen` prop `history` was replaced by `rankedHistory`; the old "last three attempts" cards are replaced by the leaderboard preview. The hardware-back table is unchanged.
4. The segment-board request effect previously re-ran on every parent render (new `pool` object each render); the pool is now memoised by ids, which is a behaviour-neutral fix needed because the state moved into the parent.
5. Source-grep tests were retargeted, keeping intent: `tests/competitive-segments-ui.test.ts` (selection default, no-checkpoints renders nothing, ranked/provenance/open-original-attempt now in `journey-view`/`JourneyDetailScreen`), `tests/journey-path-variant-map.test.ts` (title/PB markers), `tests/journey-statistics.test.ts` (Route variants heading).
6. Not verified: any rendered layout (no emulator/screenshot tooling), long-name wrapping and large-font behaviour of the new cards and chip rows, map interactions on device, and that the chip row wraps acceptably with many segments. Physical Android/iOS QA is not claimed.

---

## 13. Stage 4 status (Start / armed / active / recording) — implemented

Files: `src/ui/start-presentation.ts` (pure: `startReadiness`, `lastAttemptSummary`), `src/ui/elapsed.ts` (pure: `activeElapsedMs`, `isForegroundAppState`, `createForegroundTicker`), `src/ui/use-foreground-now.ts` (thin hook over AppState), `HomeScreen.tsx`, `CheckpointStartPanel.tsx`, `AttemptScreen.tsx`, `RecordingScreen.tsx`, `AppRoot.tsx` (props and two callbacks only), `tests/elapsed-and-start.test.ts`; `tests/navigation-shell.test.ts` and `tests/competitive-segments-ui.test.ts` were retargeted (see deviations 1 and 2).

- **Start.** Header `RED LIGHT RNG` / `Ready to go?`, readiness badge (glyph + text), Transportation mode card (current mode plus inline chips using the same `setActiveTransportationMode` persistence as Settings; the old mode line that opened Settings is gone), the single large green START (`PrimaryButton size="large"`), compact last-attempt card (opens the existing result via `showAttemptResult`), then the optional Competitive start card (`CheckpointStartPanel`, still renders nothing without checkpoints, keeps proximity suggestion, manual override, map and board preview; START AT is a secondary button), then pending recording / INCOMPLETE / hidden / failed-reconciliation cards and the error line.
- **Readiness is not live GPS.** Start has no pre-START location watcher (a second tracking session is out of scope and an existing test forbids it), so the badge reports whether START can run: ready, no saved place, unsaved recording / other session open. No claim of "GPS ready" is made on Start; GPS state appears once armed.
- **Last attempt (PR #86 review rework).** `RouteWorkspace.loadLatestResult()` (read-only, async after Home renders, never awaited by START) selects the most recently finished completed valid attempt, full OR partial/corrected (`selectLatestResultAttempt`, `src/product/latest-result.ts`), and `lastResultCard` (`start-presentation.ts`) presents it. A full run keeps the pool's `First run` / `Personal best` / `+m:ss vs PB`. A partial or corrected run shows the effective segment duration (`competitiveElapsedMs`) under its route (`Checkpoint 1 → Home`) with a `PARTIAL` / `CORRECTED START` label and never a full-route PB or rank. Correction evidence is verified read-only (`CompetitiveSegmentsService.verifyAttemptStartCorrection`); when unavailable the card shows the recorded time captioned `Recorded time` plus `Correction evidence unavailable`, no comparison. While loading or when empty no card is shown (so an older full run never flashes as the last attempt); if the load fails the card falls back to the ranked full-route summary under the explicit heading `Last full-route result`. Tapping opens that exact attempt (`openLastAttempt`). Rank is still omitted.
- **Checkpoint start entry (PR #86 review rework).** `CheckpointStartPanel` renders as a compact collapsed row (`Start at checkpoint`, current suggestion or `Optional · Origin → Destination`) directly under START and above the last-result card; the chooser, map and board preview mount only after a deliberate tap (`▴ Hide` collapses). Still renders nothing without checkpoints, still one START and exactly one partial arming call (`onStartAtCheckpoint`).
- **RECORD PATH VARIANT** was removed from Start (duplicate). It remains on the Journeys tab and on the journey dashboard (Route variants).
- **Armed.** Badge `Waiting for departure`, plain GPS badge (`Waiting for GPS` / `GPS signal weak` / `GPS good`) and start-zone badge, interactive map (unchanged `AttemptLiveMap`), copy unchanged. The accuracy figure and distance moved to a collapsed `GPS DETAILS` row. END & INSPECT / Cancel are a sticky footer outside the map.
- **Active.** Badge `Run active`, `origin → ?`, `Started automatically at`, a hero `Elapsed` StatValue (`now - startedAtMs`, only while `lifecycle === 'active'`; labelled as a running clock, "official time is set when the run finishes"), passive map unchanged (`liveMapInteractivity('active')`, unmounted when not foreground via existing `resolveLiveMapDisplay`).
- **Ticker.** `ElapsedDisplay` owns `useForegroundNow()` (`createForegroundTicker`): interval only while `AppState` is `active`, cleared on background/inactive, immediate corrective tick on resume. Only that node re-renders. The AppRoot 1 s `processActiveAttemptWithStartZoneStatus` poll is untouched and a source test asserts it contains no AppState/ticker reference (risk 4 / 3).
- **Recording.** Same hook replaces the ungated 1 s `setInterval`; recording behaviour unchanged. Restyled; the `N GPS points` counter moved under a collapsed `DETAILS` row; Finish/Partial/Cancel are a sticky footer.
- **Back.** `system-back.ts`, the hardware-back table and AppRoot back wiring are unchanged (armed/active = End & Inspect, recording = cancel).

### Stage 4 deviations and risks

1. `HomeScreen` START markup changed from `<Text>START</Text>` to `PrimaryButton label="START"`; the two source-grep tests that matched the old markup now match `label="START"` (count still exactly 1, no `>START<`).
2. Test `navigation-shell` previously required `onRecordPathVariant` in `HomeScreen`; it now asserts it is absent there and present on `JourneysScreen`.
3. Order differs from the wireframe: START sits above the Competitive start card so the dominant action is not pushed below the (map-bearing) panel; the panel text already says "Full route uses the normal START above".
4. The live map caption (`Current position · ±N m` / last-known age) is part of `AttemptLiveMap` and still shows on the map; hiding it needs a map-component change that DEC-002 asks to keep to layout only.
5. The armed GPS badge is plain-language; the exact `GPS GOOD · ±N m` label is in GPS DETAILS and in the accessibility label.
6. HIDE/RESTORE on incomplete cards are secondary buttons (red is reserved for failure); the confirmation dialogs are unchanged.
7. Not verified: rendered layout (no emulator), START above the fold on small displays with large fonts, sticky-footer behaviour with the keyboard/edge-to-edge insets, background/lock behaviour of the ticker on a device. Physical Android/iOS QA is not claimed.

## 14. Stage 5 status (settings regrouping and diagnostics entry) — implemented

- Settings root is grouped as **Your world** (Places row with active-place count, Transportation mode chips) and **Data** (Recalculate history panel, Backup export/restore with the unchanged replace-confirmation preview card). Group model: `src/ui/settings-groups.ts` (tested: every pre-existing entry present, no tracking/advanced placeholders).
- `PlacesScreen`, `PlaceEditorScreen`, `HistoryRecalculationPanel` and the backup/restore UI are restyled with `theme.ts` + `primitives.tsx`. Copy, validation, independent departure/arrival radii, archive/delete confirmations (AppRoot), job interlocks, progress, cancel, resume and retry are unchanged. Hardware back unchanged (editor -> Places -> Settings -> Start); `system-back.ts` untouched.
- Checkpoint config stays on the journey dashboard (stage 3).

### Stage 5 deviations and risks

- **Tracking group omitted** and **App/Advanced omitted**: no GPS/timing settings, app-info screen or global diagnostics target exists in the baseline (risk #7). Per-attempt Diagnostics remains reachable from Analysis only; no global one was invented. Revisit only with a real feature.
- **Recalculation panel moved from Places to Settings > Data** (single instance, matching wireframe 6.10). `radiiJustChanged` still nudges: Places shows a caution card ("Open recalculation in Settings", back-to-Settings navigation) and the panel in Settings shows the radii-changed copy. Risk: the running-job status is no longer visible on Places itself; place-edit interlocks are enforced by AppRoot/services as before.
- Settings no longer has a separate PLACES section label; Places is a row. Not verified on device (layout, keyboard-safe editor with sticky footer, insets).


---

## 15. Stage 6 status (polish + integration) — implemented

Presentation only. No change to tracking, timing, ranking, segment derivation, correction overlay, persistence, schema, backup format, permissions, `app.json`/app ID/signing, or dependencies.

**A. Stage-2 review findings.**
1. `result-presentation.ts`: a completed effective partial (checkpoint start or corrected full) whose `validity` is not `valid` is now `mode: 'incomplete'` with `Result pending` / `Not an official run`, no hero, no record, no potential-record panel, no share (same honest state as a non-competitive full run). A valid partial is unchanged.
2. Never-loading states: the selector takes `segmentsAbsent` (no segment service) and `journeySettled` (the headline load is no longer pending but no journey arrived). `ResultFlow` passes `!segments` and `!pathAnalyticsPending`. Full run: `Loading comparison…` while pending, `Comparison unavailable` once settled without a journey. Partial: no segment source shows no record line (time kept); corrected without a source fails closed (`Correction evidence unavailable`) instead of `Checking the corrected start…` forever. Default (flags omitted) keeps the previous pending behaviour.
3. Returning from Analysis: `ResultFlow` keeps `ResultScreen` mounted (`display: none`, a11y-hidden) under Analysis/Diagnostics, so the correction and potential-record panels do not refetch and the result scroll position is kept. The result screen now has an independent `Retry` for a failed segment load (partial/corrected only, because the hero depends on it) using the same reload key as the Analysis retry. Analysis selection state (selected wait, ghost scrub) still resets per Analysis visit (unchanged).
4. `Screen` gained `header` (sticky, carries the top inset) and `tabBarBelow`. Analysis, Diagnostics and History use the sticky header so Back never scrolls away. `JourneyDetailScreen` was not changed (its hotspot scroll-to-card offsets are measured inside the scroll content).

**B. Last-attempt card.** `showAttemptResult` is not side-effect free for this use: opened as `attempt-result` it passes `deriveSegmentsIfMissing`, DONE and hardware back acknowledge it, and Done exits to the journey dashboard. `openLastAttempt` therefore opens `attempt-detail` with a new `returnTo: 'home'` (pool taken from the attempt's own places and mode): BACK label, no acknowledgement, no segment derivation, Back and hardware back return to Start (`leaveToRoot('home')`, fresh snapshot). Hiding an incomplete attempt from that detail returns to Start instead of a history it never opened. Mode change and start correction re-present the attempt with the same `returnTo`.

**C. Legacy screens restyled with the primitives, no behaviour change:** `CheckpointsScreen`, `SegmentRecalculationPanel`, `RouteDetailScreen`, `CourseEditorScreen` (fixed map/controls layout kept, Save/Cancel moved to a sticky footer), `ReviewScreen` (Save/Discard sticky footer), the `loading` / `init-error` / journey-loading shells in `AppRoot`, plus `JourneyWaitViewSwitch` (now `SegmentedControl`), the chips of `JourneyDelayHeat` / `JourneyDelayHotspots` / `JourneyStatisticsDashboard` (now `Chip`), and the share panel / diagnostics PREV-NEXT buttons. Added `TextField` primitive. `GhostDeltaChart` is unchanged (geometry/gesture code; its colours are chart marks). Hotspot card layout and `onLayout` scroll math are untouched. Removed `primaryFillLegacy` and every unused legacy `styles.ts` entry (about 50). `StatusBar style="light"` was already set in JS in `AppRoot`; `app.json` is untouched.

**D. Integration.** Tab roots (Start, Journeys, Settings) use `Screen tabBarBelow` so the bottom allowance is not doubled with the tab bar. `confirmRestore` re-reads the places after the restore so the Settings place count is current. Restyled legacy screens use the shared top inset instead of the hard-coded 56 px. Touch targets: link-style controls on the dashboard and hotspot list, wait/explanation rows now have a 48 dp minimum. Long names wrap (rows and headers) or clamp to two lines (cards, result route name) and sit beside, not over, actions.

**E.** `docs/product/USER_FLOW.md` (navigation map, Start, result, history) and the UI item in `docs/product/ARCHITECTURE.md` describe the new screens. Doc drift noted in risk 11 is fixed: the Competitive start card has no map.

**F. Tests.** `tests/result-presentation.test.ts` (non-valid partial/corrected, loading vs unavailable), new `tests/stage6-integration.test.ts` (last-attempt routing and back, mounted result and segment retry, sticky headers, tab padding, StatusBar, restore refresh, legacy removal). Existing coverage reused: board selection (`journey-view.test.ts`), correction → hero refresh (`result-presentation.test.ts`, `result-screens.test.ts`), share eligibility (`share-card.test.ts`, presentation share field), nav/back (`system-back.test.ts`, `navigation-shell.test.ts`). Source-grep tests retargeted (kept intent): `attempt-result-map.test.ts`, `result-screens.test.ts`, `system-back.test.ts` (`<Screen … header={`, `ScreenHeader onBack`), `ui-theme.test.ts` (legacy fill assertion removed with the token).

### 15.1 Final old → new feature-parity checklist

Evidence is source or unit-test level. Rendered/device behaviour is not claimed (see 15.2).

| Old capability | New home | Evidence |
|---|---|---|
| START (single path), disabled rules | Start tab, `PrimaryButton size="large"` | `HomeScreen.tsx`; `tests/navigation-shell.test.ts`, `tests/elapsed-and-start.test.ts` (exactly one START) |
| Mode selection | Start mode card and Settings chips (same persistence) | `HomeScreen.tsx`, `SettingsScreen.tsx`, `settings-groups.test.ts` |
| Competitive start / START AT / suggestion | Start "Competitive start" card | `CheckpointStartPanel.tsx`, `competitive-segments-ui.test.ts` |
| Pending recording / incomplete / hidden / failed reconciliation | Start attention cards (HIDE/RESTORE + Alert kept) | `HomeScreen.tsx`, `incomplete-hide.test.ts` |
| Journey list | Journeys tab | `JourneysScreen.tsx`, `journey-view.test.ts` |
| RECORD PATH VARIANT | Journeys tab and dashboard Route variants | `navigation-shell.test.ts` |
| Places, place editor, radii | Settings > Places | `PlacesScreen.tsx`, `PlaceEditorScreen.tsx`, `place-radii-product.test.ts` |
| Recalculate history | Settings > Data | `HistoryRecalculationPanel.tsx`, `history-recalculation.test.ts` |
| Backup export / restore | Settings > Data (+ place-count refresh) | `SettingsScreen.tsx`, `stage6-integration.test.ts` |
| Armed screen (GPS/zone status, map, End & Inspect, Cancel) | `AttemptScreen` armed, sticky footer | `AttemptScreen.tsx`, `system-back.test.ts` |
| Active screen (DEC-002 passive map, elapsed) | `AttemptScreen` active + foreground ticker | `elapsed-and-start.test.ts`, `attempt-live-map.test.ts` |
| Recording / Review | restyled, Save/Discard sticky | `RecordingScreen.tsx`, `ReviewScreen.tsx`, `system-back.test.ts` |
| Result time, PB/rank/delta, partial/corrected hero | `ResultScreen` | `result-presentation.test.ts` |
| Non-valid partial, DNF/DNS, pending states | honest status, no time | `result-presentation.test.ts` (stage 6 block) |
| Change / revert competitive start | `StartCorrectionPanel` on result and detail | `start-correction-ui.test.ts`, `result-screens.test.ts` |
| Potential full-route record | `PotentialRecordPanel` | `potential-record.test.ts` |
| Share (#84) | sticky Share when eligible | `share-card.test.ts`, `result-screens.test.ts` |
| Hide / Restore incomplete | result secondary actions | `incomplete-hide.test.ts` |
| Mode change on a result | result chips | `result-screens.test.ts` |
| Segment times, splits, GOLD, Sum of Best | Analysis | `AnalysisScreen.tsx`, `result-screens.test.ts` |
| Map, ghost chart, movement, waiting | Analysis | `attempt-result-map.test.ts` |
| Debug panels and trace samples | Technical diagnostics | `DiagnosticsScreen.tsx`, `result-screens.test.ts` |
| Done / Back, hardware back | footer; `system-back.ts` | `system-back.test.ts`, `stage6-integration.test.ts` |
| Journey dashboard board selector, hero, leaderboard preview | `JourneyDetailScreen` | `journey-view.test.ts` |
| History modes, filters, partial runs, open exact attempt | `HistoryScreen` | `journey-ranked-history.test.ts`, `journey-view.test.ts` |
| Route analytics (wait switch, heat, recurring waits, variants) | dashboard sections | `journey-wait-view.test.ts`, `delay-hotspots-workspace.test.ts`, `journey-path-variant-map.test.ts` |
| Checkpoints & segments editor, Recalculate segments | `CheckpointsScreen`, `SegmentRecalculationPanel` | `competitive-segments-ui.test.ts` |
| Path variant detail, course editor | `RouteDetailScreen`, `CourseEditorScreen` | `course-editor-map.test.ts`, `system-back.test.ts` |
| Recent result opens details | Start last-result card (full or partial/corrected) -> exact attempt detail, Back to Start | `stage6-integration.test.ts`, `last-result-and-insets.test.ts` |

N/A items (no backing data or feature, see section 5): Tracking and App/Advanced settings groups (no such settings exist), a global developer-tools screen, last-attempt rank on Start, a journeys-list trend, live GPS readiness on Start, predicted routes/ETA/live splits, notification and shortcut features (#36, #37, #44). Debug-trace retry, scroll/segment-sort restoration on return from detail, and a `GhostDeltaChart` restyle are not done (section 15.2).

### 15.2 Stage 6 deviations, risks and unverified criteria

1. **No rendered QA.** There is no emulator or screenshot tooling here. First-viewport fit on small displays and large fonts, edge-to-edge insets (now `StatusBar.currentHeight` top plus a re-evaluated screen-minus-window bottom measurement with a 24 dp floor, section 2.3; still unverified on a device, risk 1), keyboard behaviour, sticky header/footer behaviour, the `display: none` result under Analysis, and trophy glyph rendering are unverified. Physical Android/iOS QA is not claimed; Expo bundles do not cover iOS.
2. **Result kept mounted** adds a hidden view tree while Analysis is open (no map there, so light); scroll retention on Android under `display: none` is expected but unverified.
3. **Course editor on small screens:** the header, caption, map (min 200 dp), status and controls (max 320 dp) share a non-scrolling column; very small displays may squeeze the map. The Save/Cancel footer is new (moved from the end of the controls list).
4. **Stale place count** could not be reproduced from code (`refreshHome` already reloads places); the explicit re-read is defensive.
5. **Last-attempt detail** uses the pool derived from the attempt's own places and mode; an attempt without both places shows "no longer available" (cannot occur for the ranked results the card lists).
6. `tests/` still contain source-grep checks for structure; none exercises rendering.
7. Not done by design: `GhostDeltaChart`/`JourneyDelayHotspots` card layouts untouched; `JourneyDetailScreen` header is not sticky.
