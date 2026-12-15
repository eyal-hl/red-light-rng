import { attemptKind, competitiveElapsedMs, isJourneyCompetitive, officialTimeMs, type Attempt } from '../domain/attempt';
import { formatElapsed, formatOrdinal, formatRankAmong, formatSignedDelta } from '../domain/duration';
import type { LatLng } from '../domain/geo';
import type { JourneyFocusAnalysis } from '../domain/journey-analysis';
import { journeyTitle } from '../domain/journey';
import { transportationModeLabel } from '../domain/route';
import { segmentKey } from '../domain/segment-derivation';
import type { AttemptSegmentsView } from './competitive-segments-view';

/**
 * Shareable attempt result card (#42).
 *
 * The card model is a PURE projection of values the attempt detail screen already shows: the
 * canonical journey analysis (official time, PB reference, rank) and the attempt segments view
 * (segment-board rank/best, start-correction verdict). Nothing here queries, ranks or re-times
 * anything. The model carries display strings only: no ids, coordinates, radii, samples or
 * diagnostics, and route geometry only when the user opts in, as normalized 0..1 local points.
 */

export const SHARE_CARD_BRAND = 'Red Light RNG';
/** Fixed export size in pixels, independent of device density. */
export const SHARE_CARD_EXPORT_WIDTH_PX = 1080;
export const SHARE_CARD_EXPORT_HEIGHT_PX = 1350;
/** The route map toggle is OFF for every share. */
export const DEFAULT_INCLUDE_ROUTE_MAP = false;
export const MAX_SHARE_ROUTE_POINTS = 96;

export const SHARE_CARD_PRIVACY_NOTE =
  'The card shows your saved place names. Including the route map adds the shape of your route, without coordinates or a basemap; anyone who knows the area may recognize it.';
export const SHARE_CARD_MAP_TOGGLE_LABEL = 'Include route map';

export type ShareCardKind = 'full' | 'partial';

export type ShareCardRouteMap = {
  /** Normalized local points, 0..1 on both axes, y downward. Never latitude/longitude. */
  points: { x: number; y: number }[];
};

export type ShareCardModel = {
  version: 1;
  kind: ShareCardKind;
  brand: string;
  journeyName: string;
  modeLabel: string;
  /** `Partial: <checkpoint> → <destination>` for partial and start-corrected cards, else null. */
  partialLabel: string | null;
  timeCaption: string;
  timeText: string;
  /** Full cards only: `NEW PB`, `PB` or `FIRST ATTEMPT`. Never present on a partial card. */
  badge: string | null;
  /** Full cards only: the reference comparison, absent when unavailable or for a first attempt. */
  comparison: { text: string; tone: 'faster' | 'slower' | 'neutral' } | null;
  rankText: string | null;
  /** Partial cards only: segment-board rank/best exactly as the segments view exposes them. */
  segmentStats: string[];
  dateText: string | null;
  routeMap: ShareCardRouteMap | null;
};

export type ShareCardNotShareableReason =
  | 'not_completed'
  | 'not_valid'
  | 'not_competitive'
  | 'analysis_pending'
  | 'time_unavailable'
  | 'correction_evidence_unavailable';

export type ShareCardEligibility =
  | { shareable: true; kind: ShareCardKind }
  | { shareable: false; reason: ShareCardNotShareableReason };

export type ShareCardInput = {
  attempt: Attempt;
  /** The detail screen's canonical journey analysis (null for partial attempts and while loading). */
  journey: JourneyFocusAnalysis | null;
  /** The detail screen's loaded attempt segments view (null while loading or without the feature). */
  segments: AttemptSegmentsView | null;
  originName: string | null;
  destinationName: string | null;
  /** Local route geometry, used only when `includeRouteMap` is true. */
  routePath?: readonly LatLng[] | null;
  includeRouteMap?: boolean;
};

