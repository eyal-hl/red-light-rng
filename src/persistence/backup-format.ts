import { sha256Hex } from '../domain/sha256';
import { ACTIVE_TRANSPORTATION_MODE_KEY } from './settings-store';

/**
 * Product-level portable backup format. It is deliberately independent of SQLite's `user_version`:
 * the file is the contract, the database layout is not. See docs/specs/backup-format.md.
 */
export const BACKUP_FORMAT_ID = 'red-light-rng-backup';
export const CURRENT_BACKUP_FORMAT_VERSION = 4;
export const BACKUP_INTEGRITY_ALGORITHM = 'sha256';

/** Durable settings that materially change product behavior. Anything else in app_setting is a recomputable cache. */
export const BACKUP_SETTING_KEYS = [ACTIVE_TRANSPORTATION_MODE_KEY] as const;

export type BackupErrorCode =
  | 'unreadable'
  | 'wrong_format'
  | 'unsupported_version'
  | 'checksum_mismatch'
  | 'invalid_structure'
  | 'duplicate_id'
  | 'broken_reference'
  | 'count_mismatch'
  | 'live_state'
  | 'restore_failed';

export class BackupError extends Error {
  readonly code: BackupErrorCode;

  constructor(code: BackupErrorCode, message: string) {
    super(message);
    this.name = 'BackupError';
    this.code = code;
  }
}

export type BackupPlace = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  departure_radius_meters: number;
  arrival_radius_meters: number;
  status: string;
  created_at_ms: number;
};

export type BackupTrackingSession = {
  id: string;
  started_at_ms: number;
  stopped_at_ms: number | null;
  is_active: number;
  purpose: string;
  capture_outcome: string;
  review_disposition: string;
  background_permission_confirmed: number;
};

export type BackupLocationSample = {
  id: string;
  session_id: string;
  recorded_at_ms: number;
  latitude: number;
  longitude: number;
  horizontal_accuracy_meters: number | null;
  speed_meters_per_second: number | null;
  heading_degrees: number | null;
};

export type BackupRoutePoint = { latitude: number; longitude: number };
export type BackupRouteCheckpoint = { id: string; name: string; progress_m: number };

export type BackupRoute = {
  id: string;
  name: string;
  transportation_mode: string;
  created_at_ms: number;
  source_recording_id: string;
  start_latitude: number;
  start_longitude: number;
  start_radius_meters: number;
  finish_latitude: number;
  finish_longitude: number;
  finish_radius_meters: number;
  start_progress_m: number;
  finish_progress_m: number;
  status: string;
  kind: string;
  cluster_signature: string | null;
  classification_version: number;
  reference_path: BackupRoutePoint[];
  checkpoints: BackupRouteCheckpoint[];
};

export type BackupAttemptCrossing = {
  id: string;
  checkpoint_id: string;
  checkpoint_name: string;
  checkpoint_progress_m: number;
  crossed_at_ms: number;
};

export type BackupAttemptSegmentResult = {
  id: string;
  config_version: number;
  derivation_version: number;
  from_checkpoint_id: string | null;
  to_checkpoint_id: string | null;
  status: string;
  unavailable_reason: string | null;
  started_at_ms: number | null;
  ended_at_ms: number | null;
  duration_ms: number | null;
  derived_at_ms: number;
};

export type BackupCompetitiveCheckpoint = {
  checkpoint_id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
};

/** One immutable, versioned competitive checkpoint configuration; `checkpoints` array order is the route order. */
export type BackupCompetitiveCheckpointConfig = {
  id: string;
  origin_place_id: string;
  destination_place_id: string;
  transportation_mode: string;
  version: number;
  status: string;
  created_at_ms: number;
  checkpoints: BackupCompetitiveCheckpoint[];
};

/** Post-run competitive start correction overlay (format 4): durable data, one per corrected attempt. */
export type BackupAttemptStartCorrection = {
  checkpoint_id: string;
  checkpoint_name: string;
  checkpoint_latitude: number;
  checkpoint_longitude: number;
  checkpoint_radius_meters: number;
  config_version: number;
  derivation_version: number;
  crossing_at_ms: number;
  created_at_ms: number;
};

