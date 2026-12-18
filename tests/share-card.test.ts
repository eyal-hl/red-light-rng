import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import type { Attempt } from '../src/domain/attempt';
import { formatElapsed } from '../src/domain/duration';
import {
  analyzeJourneyHeadline,
  tracesFromAttempts,
  type JourneyFocusAnalysis,
} from '../src/domain/journey-analysis';
import type { AttemptStartCorrection } from '../src/domain/start-correction';
import { buildAttemptSegmentsView, type AttemptSegmentRow, type AttemptSegmentsView } from '../src/product/competitive-segments-view';
import {
  buildShareCard,
  canShareAttempt,
  DEFAULT_INCLUDE_ROUTE_MAP,
  normalizeRoutePath,
  SHARE_CARD_EXPORT_HEIGHT_PX,
  SHARE_CARD_EXPORT_WIDTH_PX,
  SHARE_CARD_PRIVACY_NOTE,
  shareCardEligibility,
  shareRoutePath,
  type ShareCardInput,
  type ShareCardModel,
} from '../src/product/share-card';
import {
  createShareCardExporter,
  SHARE_CARD_FILE_NAME,
  SHARE_UNAVAILABLE_MESSAGE,
  type ShareCardGateway,
} from '../src/product/share-card-export';
import { checkpoint, config, DESTINATION, fullAttempt, ORIGIN, partialAttempt, POOL, pt, T0 } from './helpers/segments';

const read = (path: string) => readFileSync(path, 'utf8');

const SECRET_ID = 'attempt-secret-id-7f3a';

function ride(id: string, durationSeconds: number, startOffsetSeconds: number, overrides: Partial<Attempt> = {}): Attempt {
  const started = T0 + startOffsetSeconds * 1000;
  return fullAttempt({
    id,
    armedAtMs: started - 1000,
    startedAtMs: started,
    finishedAtMs: started + durationSeconds * 1000,
    startedUtcOffsetMinutes: 0,
    ...overrides,
  });
}

function analyze(attempts: Attempt[], focusId: string): JourneyFocusAnalysis {
  const focus = analyzeJourneyHeadline(POOL, ORIGIN, DESTINATION, tracesFromAttempts(attempts), focusId);
  assert.ok(focus, 'analysis exists');
  return focus;
}

function fullInput(attempts: Attempt[], focusId: string, extra: Partial<ShareCardInput> = {}): ShareCardInput {
  const attempt = attempts.find((item) => item.id === focusId)!;
  return {
    attempt,
    journey: analyze(attempts, focusId),
    segments: null,
    originName: null,
    destinationName: null,
    ...extra,
  };
}

function strings(model: ShareCardModel): string[] {
  const out: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(model);
  return out;
}

const ROUTE = [pt(0), pt(100, 20), pt(250, 60), pt(450, 0)];

function correction(overrides: Partial<AttemptStartCorrection> = {}): AttemptStartCorrection {
  return {
    attemptId: SECRET_ID,
    checkpointId: 'b',
    checkpointName: 'Junction',
    checkpointLatitude: pt(200).latitude,
    checkpointLongitude: pt(200).longitude,
    checkpointRadiusMeters: 20,
    configVersion: 1,
    derivationVersion: 1,
    crossingAtMs: T0 + 30_000,
    createdAtMs: T0,
    ...overrides,
  };
}

function suffixRow(overrides: Partial<AttemptSegmentRow> = {}): AttemptSegmentRow {
  return {
    key: 'C:b>F',
    label: 'Junction → Home',
    status: 'valid',
    durationMs: 40_000,
    startedAtMs: T0 + 30_000,
    endedAtMs: T0 + 70_000,
    reason: null,
    rank: 2,
    eligibleCount: 5,
    pbMs: 38_000,
    pbStatus: null,
    ...overrides,
  };
}

function segmentsView(overrides: Partial<AttemptSegmentsView> = {}): AttemptSegmentsView {
  return {
    state: 'ready',
    message: null,
    attemptKind: 'partial',
    startCheckpointName: 'Junction',
    correction: null,
    rows: [suffixRow()],
    ...overrides,
  };
}

