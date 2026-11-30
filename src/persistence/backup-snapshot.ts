import {
  BACKUP_SETTING_KEYS,
  serializeBackup,
  type BackupAttempt,
  type BackupAttemptCrossing,
  type BackupAttemptSegmentResult,
  type BackupAttemptStartCorrection,
  type BackupCompetitiveCheckpoint,
  type BackupCompetitiveCheckpointConfig,
  type BackupLocationSample,
  type BackupPayload,
  type BackupPlace,
  type BackupRoute,
  type BackupSettings,
  type BackupTrackingSession,
} from './backup-format';
import { CURRENT_SCHEMA_VERSION } from './schema';
import { runIsolated, type SqlExecutor } from './sql-executor';

/**
 * Every column of every durable table, and what the backup does with it. A test compares this map to
 * the real migrated schema, so a future column cannot silently drop out of backups: it must be
 * exported here or explicitly excluded with a reason.
 */
const RECALC_EXCLUDED =
  'excluded: local operational state of the manual history recalculation (job/staging/checkpoint); never exported, wiped by restore';

export const BACKUP_SCHEMA_COVERAGE: Record<string, Record<string, string>> = {
  place: {
    id: 'places[].id',
    name: 'places[].name',
    latitude: 'places[].latitude',
    longitude: 'places[].longitude',
    radius_meters:
      'excluded: legacy single-radius column (pre schema v12); mirrors departure_radius_meters, which is exported',
    departure_radius_meters: 'places[].departure_radius_meters',
    arrival_radius_meters: 'places[].arrival_radius_meters',
    status: 'places[].status',
    created_at_ms: 'places[].created_at_ms',
  },
  tracking_session: {
    id: 'tracking_sessions[].id',
    started_at_ms: 'tracking_sessions[].started_at_ms',
    stopped_at_ms: 'tracking_sessions[].stopped_at_ms',
    is_active: 'tracking_sessions[].is_active',
    purpose: 'tracking_sessions[].purpose',
    capture_outcome: 'tracking_sessions[].capture_outcome',
    review_disposition: 'tracking_sessions[].review_disposition',
    background_permission_confirmed: 'tracking_sessions[].background_permission_confirmed',
  },
  location_sample: {
    id: 'location_samples[].id',
    session_id: 'location_samples[].session_id',
    recorded_at_ms: 'location_samples[].recorded_at_ms',
    latitude: 'location_samples[].latitude',
    longitude: 'location_samples[].longitude',
    horizontal_accuracy_meters: 'location_samples[].horizontal_accuracy_meters',
    speed_meters_per_second: 'location_samples[].speed_meters_per_second',
    heading_degrees: 'location_samples[].heading_degrees',
  },
  route: {
    id: 'routes[].id',
    name: 'routes[].name',
    transportation_mode: 'routes[].transportation_mode',
    created_at_ms: 'routes[].created_at_ms',
    source_recording_id: 'routes[].source_recording_id',
    start_latitude: 'routes[].start_latitude',
    start_longitude: 'routes[].start_longitude',
    start_radius_meters: 'routes[].start_radius_meters',
    finish_latitude: 'routes[].finish_latitude',
    finish_longitude: 'routes[].finish_longitude',
    finish_radius_meters: 'routes[].finish_radius_meters',
    start_progress_m: 'routes[].start_progress_m',
    finish_progress_m: 'routes[].finish_progress_m',
    status: 'routes[].status',
    kind: 'routes[].kind',
    cluster_signature: 'routes[].cluster_signature',
    classification_version: 'routes[].classification_version',
  },
  route_reference_point: {
    route_id: 'implicit: nested under routes[]',
    seq: 'implicit: routes[].reference_path array order',
    latitude: 'routes[].reference_path[].latitude',
    longitude: 'routes[].reference_path[].longitude',
  },
  route_checkpoint: {
    id: 'routes[].checkpoints[].id',
    route_id: 'implicit: nested under routes[]',
    name: 'routes[].checkpoints[].name',
    progress_m: 'routes[].checkpoints[].progress_m',
  },
  attempt: {
    id: 'attempts[].id',
    route_id: 'attempts[].route_id',
    origin_place_id: 'attempts[].origin_place_id',
    destination_place_id: 'attempts[].destination_place_id',
    transportation_mode: 'attempts[].transportation_mode',
    session_id: 'attempts[].session_id',
    lifecycle: 'attempts[].lifecycle',
    validity: 'attempts[].validity',
    armed_at_ms: 'attempts[].armed_at_ms',
    started_at_ms: 'attempts[].started_at_ms',
    finished_at_ms: 'attempts[].finished_at_ms',
    started_utc_offset_minutes: 'attempts[].started_utc_offset_minutes',
    started_timezone_id: 'attempts[].started_timezone_id',
    started_local_time_source: 'attempts[].started_local_time_source',
    result_acknowledged: 'attempts[].result_acknowledged',
    hidden_incomplete: 'attempts[].hidden_incomplete',
    reconciliation_status: 'attempts[].reconciliation_status',
    reconciliation_version: 'attempts[].reconciliation_version',
    kind: 'attempts[].kind',
    start_checkpoint_id: 'attempts[].start_checkpoint_id',
    checkpoint_config_version: 'attempts[].checkpoint_config_version',
  },
  competitive_checkpoint_config: {
    id: 'competitive_checkpoint_configs[].id',
    origin_place_id: 'competitive_checkpoint_configs[].origin_place_id',
    destination_place_id: 'competitive_checkpoint_configs[].destination_place_id',
    transportation_mode: 'competitive_checkpoint_configs[].transportation_mode',
    version: 'competitive_checkpoint_configs[].version',
    status: 'competitive_checkpoint_configs[].status',
    created_at_ms: 'competitive_checkpoint_configs[].created_at_ms',
  },
  competitive_checkpoint: {
    config_id: 'implicit: nested under competitive_checkpoint_configs[]',
    checkpoint_id: 'competitive_checkpoint_configs[].checkpoints[].checkpoint_id',
    seq: 'implicit: competitive_checkpoint_configs[].checkpoints array order',
    name: 'competitive_checkpoint_configs[].checkpoints[].name',
    latitude: 'competitive_checkpoint_configs[].checkpoints[].latitude',
    longitude: 'competitive_checkpoint_configs[].checkpoints[].longitude',
    radius_meters: 'competitive_checkpoint_configs[].checkpoints[].radius_meters',
  },
  attempt_start_correction: {
    attempt_id: 'implicit: nested under attempts[]',
    checkpoint_id: 'attempts[].start_correction.checkpoint_id',
    checkpoint_name: 'attempts[].start_correction.checkpoint_name',
    checkpoint_latitude: 'attempts[].start_correction.checkpoint_latitude',
    checkpoint_longitude: 'attempts[].start_correction.checkpoint_longitude',
    checkpoint_radius_meters: 'attempts[].start_correction.checkpoint_radius_meters',
    config_version: 'attempts[].start_correction.config_version',
    derivation_version: 'attempts[].start_correction.derivation_version',
    crossing_at_ms: 'attempts[].start_correction.crossing_at_ms',
    created_at_ms: 'attempts[].start_correction.created_at_ms',
  },
  attempt_segment_result: {
    id: 'attempts[].segment_results[].id',
    attempt_id: 'implicit: nested under attempts[]',
    config_version: 'attempts[].segment_results[].config_version',
    derivation_version: 'attempts[].segment_results[].derivation_version',
    from_checkpoint_id: 'attempts[].segment_results[].from_checkpoint_id',
    to_checkpoint_id: 'attempts[].segment_results[].to_checkpoint_id',
    status: 'attempts[].segment_results[].status',
    unavailable_reason: 'attempts[].segment_results[].unavailable_reason',
    started_at_ms: 'attempts[].segment_results[].started_at_ms',
    ended_at_ms: 'attempts[].segment_results[].ended_at_ms',
    duration_ms: 'attempts[].segment_results[].duration_ms',
    derived_at_ms: 'attempts[].segment_results[].derived_at_ms',
  },
  attempt_checkpoint_crossing: {
    id: 'attempts[].crossings[].id',
    attempt_id: 'implicit: nested under attempts[]',
    checkpoint_id: 'attempts[].crossings[].checkpoint_id',
    checkpoint_name: 'attempts[].crossings[].checkpoint_name',
    checkpoint_progress_m: 'attempts[].crossings[].checkpoint_progress_m',
    crossed_at_ms: 'attempts[].crossings[].crossed_at_ms',
  },
  recalc_job: Object.fromEntries(
    [
      'id',
      'slot',
      'status',
      'places_fingerprint',
      'created_at_ms',
      'updated_at_ms',
      'completed_at_ms',
      'candidate_count',
      'pre_skipped_missing_place',
      'pre_skipped_no_trace',
      'checkpoint_processed',
      'message',
      'kind',
      'scope_json',
    ].map((column) => [column, RECALC_EXCLUDED]),
  ),
  recalc_job_item: Object.fromEntries(
    [
      'job_id',
      'attempt_id',
      'seq',
      'state',
      'detail',
      'base_started_at_ms',
      'base_finished_at_ms',
      'staged_json',
      'staged_segments_json',
    ].map((column) => [column, RECALC_EXCLUDED]),
  ),
  app_setting: {
    key: `settings: only keys ${BACKUP_SETTING_KEYS.join(', ')}`,
    value: `settings: only keys ${BACKUP_SETTING_KEYS.join(', ')}`,
  },
};