export type BackupAttempt = {
  id: string;
  route_id: string | null;
  origin_place_id: string | null;
  destination_place_id: string | null;
  transportation_mode: string;
  session_id: string;
  lifecycle: string;
  validity: string;
  armed_at_ms: number;
  started_at_ms: number | null;
  finished_at_ms: number | null;
  started_utc_offset_minutes: number | null;
  started_timezone_id: string | null;
  started_local_time_source: string | null;
  result_acknowledged: number;
  hidden_incomplete: number;
  reconciliation_status: string;
  reconciliation_version: number;
  kind: string;
  start_checkpoint_id: string | null;
  checkpoint_config_version: number | null;
  crossings: BackupAttemptCrossing[];
  segment_results: BackupAttemptSegmentResult[];
  /** Null for an attempt with its original full start (and for every attempt of a format 1-3 backup). */
  start_correction: BackupAttemptStartCorrection | null;
};

export type BackupSettings = Partial<Record<(typeof BACKUP_SETTING_KEYS)[number], string>>;

export type BackupPayload = {
  places: BackupPlace[];
  tracking_sessions: BackupTrackingSession[];
  location_samples: BackupLocationSample[];
  routes: BackupRoute[];
  attempts: BackupAttempt[];
  competitive_checkpoint_configs: BackupCompetitiveCheckpointConfig[];
  settings: BackupSettings;
};

export type BackupCounts = {
  places: number;
  routes: number;
  attempts: number;
  tracking_sessions: number;
  location_samples: number;
  route_reference_points: number;
  route_checkpoints: number;
  attempt_checkpoint_crossings: number;
  competitive_checkpoint_configs: number;
  competitive_checkpoints: number;
  attempt_segment_results: number;
  attempt_start_corrections: number;
  settings: number;
};

export type BackupSource = {
  app_version: string;
  schema_version: number;
};

export type BackupDocument = {
  format: typeof BACKUP_FORMAT_ID;
  backup_format_version: number;
  created_at_ms: number;
  created_at_utc: string;
  source: BackupSource;
  counts: BackupCounts;
  payload: BackupPayload;
  integrity: { algorithm: typeof BACKUP_INTEGRITY_ALGORITHM; digest: string };
};

export type BackupPreview = {
  formatVersion: number;
  createdAtMs: number;
  appVersion: string;
  schemaVersion: number;
  counts: BackupCounts;
  /** Non-null when an older format was migrated in memory before validation. */
  migratedFromVersion: number | null;
};

export type ParsedBackup = {
  payload: BackupPayload;
  preview: BackupPreview;
};

/**
 * Older-format adapters. Entry `n` converts the payload of format version `n` into version `n + 1`.
 * Migrations must be pure and deterministic.
 *
 * 1 -> 2 (#77): places had one `radius_meters`; they now carry independent
 * `departure_radius_meters` / `arrival_radius_meters`. A format-1 place gets its old radius in both,
 * preserving its behavior. Malformed input is passed through untouched so validation still rejects it.
 */
export type BackupMigration = (payload: unknown) => unknown;

function migratePlaceRadiiV1ToV2(payload: unknown): unknown {
  if (!isPlainObject(payload) || !Array.isArray(payload.places)) {
    return payload;
  }
  const places = payload.places.map((place: unknown) => {
    const has = (key: string) => isPlainObject(place) && Object.prototype.hasOwnProperty.call(place, key);
    // A format-1 place has exactly the old field; anything else is left for validation to reject.
    if (!isPlainObject(place) || !has('radius_meters') || has('departure_radius_meters') || has('arrival_radius_meters')) {
      return place;
    }
    const { radius_meters: radius, ...rest } = place;
    return { ...rest, departure_radius_meters: radius, arrival_radius_meters: radius };
  });
  return { ...payload, places };
}

/**
 * 2 -> 3 (#81): attempts gained `kind`, `start_checkpoint_id`, `checkpoint_config_version` and nested
 * `segment_results`, and the payload gained `competitive_checkpoint_configs`. A format-2 attempt is a
 * legacy full attempt with no checkpoint reference and no derived segment results; a format-2 payload
 * has no competitive checkpoint configurations. Malformed input is passed through untouched so
 * validation still rejects it.
 */
function migrateCompetitiveCheckpointsV2ToV3(payload: unknown): unknown {
  if (!isPlainObject(payload) || !Array.isArray(payload.attempts)) {
    return payload;
  }
  const attempts = payload.attempts.map((attempt: unknown) => {
    if (!isPlainObject(attempt)) {
      return attempt;
    }
    const has = (key: string) => Object.prototype.hasOwnProperty.call(attempt, key);
    if (has('kind') || has('start_checkpoint_id') || has('checkpoint_config_version') || has('segment_results')) {
      return attempt;
    }
    return {
      ...attempt,
      kind: 'full',
      start_checkpoint_id: null,
      checkpoint_config_version: null,
      segment_results: [],
    };
  });
  if (Object.prototype.hasOwnProperty.call(payload, 'competitive_checkpoint_configs')) {
    return { ...payload, attempts };
  }
  return { ...payload, attempts, competitive_checkpoint_configs: [] };
}