export function shareCardEligibility(input: Pick<ShareCardInput, 'attempt' | 'journey' | 'segments'>): ShareCardEligibility {
  const { attempt, journey, segments } = input;
  if (attempt.lifecycle !== 'completed') {
    return { shareable: false, reason: 'not_completed' };
  }
  if (attempt.validity !== 'valid') {
    return { shareable: false, reason: 'not_valid' };
  }
  if (attemptKind(attempt) === 'full') {
    if (!isJourneyCompetitive(attempt)) {
      return { shareable: false, reason: 'not_competitive' };
    }
    if (!journey) {
      return { shareable: false, reason: 'analysis_pending' };
    }
    if ((journey.officialTimeMs ?? officialTimeMs(attempt)) == null) {
      return { shareable: false, reason: 'time_unavailable' };
    }
    return { shareable: true, kind: 'full' };
  }
  // Partial, or a full run with a start correction: needs a competitive (checkpoint -> finish) time.
  if (attempt.originPlaceId == null || attempt.destinationPlaceId == null) {
    return { shareable: false, reason: 'not_competitive' };
  }
  if (!segments) {
    return { shareable: false, reason: 'analysis_pending' };
  }
  if (attempt.startCorrection && segments.correction?.state !== 'applied') {
    return { shareable: false, reason: 'correction_evidence_unavailable' };
  }
  if (competitiveElapsedMs(attempt) == null) {
    return { shareable: false, reason: 'time_unavailable' };
  }
  return { shareable: true, kind: 'partial' };
}