/** app_setting keys that are deliberately not exported, with the reason. */
export const BACKUP_EXCLUDED_SETTING_KEYS: Record<string, string> = {
  path_variant_recompute_fingerprint:
    'Recomputable cache key for path-variant discovery. Restore clears it so discovery recomputes.',
};

type Row = Record<string, string | number | null>;

async function readPayload(sql: SqlExecutor): Promise<BackupPayload> {
  const places = await sql.getAll<BackupPlace>(
    `SELECT id, name, latitude, longitude, departure_radius_meters, arrival_radius_meters,
            status, created_at_ms
     FROM place ORDER BY id`,
  );
  const sessions = await sql.getAll<BackupTrackingSession>(
    `SELECT id, started_at_ms, stopped_at_ms, is_active, purpose, capture_outcome,
            review_disposition, background_permission_confirmed
     FROM tracking_session ORDER BY id`,
  );
  const samples = await sql.getAll<BackupLocationSample>(
    `SELECT id, session_id, recorded_at_ms, latitude, longitude,
            horizontal_accuracy_meters, speed_meters_per_second, heading_degrees
     FROM location_sample ORDER BY session_id, recorded_at_ms, id`,
  );
  const routeRows = await sql.getAll<Row>(
    `SELECT id, name, transportation_mode, created_at_ms, source_recording_id,
            start_latitude, start_longitude, start_radius_meters,
            finish_latitude, finish_longitude, finish_radius_meters,
            start_progress_m, finish_progress_m, status, kind, cluster_signature,
            classification_version
     FROM route ORDER BY id`,
  );
  const pointRows = await sql.getAll<{ route_id: string; latitude: number; longitude: number }>(
    `SELECT route_id, latitude, longitude FROM route_reference_point ORDER BY route_id, seq`,
  );
  const checkpointRows = await sql.getAll<{ id: string; route_id: string; name: string; progress_m: number }>(
    `SELECT id, route_id, name, progress_m FROM route_checkpoint ORDER BY route_id, progress_m, id`,
  );
  const attemptRows = await sql.getAll<Row>(
    `SELECT id, route_id, origin_place_id, destination_place_id, transportation_mode, session_id,
            lifecycle, validity, armed_at_ms, started_at_ms, finished_at_ms,
            started_utc_offset_minutes, started_timezone_id, started_local_time_source,
            result_acknowledged, hidden_incomplete, reconciliation_status, reconciliation_version,
            kind, start_checkpoint_id, checkpoint_config_version
     FROM attempt ORDER BY id`,
  );
  const crossingRows = await sql.getAll<BackupAttemptCrossing & { attempt_id: string }>(
    `SELECT id, attempt_id, checkpoint_id, checkpoint_name, checkpoint_progress_m, crossed_at_ms
     FROM attempt_checkpoint_crossing ORDER BY attempt_id, crossed_at_ms, checkpoint_progress_m, id`,
  );
  const segmentRows = await sql.getAll<BackupAttemptSegmentResult & { attempt_id: string }>(
    `SELECT id, attempt_id, config_version, derivation_version, from_checkpoint_id, to_checkpoint_id,
            status, unavailable_reason, started_at_ms, ended_at_ms, duration_ms, derived_at_ms
     FROM attempt_segment_result ORDER BY attempt_id, id`,
  );
  const correctionRows = await sql.getAll<BackupAttemptStartCorrection & { attempt_id: string }>(
    `SELECT attempt_id, checkpoint_id, checkpoint_name, checkpoint_latitude, checkpoint_longitude,
            checkpoint_radius_meters, config_version, derivation_version, crossing_at_ms, created_at_ms
     FROM attempt_start_correction ORDER BY attempt_id`,
  );
  const configRows = await sql.getAll<Omit<BackupCompetitiveCheckpointConfig, 'checkpoints'>>(
    `SELECT id, origin_place_id, destination_place_id, transportation_mode, version, status, created_at_ms
     FROM competitive_checkpoint_config
     ORDER BY origin_place_id, destination_place_id, transportation_mode, version`,
  );
  const checkpointConfigRows = await sql.getAll<BackupCompetitiveCheckpoint & { config_id: string }>(
    `SELECT config_id, checkpoint_id, name, latitude, longitude, radius_meters
     FROM competitive_checkpoint ORDER BY config_id, seq, checkpoint_id`,
  );
  const settingRows = await sql.getAll<{ key: string; value: string }>(
    `SELECT key, value FROM app_setting ORDER BY key`,
  );

  const pointsByRoute = new Map<string, { latitude: number; longitude: number }[]>();
  for (const row of pointRows) {
    const list = pointsByRoute.get(row.route_id) ?? [];
    list.push({ latitude: row.latitude, longitude: row.longitude });
    pointsByRoute.set(row.route_id, list);
  }
  const checkpointsByRoute = new Map<string, { id: string; name: string; progress_m: number }[]>();
  for (const row of checkpointRows) {
    const list = checkpointsByRoute.get(row.route_id) ?? [];
    list.push({ id: row.id, name: row.name, progress_m: row.progress_m });
    checkpointsByRoute.set(row.route_id, list);
  }
  const crossingsByAttempt = new Map<string, BackupAttemptCrossing[]>();
  for (const { attempt_id: attemptId, ...crossing } of crossingRows) {
    const list = crossingsByAttempt.get(attemptId) ?? [];
    list.push(crossing);
    crossingsByAttempt.set(attemptId, list);
  }

  const segmentsByAttempt = new Map<string, BackupAttemptSegmentResult[]>();
  for (const { attempt_id: attemptId, ...result } of segmentRows) {
    const list = segmentsByAttempt.get(attemptId) ?? [];
    list.push(result);
    segmentsByAttempt.set(attemptId, list);
  }
  const correctionByAttempt = new Map<string, BackupAttemptStartCorrection>();
  for (const { attempt_id: attemptId, ...correction } of correctionRows) {
    correctionByAttempt.set(attemptId, correction);
  }
  const checkpointsByConfig = new Map<string, BackupCompetitiveCheckpoint[]>();
  for (const { config_id: configId, ...checkpoint } of checkpointConfigRows) {
    const list = checkpointsByConfig.get(configId) ?? [];
    list.push(checkpoint);
    checkpointsByConfig.set(configId, list);
  }

  const settings: BackupSettings = {};
  for (const row of settingRows) {
    if ((BACKUP_SETTING_KEYS as readonly string[]).includes(row.key)) {
      (settings as Record<string, string>)[row.key] = row.value;
    }
  }

  return {
    places,
    tracking_sessions: sessions,
    location_samples: samples,
    routes: routeRows.map(
      (row) =>
        ({
          ...row,
          reference_path: pointsByRoute.get(row.id as string) ?? [],
          checkpoints: checkpointsByRoute.get(row.id as string) ?? [],
        }) as unknown as BackupRoute,
    ),
    attempts: attemptRows.map(
      (row) =>
        ({
          ...row,
          crossings: crossingsByAttempt.get(row.id as string) ?? [],
          segment_results: segmentsByAttempt.get(row.id as string) ?? [],
          start_correction: correctionByAttempt.get(row.id as string) ?? null,
        }) as unknown as BackupAttempt,
    ),
    competitive_checkpoint_configs: configRows.map((row) => ({
      ...row,
      checkpoints: checkpointsByConfig.get(row.id) ?? [],
    })),
    settings,
  };
}

/**
 * Reads every durable table inside one isolated read transaction, so relations and counts describe a
 * single database state even while the app keeps running. Read-only: the database is never modified,
 * so a failed export leaves local data untouched.
 */
export function readBackupSnapshot(sql: SqlExecutor): Promise<BackupPayload> {
  return runIsolated(sql, (tx) => readPayload(tx));
}

export type ExportBackupInput = {
  nowMs: number;
  appVersion: string;
};

export type ExportedBackup = {
  text: string;
  createdAtMs: number;
  payload: BackupPayload;
};

export async function exportBackup(sql: SqlExecutor, input: ExportBackupInput): Promise<ExportedBackup> {
  const payload = await readBackupSnapshot(sql);
  const text = serializeBackup(payload, {
    createdAtMs: input.nowMs,
    source: { app_version: input.appVersion, schema_version: CURRENT_SCHEMA_VERSION },
  });
  return { text, createdAtMs: input.nowMs, payload };
}