/**
 * 3 -> 4 (#81 post-run start correction): attempts gained `start_correction`. No older backup has a
 * correction, so every attempt gets `null` (its original full start, nothing requalified).
 * Malformed input is passed through untouched so validation still rejects it.
 */
function migrateStartCorrectionsV3ToV4(payload: unknown): unknown {
  if (!isPlainObject(payload) || !Array.isArray(payload.attempts)) {
    return payload;
  }
  const attempts = payload.attempts.map((attempt: unknown) => {
    if (!isPlainObject(attempt) || Object.prototype.hasOwnProperty.call(attempt, 'start_correction')) {
      return attempt;
    }
    return { ...attempt, start_correction: null };
  });
  return { ...payload, attempts };
}

export const BACKUP_MIGRATIONS: Readonly<Record<number, BackupMigration>> = {
  1: migratePlaceRadiiV1ToV2,
  2: migrateCompetitiveCheckpointsV2ToV3,
  3: migrateStartCorrectionsV3ToV4,
};

export type ParseBackupOptions = {
  currentVersion?: number;
  migrations?: Readonly<Record<number, BackupMigration>>;
};

// ---------------------------------------------------------------------------------------------
// Deterministic serialization
// ---------------------------------------------------------------------------------------------

/** JSON with recursively sorted object keys and no whitespace, so equal data is byte-identical. */
export function canonicalStringify(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new BackupError('invalid_structure', 'Backup values must be finite numbers.');
    }
    return JSON.stringify(value);
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item === undefined ? null : item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const parts: string[] = [];
    for (const key of Object.keys(record).sort()) {
      const item = record[key];
      if (item === undefined) {
        continue;
      }
      parts.push(`${JSON.stringify(key)}:${canonicalStringify(item)}`);
    }
    return `{${parts.join(',')}}`;
  }
  throw new BackupError('invalid_structure', 'Backup contains a value that cannot be serialized.');
}

export function countBackupRecords(payload: BackupPayload): BackupCounts {
  return {
    places: payload.places.length,
    routes: payload.routes.length,
    attempts: payload.attempts.length,
    tracking_sessions: payload.tracking_sessions.length,
    location_samples: payload.location_samples.length,
    route_reference_points: payload.routes.reduce((sum, route) => sum + route.reference_path.length, 0),
    route_checkpoints: payload.routes.reduce((sum, route) => sum + route.checkpoints.length, 0),
    attempt_checkpoint_crossings: payload.attempts.reduce((sum, attempt) => sum + attempt.crossings.length, 0),
    competitive_checkpoint_configs: payload.competitive_checkpoint_configs.length,
    competitive_checkpoints: payload.competitive_checkpoint_configs.reduce(
      (sum, config) => sum + config.checkpoints.length,
      0,
    ),
    attempt_segment_results: payload.attempts.reduce((sum, attempt) => sum + attempt.segment_results.length, 0),
    attempt_start_corrections: payload.attempts.filter((attempt) => attempt.start_correction != null).length,
    settings: Object.keys(payload.settings).length,
  };
}

function integrityDigest(document: Omit<BackupDocument, 'integrity'>): string {
  return sha256Hex(canonicalStringify(document));
}

export function buildBackupDocument(
  payload: BackupPayload,
  meta: { createdAtMs: number; source: BackupSource },
): BackupDocument {
  const body: Omit<BackupDocument, 'integrity'> = {
    format: BACKUP_FORMAT_ID,
    backup_format_version: CURRENT_BACKUP_FORMAT_VERSION,
    created_at_ms: meta.createdAtMs,
    created_at_utc: new Date(meta.createdAtMs).toISOString(),
    source: meta.source,
    counts: countBackupRecords(payload),
    payload,
  };
  return {
    ...body,
    integrity: { algorithm: BACKUP_INTEGRITY_ALGORITHM, digest: integrityDigest(body) },
  };
}

/** Serializes to the exact file text. Re-validates the output so a bad backup is never offered to the user. */
export function serializeBackup(
  payload: BackupPayload,
  meta: { createdAtMs: number; source: BackupSource },
): string {
  const text = canonicalStringify(buildBackupDocument(payload, meta));
  parseBackup(text);
  return text;
}

