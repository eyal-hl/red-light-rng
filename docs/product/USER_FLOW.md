# User Flow

This document describes the intended product journey and run lifecycle. It is deliberately more behavioral than visual; screen design can evolve without changing these invariants.

## Navigation map (Red Light RNG 2.0)

Three root destinations share a bottom tab bar: **Start**, **Journeys**, **Settings**. Deeper screens use a contextual back (top-left `‹ Back`, and Android hardware back). The tab bar is hidden in focused flows (recording, armed/active, result, analysis, diagnostics, history detail, editors) so a tab switch can never interrupt a run; the interrupted-run and pending-result recovery routes are unchanged.

```text
Start (root)  -> armed -> active -> result -> analysis -> technical diagnostics
              -> last-attempt card -> attempt detail (back returns to Start)
              -> path-variant review (after recording)
Journeys (root) -> journey dashboard -> history / leaderboard -> attempt detail -> analysis -> diagnostics
                                     -> checkpoints & segments (editor + recalculate segments)
                                     -> route variant detail -> course editor
Settings (root) -> Places -> place editor
                -> Recalculate history, Backup export / restore, transportation mode
```

Hardware back: Start exits the app; Journeys and Settings go to Start; Places goes to Settings; a journey goes to Journeys; history goes to its journey; attempt detail goes back to where it was opened (history, journey dashboard or Start); analysis goes to the result and diagnostics to analysis; a just-finished result is acknowledged (Done), armed/active is End & Inspect, and recording is cancel. Done on a pooled just-finished result lands on that journey's dashboard.

## Saved places

The user configures named places once from a Places surface: create from current location or the map, name them, adjust center and the separate departure and arrival radii (the editor previews both rings and explains that the clock starts on the outward departure crossing and stops on the inward arrival crossing; a radius change is refused while a run is armed or active), rename, archive, and permanently delete (including associated run history).

Creating or editing places is not part of START.

**Recalculate history (manual).** After saving a changed radius, and any time later from Settings > Data, the user can choose **Recalculate history**. A confirmation first explains that previous official times, PBs, rankings, segments and statistics may change, that runs without sufficient GPS cannot be updated, and that results use the current radii (no historical snapshot exists), and shows how many runs will be recalculated and how many were skipped up front. Only after the explicit confirmation does a resumable job re-time completed runs from their saved GPS, showing processed / updated / unchanged / skipped / error counts. While it runs, Place centre/radius edits are locked (cancel the job to edit); it pauses while a run is armed or active and continues afterwards; after an app restart it is offered with a Resume button. Results are published in one step and the final summary shows how many runs were updated versus skipped (kept at their original times). Nothing is rewritten automatically on save, upgrade, restore or browsing.

## Optional path-variant recording

The user may still record a GPS path and save it as a named path variant (formerly a competitive route). That geometry can later supply splits and ghost analysis for compatible journeys. It is not required before START, and it is not selected in the live flow.

Checkpoints may be added to a path variant immediately or later. Historical compatible attempts are reprocessed against the new layout, re-anchored to each attempt's journey timing window.

## Starting an attempt