export function canShareAttempt(input: Pick<ShareCardInput, 'attempt' | 'journey' | 'segments'>): boolean {
  return shareCardEligibility(input).shareable;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `14 Nov 2023, 01:30`, in the attempt's captured local time, else the device's. */
export function formatShareDate(startedAtMs: number, utcOffsetMinutes: number | null): string {
  if (utcOffsetMinutes != null) {
    const shifted = new Date(startedAtMs + utcOffsetMinutes * 60_000);
    return `${shifted.getUTCDate()} ${MONTHS[shifted.getUTCMonth()]} ${shifted.getUTCFullYear()}, ${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
  }
  const date = new Date(startedAtMs);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Route points inside the competitive window `[startMs, endMs]` (the walk before a corrected start
 * is not part of the shared run), else the plain geometry. Input is local data already on the
 * detail screen; output is still raw lat/lng and MUST go through `normalizeRoutePath`.
 */
export function shareRoutePath(input: {
  samples: readonly { recordedAtMs: number; latitude: number; longitude: number }[];
  startMs: number | null;
  endMs: number | null;
  fallbackPath: readonly LatLng[];
}): LatLng[] {
  const inWindow = input.samples.filter(
    (sample) =>
      (input.startMs == null || sample.recordedAtMs >= input.startMs) &&
      (input.endMs == null || sample.recordedAtMs <= input.endMs),
  );
  if (inWindow.length >= 2) {
    return inWindow.map((sample) => ({ latitude: sample.latitude, longitude: sample.longitude }));
  }
  return input.fallbackPath.map((point) => ({ latitude: point.latitude, longitude: point.longitude }));
}

/**
 * Normalizes local geometry to 0..1 (aspect preserved, centered, y downward). Latitude/longitude
 * are consumed here and never returned. Null when there is no drawable shape.
 */
export function normalizeRoutePath(
  path: readonly LatLng[] | null | undefined,
  maxPoints: number = MAX_SHARE_ROUTE_POINTS,
): ShareCardRouteMap | null {
  const valid = (path ?? []).filter((point) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude));
  if (valid.length < 2) {
    return null;
  }
  const limit = Math.max(2, maxPoints);
  const picked: LatLng[] = [];
  if (valid.length <= limit) {
    picked.push(...valid);
  } else {
    for (let index = 0; index < limit; index += 1) {
      picked.push(valid[Math.round((index * (valid.length - 1)) / (limit - 1))]!);
    }
  }
  const lats = picked.map((point) => point.latitude);
  const lngs = picked.map((point) => point.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const lngScale = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const width = (maxLng - minLng) * lngScale;
  const height = maxLat - minLat;
  const span = Math.max(width, height);
  if (!(span > 0)) {
    return null;
  }
  const offsetX = (span - width) / 2;
  const offsetY = (span - height) / 2;
  return {
    points: picked.map((point) => ({
      x: round3(((point.longitude - minLng) * lngScale + offsetX) / span),
      y: round3((maxLat - point.latitude + offsetY) / span),
    })),
  };
}

/** True when a route shape can be drawn, so the share surface only offers a toggle that does something. */
export function hasShareableRouteShape(path: readonly LatLng[] | null | undefined): boolean {
  return normalizeRoutePath(path) != null;
}

function fullCardFields(
  attempt: Attempt,
  journey: JourneyFocusAnalysis,
): Pick<ShareCardModel, 'timeText' | 'badge' | 'comparison' | 'rankText'> {
  const official = journey.officialTimeMs ?? officialTimeMs(attempt) ?? 0;
  let badge: string | null = null;
  let comparison: ShareCardModel['comparison'] = null;
  const toneOf = (delta: number): 'faster' | 'slower' | 'neutral' =>
    delta < 0 ? 'faster' : delta > 0 ? 'slower' : 'neutral';
  if (journey.isPb) {
    if (journey.deltaVsPbMs != null) {
      badge = journey.summary.lastAttemptId === attempt.id ? 'NEW PB' : 'PB';
      comparison = {
        text: `${formatSignedDelta(journey.deltaVsPbMs)} vs previous PB`,
        tone: toneOf(journey.deltaVsPbMs),
      };
    } else {
      // No earlier result to compare with: never a fabricated +0:00.
      badge = 'FIRST ATTEMPT';
    }
  } else if (journey.deltaVsPbMs != null) {
    comparison = {
      text: `${formatSignedDelta(journey.deltaVsPbMs)} vs PB`,
      tone: toneOf(journey.deltaVsPbMs),
    };
  }
  const rankText =
    journey.rank != null && journey.summary.rankedAttemptCount >= 2
      ? formatRankAmong(journey.rank, journey.summary.rankedAttemptCount)
      : null;
  return { timeText: formatElapsed(official), badge, comparison, rankText };
}

function partialSegmentStats(attempt: Attempt, segments: AttemptSegmentsView): string[] {
  const checkpointId = attempt.startCorrection?.checkpointId ?? attempt.startCheckpointId ?? null;
  if (checkpointId == null) {
    return [];
  }
  const row = segments.rows.find((item) => item.key === segmentKey(checkpointId, null));
  if (!row || row.status !== 'valid' || row.eligibleCount < 2) {
    return [];
  }
  const stats: string[] = [];
  if (row.rank != null) {
    stats.push(`Segment rank ${formatOrdinal(row.rank)} of ${row.eligibleCount}`);
  }
  if (row.pbMs != null) {
    stats.push(`Segment best ${formatElapsed(row.pbMs)}`);
  }
  return stats;
}

/** Builds the card, or null when the attempt is not shareable (see `shareCardEligibility`). */
export function buildShareCard(input: ShareCardInput): ShareCardModel | null {
  const eligibility = shareCardEligibility(input);
  if (!eligibility.shareable) {
    return null;
  }
  const { attempt, journey, segments } = input;
  const originName = (journey?.summary.originName ?? input.originName ?? '').trim();
  const destinationName = (journey?.summary.destinationName ?? input.destinationName ?? '').trim();
  if (originName === '' || destinationName === '') {
    return null;
  }
  const includeMap = input.includeRouteMap ?? DEFAULT_INCLUDE_ROUTE_MAP;
  const routeMap = includeMap ? normalizeRoutePath(input.routePath) : null;
  const startedAtMs = attempt.startCorrection?.crossingAtMs ?? attempt.startedAtMs;
  const common = {
    version: 1 as const,
    brand: SHARE_CARD_BRAND,
    journeyName: journeyTitle(originName, destinationName),
    modeLabel: transportationModeLabel(attempt.transportationMode),
    dateText: startedAtMs == null ? null : formatShareDate(startedAtMs, attempt.startedUtcOffsetMinutes),
    routeMap,
  };

  if (eligibility.kind === 'full') {
    return {
      ...common,
      kind: 'full',
      partialLabel: null,
      timeCaption: 'OFFICIAL TIME',
      segmentStats: [],
      ...fullCardFields(attempt, journey!),
    };
  }

  const checkpointName = (attempt.startCorrection?.checkpointName ?? segments?.startCheckpointName ?? '').trim();
  return {
    ...common,
    kind: 'partial',
    partialLabel: `Partial: ${checkpointName === '' ? 'route' : checkpointName} → ${destinationName}`,
    timeCaption: 'PARTIAL TIME',
    timeText: formatElapsed(competitiveElapsedMs(attempt) ?? 0),
    badge: null,
    comparison: null,
    rankText: null,
    segmentStats: segments ? partialSegmentStats(attempt, segments) : [],
  };
}