// ---------------------------------------------------------------------------------------------
// Structural validation
// ---------------------------------------------------------------------------------------------

type FieldCheck = (value: unknown) => boolean;

const isString: FieldCheck = (value) => typeof value === 'string';
const isNonEmptyString: FieldCheck = (value) => typeof value === 'string' && value.length > 0;
const isTimestamp: FieldCheck = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
// GPS-derived times are legitimately fractional: expo-location on iOS reports fix timestamps in
// fractional milliseconds (timeIntervalSince1970 * 1000), so stored sample times, place/route
// crossing times and the attempt/session times derived from them keep their exact values rather
// than being rounded or rejected. Other schema timestamps and integer counters retain strict checks.
const isInterpolatedTimestamp: FieldCheck = (value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
const isNonNegativeInt: FieldCheck = isTimestamp;
const isPositiveInt: FieldCheck = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
const isFinite_: FieldCheck = (value) => typeof value === 'number' && Number.isFinite(value);
const isNonNegativeFinite: FieldCheck = (value) => isFinite_(value) && (value as number) >= 0;
const isPositiveFinite: FieldCheck = (value) => isFinite_(value) && (value as number) > 0;
const isLatitude: FieldCheck = (value) => isFinite_(value) && Math.abs(value as number) <= 90;
const isLongitude: FieldCheck = (value) => isFinite_(value) && Math.abs(value as number) <= 180;
const isBit: FieldCheck = (value) => value === 0 || value === 1;
const isUtcOffset: FieldCheck = (value) =>
  typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= 24 * 60;
const isHeading: FieldCheck = (value) => isFinite_(value) && (value as number) >= 0 && (value as number) <= 360;
const nullable =
  (check: FieldCheck): FieldCheck =>
  (value) =>
    value === null || check(value);
const oneOf =
  (...allowed: string[]): FieldCheck =>
  (value) =>
    typeof value === 'string' && allowed.includes(value);

const MODES = oneOf('scooter', 'bike', 'run', 'walk');

type FieldSpec = Record<string, FieldCheck>;

const PLACE_FIELDS: FieldSpec = {
  id: isNonEmptyString,
  name: isString,
  latitude: isLatitude,
  longitude: isLongitude,
  departure_radius_meters: isPositiveFinite,
  arrival_radius_meters: isPositiveFinite,
  status: oneOf('active', 'archived'),
  created_at_ms: isTimestamp,
};

const SESSION_FIELDS: FieldSpec = {
  id: isNonEmptyString,
  started_at_ms: isInterpolatedTimestamp,
  stopped_at_ms: nullable(isInterpolatedTimestamp),
  is_active: isBit,
  purpose: oneOf('legacy', 'route_creation', 'attempt'),
  capture_outcome: oneOf('active', 'finished', 'cancelled', 'interrupted', 'unknown'),
  review_disposition: oneOf('pending', 'saved', 'discarded'),
  background_permission_confirmed: isBit,
};

const SAMPLE_FIELDS: FieldSpec = {
  id: isNonEmptyString,
  session_id: isNonEmptyString,
  recorded_at_ms: isInterpolatedTimestamp,
  latitude: isLatitude,
  longitude: isLongitude,
  horizontal_accuracy_meters: nullable(isNonNegativeFinite),
  speed_meters_per_second: nullable(isNonNegativeFinite),
  heading_degrees: nullable(isHeading),
};

const ROUTE_FIELDS: FieldSpec = {
  id: isNonEmptyString,
  name: isString,
  transportation_mode: MODES,
  created_at_ms: isTimestamp,
  source_recording_id: isNonEmptyString,
  start_latitude: isLatitude,
  start_longitude: isLongitude,
  start_radius_meters: isPositiveFinite,
  finish_latitude: isLatitude,
  finish_longitude: isLongitude,
  finish_radius_meters: isPositiveFinite,
  start_progress_m: isNonNegativeFinite,
  finish_progress_m: isNonNegativeFinite,
  status: oneOf('active', 'archived'),
  kind: oneOf('explicit', 'discovered'),
  cluster_signature: nullable(isString),
  classification_version: isNonNegativeInt,
  reference_path: (value) => Array.isArray(value),
  checkpoints: (value) => Array.isArray(value),
};

const ROUTE_POINT_FIELDS: FieldSpec = { latitude: isLatitude, longitude: isLongitude };
const ROUTE_CHECKPOINT_FIELDS: FieldSpec = {
  id: isNonEmptyString,
  name: isString,
  progress_m: isNonNegativeFinite,
};

const ATTEMPT_FIELDS: FieldSpec = {
  id: isNonEmptyString,
  route_id: nullable(isNonEmptyString),
  origin_place_id: nullable(isNonEmptyString),
  destination_place_id: nullable(isNonEmptyString),
  transportation_mode: MODES,
  session_id: isNonEmptyString,
  lifecycle: oneOf('armed', 'active', 'completed', 'cancelled', 'abandoned', 'ended'),
  validity: oneOf('pending', 'valid', 'unranked'),
  armed_at_ms: isTimestamp,
  started_at_ms: nullable(isInterpolatedTimestamp),
  finished_at_ms: nullable(isInterpolatedTimestamp),
  started_utc_offset_minutes: nullable(isUtcOffset),
  started_timezone_id: nullable(isString),
  started_local_time_source: nullable(oneOf('captured', 'reconstructed')),
  result_acknowledged: isBit,
  hidden_incomplete: isBit,
  reconciliation_status: oneOf('pending', 'reconciled', 'failed'),
  reconciliation_version: isNonNegativeInt,
  kind: oneOf('full', 'partial'),
  start_checkpoint_id: nullable(isNonEmptyString),
  checkpoint_config_version: nullable(isPositiveInt),
  crossings: (value) => Array.isArray(value),
  segment_results: (value) => Array.isArray(value),
  start_correction: (value) => value === null || isPlainObject(value),
};

const START_CORRECTION_FIELDS: FieldSpec = {
  checkpoint_id: isNonEmptyString,
  checkpoint_name: isString,
  checkpoint_latitude: isLatitude,
  checkpoint_longitude: isLongitude,
  checkpoint_radius_meters: isPositiveFinite,
  config_version: isPositiveInt,
  derivation_version: isPositiveInt,
  crossing_at_ms: isInterpolatedTimestamp,
  created_at_ms: isTimestamp,
};

const SEGMENT_UNAVAILABLE_REASONS = oneOf(
  'not_reached',
  'out_of_order',
  'no_arrival_margin',
  'gap_too_large',
  'wrong_direction',
  'departure_unconfirmed',
  'missing_telemetry',
  'geometry_invalid',
  'non_positive_duration',
  'before_start_checkpoint',
);

const SEGMENT_RESULT_FIELDS: FieldSpec = {
  id: isNonEmptyString,
  config_version: isPositiveInt,
  derivation_version: isPositiveInt,
  from_checkpoint_id: nullable(isNonEmptyString),
  to_checkpoint_id: nullable(isNonEmptyString),
  status: oneOf('valid', 'unavailable'),
  unavailable_reason: nullable(SEGMENT_UNAVAILABLE_REASONS),
  started_at_ms: nullable(isInterpolatedTimestamp),
  ended_at_ms: nullable(isInterpolatedTimestamp),
  duration_ms: nullable(isNonNegativeFinite),
  derived_at_ms: isTimestamp,
};

const COMPETITIVE_CONFIG_FIELDS: FieldSpec = {
  id: isNonEmptyString,
  origin_place_id: isNonEmptyString,
  destination_place_id: isNonEmptyString,
  transportation_mode: MODES,
  version: isPositiveInt,
  status: oneOf('current', 'superseded'),
  created_at_ms: isTimestamp,
  checkpoints: (value) => Array.isArray(value),
};

const COMPETITIVE_CHECKPOINT_FIELDS: FieldSpec = {
  checkpoint_id: isNonEmptyString,
  name: isString,
  latitude: isLatitude,
  longitude: isLongitude,
  radius_meters: (value) => isFinite_(value) && (value as number) >= 8 && (value as number) <= 250,
};

const CROSSING_FIELDS: FieldSpec = {
  id: isNonEmptyString,
  checkpoint_id: isNonEmptyString,
  checkpoint_name: isString,
  checkpoint_progress_m: isNonNegativeFinite,
  crossed_at_ms: isInterpolatedTimestamp,
};

function invalid(message: string): never {
  throw new BackupError('invalid_structure', message);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkRecord(value: unknown, spec: FieldSpec, path: string): Record<string, unknown> {
  if (!isPlainObject(value)) {
    return invalid(`${path} must be an object.`);
  }
  const keys = Object.keys(value);
  for (const key of keys) {
    if (!(key in spec)) {
      return invalid(`${path} has an unexpected field "${key}".`);
    }
  }
  for (const [key, check] of Object.entries(spec)) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      return invalid(`${path} is missing "${key}".`);
    }
    if (!check(value[key])) {
      return invalid(`${path}.${key} has an invalid value.`);
    }
  }
  return value;
}