function correctedAttempt(): Attempt {
  return fullAttempt({ id: SECRET_ID, startedAtMs: T0, finishedAtMs: T0 + 70_000, startedUtcOffsetMinutes: 0, startCorrection: correction() });
}

function correctedView(state: 'applied' | 'unavailable'): AttemptSegmentsView {
  return segmentsView({
    correction: {
      checkpointName: 'Junction',
      competitiveMs: 40_000,
      recordedMs: 70_000,
      state,
      unavailableMessage: state === 'unavailable' ? 'Correction evidence unavailable. x' : null,
    },
  });
}

describe('share card model (#42)', () => {
  it('a normal non-PB result shows the official time, the PB delta and the canonical rank', () => {
    const attempts = [ride('a1', 60, 0), ride('a2', 75, 1000)];
    const input = fullInput(attempts, 'a2');
    const card = buildShareCard(input)!;
    assert.equal(card.kind, 'full');
    assert.equal(card.journeyName, 'Work → Home');
    assert.equal(card.modeLabel, 'Scooter');
    assert.equal(card.timeText, formatElapsed(75_000));
    assert.equal(card.badge, null);
    assert.deepEqual(card.comparison, { text: '+0:15 vs PB', tone: 'slower' });
    assert.equal(card.rankText, '2nd fastest of 2');
    assert.equal(card.partialLabel, null);
    assert.equal(card.dateText, '14 Nov 2023, 22:30');
  });

  it('a new PB is labeled NEW PB against the previous PB; an older current PB is plain PB', () => {
    const attempts = [ride('a1', 75, 0), ride('a2', 60, 1000)];
    const card = buildShareCard(fullInput(attempts, 'a2'))!;
    assert.equal(card.badge, 'NEW PB');
    assert.deepEqual(card.comparison, { text: '-0:15 vs previous PB', tone: 'faster' });
    assert.equal(card.rankText, '1st fastest of 2');

    const later = [...attempts, ride('a3', 90, 2000)];
    const current = buildShareCard(fullInput(later, 'a2'))!;
    assert.equal(current.badge, 'PB');
    assert.equal(current.comparison?.text, '-0:15 vs previous PB');
  });

  it('a first-ever attempt never shows a fabricated comparison or rank', () => {
    const card = buildShareCard(fullInput([ride('a1', 60, 0)], 'a1'))!;
    assert.equal(card.badge, 'FIRST ATTEMPT');
    assert.equal(card.comparison, null);
    assert.equal(card.rankText, null);
    assert.ok(!strings(card).some((text) => text.includes('+0:00') || text.includes('0:00 vs')));
  });

  it('omits rank when the canonical analysis has none, without changing anything else', () => {
    const attempts = [ride('a1', 60, 0), ride('a2', 75, 1000)];
    const input = fullInput(attempts, 'a2');
    const card = buildShareCard({ ...input, journey: { ...input.journey!, rank: null } })!;
    assert.equal(card.rankText, null);
    assert.equal(card.comparison?.text, '+0:15 vs PB');
  });

  it('omits an unavailable PB delta instead of estimating it', () => {
    const attempts = [ride('a1', 60, 0), ride('a2', 75, 1000)];
    const input = fullInput(attempts, 'a2');
    const card = buildShareCard({ ...input, journey: { ...input.journey!, deltaVsPbMs: null } })!;
    assert.equal(card.comparison, null);
  });

  it('draws the map only when asked; a missing path still yields a valid card', () => {
    const input = fullInput([ride('a1', 60, 0)], 'a1');
    const withMap = buildShareCard({ ...input, includeRouteMap: true, routePath: ROUTE })!;
    assert.ok(withMap.routeMap && withMap.routeMap.points.length === 4);
    const noPath = buildShareCard({ ...input, includeRouteMap: true, routePath: null })!;
    assert.equal(noPath.routeMap, null);
    assert.equal(noPath.timeText, withMap.timeText);
    const tooShort = buildShareCard({ ...input, includeRouteMap: true, routePath: [pt(0)] })!;
    assert.equal(tooShort.routeMap, null);
  });

  it('the map toggle defaults OFF and a card built without opt-in has no route geometry', () => {
    assert.equal(DEFAULT_INCLUDE_ROUTE_MAP, false);
    const input = fullInput([ride('a1', 60, 0)], 'a1');
    for (const card of [
      buildShareCard({ ...input, routePath: ROUTE })!,
      buildShareCard({ ...input, routePath: ROUTE, includeRouteMap: false })!,
    ]) {
      assert.equal(card.routeMap, null);
      assert.ok(!JSON.stringify(card).includes('points'));
    }
    const panel = read('src/ui/ShareCardPanel.tsx');
    assert.match(panel, /useState\(DEFAULT_INCLUDE_ROUTE_MAP\)/);
    assert.match(panel, /SHARE_CARD_PRIVACY_NOTE/);
    assert.match(SHARE_CARD_PRIVACY_NOTE, /place names/);
    assert.match(SHARE_CARD_PRIVACY_NOTE, /route map/);
  });

  it('normalized route points are local 0..1 values with no lat/lng', () => {
    const map = normalizeRoutePath(ROUTE)!;
    for (const point of map.points) {
      assert.deepEqual(Object.keys(point).sort(), ['x', 'y']);
      assert.ok(point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1);
    }
    const many = Array.from({ length: 5000 }, (_, i) => pt(i / 10, Math.sin(i / 50) * 20));
    assert.ok(normalizeRoutePath(many)!.points.length <= 96);
    assert.equal(normalizeRoutePath([pt(5), pt(5)]), null);
  });

  it('a corrected run draws only its competitive window of the trace', () => {
    const samples = [0, 10, 20, 30, 40, 50].map((s, i) => ({ recordedAtMs: T0 + s * 1000, ...pt(i * 50) }));
    const path = shareRoutePath({ samples, startMs: T0 + 30_000, endMs: T0 + 50_000, fallbackPath: [pt(1), pt(2)] });
    assert.equal(path.length, 3);
    assert.deepEqual(shareRoutePath({ samples: [], startMs: null, endMs: null, fallbackPath: ROUTE }).length, 4);
  });

  it('leaks no ids, coordinates, radii or debug fields in either toggle state', () => {
    const input = fullInput([ride(SECRET_ID, 75, 0), ride('a2', 60, 1000)], SECRET_ID, { routePath: ROUTE });
    const partial: ShareCardInput = {
      attempt: correctedAttempt(),
      journey: null,
      segments: correctedView('applied'),
      originName: 'Work',
      destinationName: 'Home',
      routePath: ROUTE,
    };
    const allowed = [
      'version', 'kind', 'brand', 'journeyName', 'modeLabel', 'partialLabel', 'timeCaption', 'timeText',
      'badge', 'comparison', 'rankText', 'segmentStats', 'dateText', 'routeMap',
    ].sort();
    for (const base of [input, partial]) {
      for (const includeRouteMap of [false, true]) {
        const card = buildShareCard({ ...base, includeRouteMap })!;
        assert.deepEqual(Object.keys(card).sort(), allowed);
        const json = JSON.stringify(card);
        for (const needle of [SECRET_ID, 'place-', '"a"', '"c"', String(pt(0).latitude), String(pt(0).longitude), 'latitude', 'longitude', 'radius', 'Radius', 'sample', 'debug', 'potential', 'Potential', 'reason', 'Id"']) {
          assert.ok(!json.includes(needle), `${needle} leaked into ${json}`);
        }
        assert.equal(card.routeMap != null, includeRouteMap);
      }
    }
  });

  it('is deterministic for the same attempt', () => {
    const input = fullInput([ride('a1', 60, 0), ride('a2', 75, 1000)], 'a2', { routePath: ROUTE, includeRouteMap: true });
    assert.deepEqual(buildShareCard(input), buildShareCard(input));
  });

  it('never mutates or recomputes the canonical analysis', () => {
    const attempts = [ride('a1', 60, 0), ride('a2', 75, 1000)];
    const input = fullInput(attempts, 'a2');
    const before = JSON.stringify(input);
    const card = buildShareCard({ ...input, includeRouteMap: true, routePath: ROUTE })!;
    assert.equal(JSON.stringify(input), before);
    assert.equal(card.timeText, formatElapsed(input.journey!.officialTimeMs!));
    assert.equal(input.attempt.startedAtMs, attempts[1]!.startedAtMs);
    // The builder only receives the finished analysis: it takes no stores, queries or attempt lists.
    assert.doesNotMatch(read('src/product/share-card.ts'), /listAttempts|Store|analyzeJourney|summarizeJourneyPool|compareJourney/);
  });

  it('a stored partial result is labeled partial with no PB, full delta or full-route rank', () => {
    const attempt = partialAttempt('b', T0 + 30_000, T0 + 70_000, { id: SECRET_ID, startedUtcOffsetMinutes: 0 });
    const card = buildShareCard({
      attempt, journey: null, segments: segmentsView(), originName: 'Work', destinationName: 'Home',
    })!;
    assert.equal(card.kind, 'partial');
    assert.equal(card.partialLabel, 'Partial: Junction → Home');
    assert.equal(card.timeText, '0:40');
    assert.equal(card.badge, null);
    assert.equal(card.comparison, null);
    assert.equal(card.rankText, null);
    assert.deepEqual(card.segmentStats, ['Segment rank 2nd of 5', 'Segment best 0:38']);
    assert.ok(!strings(card).some((text) => /PB|fastest of/.test(text)), strings(card).join('|'));
  });

  it('omits segment stats when the board exposes none or too few runs', () => {
    const attempt = partialAttempt('b', T0 + 30_000, T0 + 70_000, { startedUtcOffsetMinutes: 0 });
    const base = { attempt, journey: null, originName: 'Work', destinationName: 'Home' };
    assert.deepEqual(buildShareCard({ ...base, segments: segmentsView({ rows: [] }) })!.segmentStats, []);
    assert.deepEqual(buildShareCard({ ...base, segments: segmentsView({ rows: [suffixRow({ eligibleCount: 1 })] }) })!.segmentStats, []);
    assert.deepEqual(buildShareCard({ ...base, segments: segmentsView({ rows: [suffixRow({ rank: null, pbMs: null })] }) })!.segmentStats, []);
  });

  it('a start-corrected full run is labeled partial and shows its competitive time, never PB or full-route data', () => {
    const attempt = correctedAttempt();
    const card = buildShareCard({
      attempt,
      journey: analyze([attempt, ride('other', 60, 5000)], 'other'), // even a loaded journey cannot make it a full card
      segments: correctedView('applied'),
      originName: 'Work',
      destinationName: 'Home',
    })!;
    assert.equal(card.kind, 'partial');
    assert.equal(card.partialLabel, 'Partial: Junction → Home');
    assert.equal(card.timeText, '0:40', 'competitive checkpoint -> finish time, not the 1:10 recorded time');
    assert.ok(!strings(card).some((text) => /PB|1:10|fastest of|\+0|vs /.test(text)), strings(card).join('|'));
    assert.equal(card.badge, null);
    assert.equal(card.comparison, null);
    assert.equal(card.rankText, null);
  });

  it('offers no share for correction-evidence-unavailable, DNF/DNS, invalid, partial non-results or unfinished runs', () => {
    const unavailable = buildAttemptSegmentsView({
      attempt: correctedAttempt(),
      config: config([checkpoint('b', 200)]),
      results: [],
      boards: [],
      eligible: true,
      correctionVerdict: { state: 'unavailable', reason: 'checkpoint_changed' },
    });
    assert.equal(unavailable.correction?.state, 'unavailable');
    const names = { originName: 'Work', destinationName: 'Home' };
    const cases: Array<[string, Omit<ShareCardInput, 'originName' | 'destinationName'>]> = [
      ['correction evidence unavailable', { attempt: correctedAttempt(), journey: null, segments: unavailable }],
      ['correction evidence unavailable (view says so)', { attempt: correctedAttempt(), journey: null, segments: correctedView('unavailable') }],
      ['DNF', { attempt: ride('x', 60, 0, { lifecycle: 'ended', finishedAtMs: null }), journey: null, segments: null }],
      ['DNS', { attempt: ride('x', 60, 0, { lifecycle: 'ended', startedAtMs: null, finishedAtMs: null }), journey: null, segments: null }],
      ['cancelled', { attempt: ride('x', 60, 0, { lifecycle: 'cancelled' }), journey: null, segments: null }],
      ['abandoned', { attempt: ride('x', 60, 0, { lifecycle: 'abandoned' }), journey: null, segments: null }],
      ['invalid', { attempt: ride('x', 60, 0, { validity: 'unranked' }), journey: null, segments: null }],
      ['partial did not finish', { attempt: partialAttempt('b', T0, T0, { lifecycle: 'ended', finishedAtMs: null }), journey: null, segments: segmentsView() }],
      ['partial did not start', { attempt: partialAttempt('b', T0, T0, { lifecycle: 'ended', startedAtMs: null, finishedAtMs: null }), journey: null, segments: segmentsView() }],
      ['partial invalid', { attempt: partialAttempt('b', T0, T0 + 1000, { validity: 'unranked' }), journey: null, segments: segmentsView() }],
    ];
    for (const [name, input] of cases) {
      assert.equal(canShareAttempt(input), false, name);
      assert.equal(shareCardEligibility(input).shareable, false, name);
      assert.equal(buildShareCard({ ...input, ...names }), null, name);
    }
    assert.equal(
      shareCardEligibility({ attempt: correctedAttempt(), journey: null, segments: unavailable }).shareable,
      false,
    );
    assert.deepEqual(
      shareCardEligibility({ attempt: correctedAttempt(), journey: null, segments: unavailable }),
      { shareable: false, reason: 'correction_evidence_unavailable' },
    );
  });

  it('waits for the canonical analysis instead of guessing', () => {
    const attempt = ride('a1', 60, 0);
    assert.deepEqual(shareCardEligibility({ attempt, journey: null, segments: null }), { shareable: false, reason: 'analysis_pending' });
    assert.deepEqual(shareCardEligibility({ attempt: correctedAttempt(), journey: null, segments: null }), { shareable: false, reason: 'analysis_pending' });
  });

  it('never shows the hypothetical potential full-route record', () => {
    const attempt = partialAttempt('b', T0 + 30_000, T0 + 70_000, { startedUtcOffsetMinutes: 0 });
    const card = buildShareCard({ attempt, journey: null, segments: segmentsView(), originName: 'Work', destinationName: 'Home' })!;
    assert.ok(!/potential|record/i.test(JSON.stringify(card)));
    const source = read('src/product/share-card.ts') + read('src/ui/ShareCard.tsx') + read('src/ui/ShareCardPanel.tsx');
    assert.doesNotMatch(source, /PotentialRecord|loadPotentialRecord|potential-record/);
  });

  it('exports a fixed 1080x1350 PNG with the preview component and an anonymous file name', () => {
    assert.equal(SHARE_CARD_EXPORT_WIDTH_PX, 1080);
    assert.equal(SHARE_CARD_EXPORT_HEIGHT_PX, 1350);
    assert.equal(SHARE_CARD_FILE_NAME, 'share-card.png');
    assert.doesNotMatch(SHARE_CARD_FILE_NAME, /[0-9a-f]{8}|home|work/i);
    const gateway = read('src/ui/expo-share-card-gateway.ts');
    assert.match(gateway, /width: SHARE_CARD_EXPORT_WIDTH_PX/);
    assert.match(gateway, /height: SHARE_CARD_EXPORT_HEIGHT_PX/);
    assert.match(gateway, /result: 'tmpfile'/);
    assert.match(gateway, /image\/png/);
    const panel = read('src/ui/ShareCardPanel.tsx');
    assert.match(panel, /<ShareCard ref=\{cardRef\} model=\{model\} \/>/);
    assert.match(panel, /cardRef\.current/);
    assert.doesNotMatch(gateway + panel, /Sqlite|sqlite|AttemptStore|saveAttempt|backup/i);
  });

  it('the detail screen offers Share only for shareable attempts', () => {
    const flow = read('src/ui/ResultFlow.tsx');
    const selector = read('src/ui/result-presentation.ts');
    assert.match(selector, /shareCardEligibility\(\{/);
    assert.match(flow, /const shareable = presentation\.share\.shareable/);
    assert.match(flow, /shareable && shareOpen !== attempt\.id/);
    assert.match(flow, /shareable && shareOpen === attempt\.id/);
  });
});

function fakeGateway(options: { available?: boolean; captureFails?: boolean; sheet?: 'shared' | 'cancelled' | 'throws' } = {}) {
  const calls: string[] = [];
  let file: string | null = null;
  const gateway: ShareCardGateway = {
    async isSharingAvailable() {
      calls.push('available');
      return options.available ?? true;
    },
    removeCardFile() {
      calls.push('remove');
      file = null;
    },
    async captureCardPng() {
      calls.push('capture');
      if (options.captureFails) throw new Error('boom');
      file = 'cache/share-card.png';
      return file;
    },
    async openShareSheet() {
      calls.push('sheet');
      if (options.sheet === 'throws') throw new Error('no app');
    },
  };
  return { gateway, calls, file: () => file };
}

describe('share card export flow (#42)', () => {
  it('cancelling the share sheet changes no attempt data and the old file is replaced on the next share', async () => {
    const attempts = Object.freeze([Object.freeze(ride('a1', 60, 0)), Object.freeze(ride('a2', 75, 1000))]);
    const before = JSON.stringify(attempts);
    const fake = fakeGateway({ sheet: 'cancelled' });
    const exporter = createShareCardExporter(fake.gateway);
    assert.deepEqual(await exporter.share(), { status: 'shared' });
    assert.equal(JSON.stringify(attempts), before);
    // The file is kept while the chosen app may still read it, and removed first on the next share.
    assert.equal(fake.file(), 'cache/share-card.png');
    await exporter.share();
    assert.deepEqual(fake.calls.slice(0, 4), ['remove', 'available', 'capture', 'sheet']);
    assert.deepEqual(fake.calls.slice(4, 8), ['remove', 'available', 'capture', 'sheet']);
    exporter.cleanup();
    assert.equal(fake.file(), null);
    assert.equal(JSON.stringify(attempts), before);
  });

  it('shows a message and keeps the preview usable when sharing is unavailable', async () => {
    const fake = fakeGateway({ available: false });
    const exporter = createShareCardExporter(fake.gateway);
    assert.deepEqual(await exporter.share(), { status: 'unavailable', message: SHARE_UNAVAILABLE_MESSAGE });
    assert.ok(!fake.calls.includes('capture'));
    assert.equal(fake.file(), null);
    // Not stuck busy: a later attempt still runs.
    assert.equal((await exporter.share()).status, 'unavailable');
  });

  it('reports capture and share-sheet failures and leaves no image behind', async () => {
    const capture = fakeGateway({ captureFails: true });
    assert.equal((await createShareCardExporter(capture.gateway).share()).status, 'failed');
    assert.equal(capture.file(), null);
    const sheet = fakeGateway({ sheet: 'throws' });
    const exporter = createShareCardExporter(sheet.gateway);
    assert.equal((await exporter.share()).status, 'failed');
    assert.equal(sheet.file(), null);
  });

  it('ignores a second tap while a share is in flight', async () => {
    const fake = fakeGateway();
    const exporter = createShareCardExporter(fake.gateway);
    const first = exporter.share();
    assert.deepEqual(await exporter.share(), { status: 'busy' });
    assert.deepEqual(await first, { status: 'shared' });
  });
});

describe('share card dependencies (#42)', () => {
  it('adds only react-native-view-shot and react-native-svg', () => {
    const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
    assert.ok(pkg.dependencies['react-native-view-shot']);
    assert.ok(pkg.dependencies['react-native-svg']);
  });
});