The **Start** tab shows `Ready to go?` with a readiness badge, the transportation mode card, one large green **START**, a compact last-result card (time, journey, `First run` / `Personal best` / `+m:ss vs PB`; tapping it opens that attempt's details with Back returning to Start), and the optional **Competitive start** card. Journey pools with history live on the **Journeys** tab.

```text
Ready to go?   [Ready to start]
Transportation mode: Walk   (chips)
[ START ]
Last result: Work → Home 7:21 · Personal best
```

There is no pre-run route picker or destination picker on START. The mode card only switches the persisted active mode (the same setting as Settings); an ordinary trip needs no other choice. Start has no live GPS watcher; the readiness badge reports whether START can run (saved places present, no other session open) and GPS status appears once armed.

Tapping **START** does not start official timing.

The user should then be able to put the phone in their pocket and leave it there.

## Armed / waiting-for-start state

While armed, the app observes location and evaluates active saved places.

```text
IN START ZONE — HOME
```

or

```text
OUTSIDE START ZONE
```

The armed screen also shows a map of the current position and all effective saved places, each with its name and its configured departure radius (its arrival radius once the run is active), with a one-line legend naming which radius the rings show. The user may pan, zoom and recenter; the camera is fitted once (current position plus up to 3 nearest places within 3 km) and is never forced back after the user moves it. The position marker is solid only when the fix is at most 15 seconds old and its reported accuracy passes the engine's 45 m gate; an unreported accuracy is accepted, as the engine accepts it, and the caption then says `accuracy unknown`; a poorer or older fix is shown as a muted last-known position with its accuracy and age, and with no fix the map says it is waiting. A place is highlighted as in-zone only when the start-zone status above is `IN START ZONE`, never while it is `LOCATING…`. Missing GPS, denied permission, no saved places, or unavailable map tiles never block Cancel, End & Inspect or recording.

Overlapping places pick the nearest center, then the lowest stable place id. The candidate is re-evaluated on every accepted sample until a qualifying departure pins the origin.

Start detection is path-free:

- accepted samples must pass the 45 m accuracy gate;
- official `startedAtMs` is the interpolated outward radius crossing;
- confirmation requires at least 4 accepted samples after that crossing and radial distance of `origin_departure_radius + 18 m`;
- returning inside the origin departure radius resets the candidate;
- there is no maximum confirmation-time or speed requirement, so walking qualifies.

GPS drift alone should not begin an attempt. Time spent locking a door near Home should not count merely because START was pressed. Detection may confirm the start after the physical event; official `started_at` is reconstructed from recorded samples.

If no qualifying departure occurs within 30 minutes of START, the attempt ends as `DID NOT START` with telemetry preserved for inspect.

## Active run

The active-run UI should be intentionally unimportant.

A minimal state is enough:

```text
RUN ACTIVE
Home → ?
Started automatically at 08:42:13

[ END & INSPECT ]  [ Cancel ]
```

No destination is predicted. Do not make the run depend on a live timer, split deltas, checkpoint buttons, a visible map, or a manual stop.

The active screen may additionally show an optional, passive, non-interactive, non-required glance map of the current position and saved places (no gestures, no controls, not a reason to handle the phone while moving). It is unmounted while the app is backgrounded or the screen is locked and remounts from the persisted state on resume; the phone-in-pocket flow is unchanged.

The app records location in the background. Path divergence must not fail the attempt as the wrong route.

An active attempt that lasts 2 hours from official start, or that returns to the origin and stays inside it for 30 seconds (inside meaning within the origin's arrival radius) after previously reaching `max(50 m, 2 × max(origin_departure_radius, origin_arrival_radius))`, ends as `DID NOT FINISH`.

## Finish

The attempt ends automatically when the first other saved place that has been seen at least `destination_arrival_radius + 10 m` outside is then crossed inbound and confirmed (3 inside samples spanning at least 2 seconds).

The origin is never a competitive destination.

The official finish corresponds to entering that place, not to parking, walking into a building, taking the phone out, or pressing stop.

After finish, background recording can stop once enough post-finish context exists to finalize the result safely.

## Post-run result

Performance first, analysis second, diagnostics third. The **result** screen is the main reward surface; its first viewport (no scrolling) carries the status badge, the effective competitive route name, the large official/effective time, the record state (trophy only for a genuine PB, otherwise a neutral `+Δ vs PB`, rank, `First run` or `Unranked`), and for checkpoint-start / corrected runs a `Partial run` / `Corrected start` label. A sticky footer holds **Done** (or **Back** in history context) and **Share** (only when the existing #84 eligibility allows; map default off, offline PNG). **View analysis** is a separate action; the analysis screen has a sticky header with Back and a **Diagnostics** entry for the technical screen. Done and Back never wait for any analytics load. The headline is always the journey official time and journey-pool PB, never a separate path-variant clock. For a completed checkpoint-start or corrected run that is not a valid result (pending / unranked) the screen shows an honest status with no time.

```text
HOME → WORK
12:57
+0:15 vs PB
4th fastest of 31 attempts
```

If a compatible path variant exists, splits/Gold/Sum of Best/ghost may appear, re-anchored so displayed split durations sum to 12:57.

If the path does not match a variant:

```text
Path analytics unavailable — different/unmatched path
```

The attempt remains valid in the Home → Work pool.

The result screen can correct transportation mode. That reassigns the attempt to the matching journey pool without duplicating it.

## History

A journey pool exposes chronological and ranked attempt history through a **Chronological | Ranked** control and the weekday/time-of-day filters. Selecting an attempt opens its result in history context (Back returns to the history, the journey dashboard or Start, wherever it was opened); analysis and the technical diagnostics trace are one action further.

Incomplete START sessions remain inspectable as DID NOT START / DID NOT FINISH.

## Future passive flow

The long-term goal is to remove even the START step when confidence is high enough:

1. App recognizes departure from a known saved place.
2. Movement matches a known transportation mode.
3. Attempt starts automatically.
4. User opens the app only after arriving at another saved place.

This is intentionally not required for V0.1. The armed START workflow exists so real-world data can be collected before solving passive recognition.

## Checkpoints & segments (issue #81, DEC-016)

- **Where:** a journey's dashboard has a secondary **CHECKPOINTS & SEGMENTS** button (no new main navigation). Journeys without checkpoints look and behave exactly as before; the full route stays the default board.
- **Editor:** ordered, named checkpoints on the map (tap to place, or use the current location), editable radius 8-250 m, reorder, delete. The original start (green) and finish (red) are shown distinctly and are not editable here. The screen previews the segments a ride through them qualifies for, shows validation errors (radius, overlap with places or other checkpoints), and states that saving makes existing segment results stale (official times, PBs and rankings are unaffected). Editing is disabled, with the reason shown, while a run is armed/active or a recalculation job exists.
- **Recalculate segments:** an explicit, confirmed, resumable action on the same screen. It shows how many past runs have no results for the current checkpoints, progress, cancel, retry and a manual Resume after a restart. Nothing runs automatically.
- **Journey screen:** a segment selector (Full route by default) lists each segment with PB, rank, median and eligible count, the existing weekday/time-of-day filters and ranked/newest sort. Entries say whether they came from a full run or a partial start; tapping one opens the original attempt with that section highlighted on the map.
- **History:** partial runs (and partial did-not-start/finish non-results) appear in their own labeled section; they are never ranked or counted in full-route statistics.
- **After a run:** completed segment times, segment rank/PB and a NEW SEGMENT PB marker load in the background without delaying Done/Back; stale, unavailable and insufficient-data states are shown explicitly.
- **Starting at a checkpoint:** for journeys of the active mode that have checkpoints, the Start tab shows the **Competitive start** card under the normal START: Full route vs Start at <checkpoint>, a location-based suggestion that can be overridden, and the boards the run would count on. Journeys without checkpoints show nothing extra. While armed, the screen says it is waiting to leave the checkpoint: the walk to it is not timed, passing other checkpoints never ends the run, and it finishes at the destination. A checkpoint-start run never counts on the full-route board.
- **Potential full-route record:** a completed checkpoint-start run (right after it finishes, or opened from history) shows a clearly labeled hypothetical **POTENTIAL FULL-ROUTE RECORD** next to the actual full-route PB: best case (optimistic) and typical (median), with the number of reference runs, how much faster or slower than the PB, ties and "potential record, not awarded" wording. It loads in the background; with no PB, too few reference runs, or changed checkpoints it says so explicitly. It is never saved or counted anywhere.