function checkList<T>(value: unknown, spec: FieldSpec, path: string): T[] {
  if (!Array.isArray(value)) {
    return invalid(`${path} must be a list.`);
  }
  return value.map((item, index) => checkRecord(item, spec, `${path}[${index}]`) as T);
}

function assertUnique(values: string[], label: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new BackupError('duplicate_id', `Duplicate ${label}: ${value}`);
    }
    seen.add(value);
  }
}

function broken(message: string): never {
  throw new BackupError('broken_reference', message);
}

export function validateBackupPayload(input: unknown): BackupPayload {
  if (!isPlainObject(input)) {
    return invalid('Backup payload must be an object.');
  }
  const allowed = [
    'places',
    'tracking_sessions',
    'location_samples',
    'routes',
    'attempts',
    'competitive_checkpoint_configs',
    'settings',
  ];
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) {
      return invalid(`Backup payload has an unexpected section "${key}".`);
    }
  }
  const places = checkList<BackupPlace>(input.places, PLACE_FIELDS, 'places');
  const sessions = checkList<BackupTrackingSession>(input.tracking_sessions, SESSION_FIELDS, 'tracking_sessions');
  const samples = checkList<BackupLocationSample>(input.location_samples, SAMPLE_FIELDS, 'location_samples');
  const routes = checkList<BackupRoute>(input.routes, ROUTE_FIELDS, 'routes');
  for (const [routeIndex, route] of routes.entries()) {
    route.reference_path = checkList<BackupRoutePoint>(
      route.reference_path,
      ROUTE_POINT_FIELDS,
      `routes[${routeIndex}].reference_path`,
    );
    route.checkpoints = checkList<BackupRouteCheckpoint>(
      route.checkpoints,
      ROUTE_CHECKPOINT_FIELDS,
      `routes[${routeIndex}].checkpoints`,
    );
  }
  const attempts = checkList<BackupAttempt>(input.attempts, ATTEMPT_FIELDS, 'attempts');
  for (const [attemptIndex, attempt] of attempts.entries()) {
    attempt.crossings = checkList<BackupAttemptCrossing>(
      attempt.crossings,
      CROSSING_FIELDS,
      `attempts[${attemptIndex}].crossings`,
    );
    attempt.segment_results = checkList<BackupAttemptSegmentResult>(
      attempt.segment_results,
      SEGMENT_RESULT_FIELDS,
      `attempts[${attemptIndex}].segment_results`,
    );
    if (attempt.start_correction != null) {
      attempt.start_correction = checkRecord(
        attempt.start_correction,
        START_CORRECTION_FIELDS,
        `attempts[${attemptIndex}].start_correction`,
      ) as BackupAttemptStartCorrection;
    }
  }
  const configs = checkList<BackupCompetitiveCheckpointConfig>(
    input.competitive_checkpoint_configs,
    COMPETITIVE_CONFIG_FIELDS,
    'competitive_checkpoint_configs',
  );
  for (const [configIndex, config] of configs.entries()) {
    config.checkpoints = checkList<BackupCompetitiveCheckpoint>(
      config.checkpoints,
      COMPETITIVE_CHECKPOINT_FIELDS,
      `competitive_checkpoint_configs[${configIndex}].checkpoints`,
    );
  }
  if (!isPlainObject(input.settings)) {
    return invalid('settings must be an object.');
  }
  const settings: BackupSettings = {};
  for (const [key, value] of Object.entries(input.settings)) {
    if (!(BACKUP_SETTING_KEYS as readonly string[]).includes(key)) {
      return invalid(`settings has an unexpected key "${key}".`);
    }
    if (typeof value !== 'string') {
      return invalid(`settings.${key} must be a string.`);
    }
    if (key === ACTIVE_TRANSPORTATION_MODE_KEY && !MODES(value)) {
      return invalid(`settings.${key} has an invalid value.`);
    }
    (settings as Record<string, string>)[key] = value;
  }

  assertUnique(places.map((item) => item.id), 'place id');
  assertUnique(sessions.map((item) => item.id), 'tracking session id');
  assertUnique(samples.map((item) => item.id), 'location sample id');
  assertUnique(routes.map((item) => item.id), 'route id');
  assertUnique(routes.map((item) => item.source_recording_id), 'route source recording');
  assertUnique(attempts.map((item) => item.id), 'attempt id');
  assertUnique(attempts.map((item) => item.session_id), 'attempt session');
  assertUnique(
    routes.flatMap((route) => route.checkpoints.map((item) => item.id)),
    'route checkpoint id',
  );
  assertUnique(
    attempts.flatMap((attempt) => attempt.crossings.map((item) => item.id)),
    'attempt crossing id',
  );
  assertUnique(configs.map((item) => item.id), 'competitive checkpoint config id');
  assertUnique(
    configs.map((item) => `${item.origin_place_id}|${item.destination_place_id}|${item.transportation_mode}|${item.version}`),
    'competitive checkpoint config version',
  );
  assertUnique(
    configs
      .filter((item) => item.status === 'current')
      .map((item) => `${item.origin_place_id}|${item.destination_place_id}|${item.transportation_mode}`),
    'current competitive checkpoint config',
  );
  for (const config of configs) {
    assertUnique(
      config.checkpoints.map((item) => item.checkpoint_id),
      'competitive checkpoint id',
    );
  }
  assertUnique(
    attempts.flatMap((attempt) => attempt.segment_results.map((item) => item.id)),
    'attempt segment result id',
  );
  assertUnique(
    attempts.flatMap((attempt) =>
      attempt.segment_results.map(
        (item) =>
          `${attempt.id}|${item.config_version}|${item.from_checkpoint_id ?? ''}|${item.to_checkpoint_id ?? ''}`,
      ),
    ),
    'attempt segment result pair',
  );

  const placeIds = new Set(places.map((item) => item.id));
  const sessionIds = new Set(sessions.map((item) => item.id));
  const routeIds = new Set(routes.map((item) => item.id));
  for (const config of configs) {
    for (const placeId of [config.origin_place_id, config.destination_place_id]) {
      if (!placeIds.has(placeId)) {
        broken(`Competitive checkpoint config ${config.id} references a missing place.`);
      }
    }
  }
  const configByPoolVersion = new Map(
    configs.map((item) => [
      `${item.origin_place_id}|${item.destination_place_id}|${item.transportation_mode}|${item.version}`,
      item,
    ]),
  );
  for (const sample of samples) {
    if (!sessionIds.has(sample.session_id)) {
      broken(`Location sample ${sample.id} references a missing tracking session.`);
    }
  }
  for (const route of routes) {
    if (!sessionIds.has(route.source_recording_id)) {
      broken(`Route ${route.id} references a missing source recording.`);
    }
  }
  for (const attempt of attempts) {
    if (!sessionIds.has(attempt.session_id)) {
      broken(`Attempt ${attempt.id} references a missing tracking session.`);
    }
    if (attempt.route_id != null && !routeIds.has(attempt.route_id)) {
      broken(`Attempt ${attempt.id} references a missing route.`);
    }
    for (const placeId of [attempt.origin_place_id, attempt.destination_place_id]) {
      if (placeId != null && !placeIds.has(placeId)) {
        broken(`Attempt ${attempt.id} references a missing place.`);
      }
    }
    if (
      attempt.started_at_ms != null &&
      attempt.finished_at_ms != null &&
      attempt.finished_at_ms < attempt.started_at_ms
    ) {
      invalid(`Attempt ${attempt.id} finishes before it starts.`);
    }
    if (attempt.started_at_ms == null && attempt.finished_at_ms != null) {
      invalid(`Attempt ${attempt.id} has a finish time but no start time.`);
    }
    if (attempt.kind === 'full') {
      if (attempt.start_checkpoint_id != null || attempt.checkpoint_config_version != null) {
        invalid(`Full attempt ${attempt.id} must not reference a start checkpoint.`);
      }
    } else {
      if (attempt.start_checkpoint_id == null || attempt.checkpoint_config_version == null) {
        invalid(`Partial attempt ${attempt.id} must name its start checkpoint and configuration version.`);
      }
      const config = configByPoolVersion.get(
        `${attempt.origin_place_id}|${attempt.destination_place_id}|${attempt.transportation_mode}|${attempt.checkpoint_config_version}`,
      );
      if (!config || !config.checkpoints.some((item) => item.checkpoint_id === attempt.start_checkpoint_id)) {
        broken(`Partial attempt ${attempt.id} references a missing competitive checkpoint.`);
      }
    }
    if (attempt.start_correction != null && attempt.kind !== 'full') {
      // Only a recorded full run can carry the overlay. Anything else about the evidence (it may
      // legitimately be unavailable after a later edit or re-timing) is judged at read time, never
      // by rejecting the user's backup.
      invalid(`Partial attempt ${attempt.id} must not have a start correction.`);
    }
    for (const result of attempt.segment_results) {
      if (
        result.status === 'valid' &&
        (result.started_at_ms == null || result.ended_at_ms == null || result.duration_ms == null)
      ) {
        invalid(`Segment result ${result.id} is valid but has no times.`);
      }
      if (result.status === 'unavailable' && result.unavailable_reason == null) {
        invalid(`Segment result ${result.id} is unavailable without a reason.`);
      }
      if (result.from_checkpoint_id == null && result.to_checkpoint_id == null) {
        invalid(`Segment result ${result.id} duplicates the official full-route result.`);
      }
    }
  }
  // Tracking session start/stop times come from the device wall clock, which can be corrected
  // backwards mid-recording. A stop-before-start ordering check here would make export fail for
  // real local history, so only the structural timestamp checks above apply to sessions.

  return {
    places,
    tracking_sessions: sessions,
    location_samples: samples,
    routes,
    attempts,
    competitive_checkpoint_configs: configs,
    settings,
  };
}

// ---------------------------------------------------------------------------------------------
// Parsing: unreadable/truncated -> wrong format -> version -> integrity -> migrate -> validate
// ---------------------------------------------------------------------------------------------

function isHexDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

/** Parses and fully validates a backup file without touching any database. */
export function parseBackup(text: string, options: ParseBackupOptions = {}): ParsedBackup {
  const currentVersion = options.currentVersion ?? CURRENT_BACKUP_FORMAT_VERSION;
  const migrations = options.migrations ?? BACKUP_MIGRATIONS;

  let raw: unknown;
  try {
    raw = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    throw new BackupError(
      'unreadable',
      'This file is not a complete backup. It may be truncated, corrupted or not a Red Light RNG backup.',
    );
  }
  if (!isPlainObject(raw) || raw.format !== BACKUP_FORMAT_ID) {
    throw new BackupError('wrong_format', 'This is not a Red Light RNG backup file.');
  }
  const version = raw.backup_format_version;
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
    throw new BackupError('wrong_format', 'This backup has no valid format version.');
  }
  if (version > currentVersion) {
    throw new BackupError(
      'unsupported_version',
      `This backup uses format version ${version}, which is newer than this app supports (version ${currentVersion}). Update the app to restore it.`,
    );
  }
  for (let step = version; step < currentVersion; step += 1) {
    if (!migrations[step]) {
      throw new BackupError(
        'unsupported_version',
        `Backup format version ${version} is no longer supported by this app.`,
      );
    }
  }

  const integrity = raw.integrity;
  if (
    !isPlainObject(integrity) ||
    integrity.algorithm !== BACKUP_INTEGRITY_ALGORITHM ||
    !isHexDigest(integrity.digest)
  ) {
    throw new BackupError('checksum_mismatch', 'This backup has no valid integrity check.');
  }
  const { integrity: _integrity, ...body } = raw;
  if (sha256Hex(canonicalStringify(body)) !== integrity.digest) {
    throw new BackupError(
      'checksum_mismatch',
      'The integrity check failed. The backup is corrupted or was modified.',
    );
  }

  const bodyKeys = [
    'format',
    'backup_format_version',
    'created_at_ms',
    'created_at_utc',
    'source',
    'counts',
    'payload',
  ];
  for (const key of Object.keys(body)) {
    if (!bodyKeys.includes(key)) {
      invalid(`Backup has an unexpected field "${key}".`);
    }
  }
  if (!isTimestamp(body.created_at_ms)) {
    invalid('Backup creation time is invalid.');
  }
  if (body.created_at_utc !== new Date(body.created_at_ms as number).toISOString()) {
    invalid('Backup creation time is inconsistent.');
  }
  const source = checkRecord(body.source, { app_version: isString, schema_version: isNonNegativeInt }, 'source');

  let payloadInput: unknown = body.payload;
  for (let step = version; step < currentVersion; step += 1) {
    payloadInput = migrations[step]!(payloadInput);
  }
  const payload = validateBackupPayload(payloadInput);
  const counts = countBackupRecords(payload);
  if (version === currentVersion && canonicalStringify(body.counts) !== canonicalStringify(counts)) {
    throw new BackupError('count_mismatch', 'The record counts in the backup do not match its contents.');
  }

  return {
    payload,
    preview: {
      formatVersion: version,
      createdAtMs: body.created_at_ms as number,
      appVersion: source.app_version as string,
      schemaVersion: source.schema_version as number,
      counts,
      migratedFromVersion: version === currentVersion ? null : version,
    },
  };
}
