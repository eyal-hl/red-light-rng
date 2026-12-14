export const LOCATION_SPIKE_SCHEMA = `
CREATE TABLE IF NOT EXISTS tracking_session (
  id TEXT PRIMARY KEY NOT NULL,
  started_at_ms INTEGER NOT NULL,
  stopped_at_ms INTEGER,
  is_active INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS location_sample (
  id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT NOT NULL,
  recorded_at_ms INTEGER NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  horizontal_accuracy_meters REAL,
  speed_meters_per_second REAL,
  heading_degrees REAL,
  FOREIGN KEY (session_id) REFERENCES tracking_session(id)
);

CREATE INDEX IF NOT EXISTS idx_location_sample_session_time
  ON location_sample(session_id, recorded_at_ms);
`;

export const CURRENT_SCHEMA_VERSION = 16;

export type AttemptRow = {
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
  /** 'full' | 'partial' (schema v14; legacy rows are 'full'). */
  kind: string;
  start_checkpoint_id: string | null;
  checkpoint_config_version: number | null;
};

export type AttemptCheckpointCrossingRow = {
  id: string;
  attempt_id: string;
  checkpoint_id: string;
  checkpoint_name: string;
  checkpoint_progress_m: number;
  crossed_at_ms: number;
};

export type LocationSampleRow = {
  id: string;
  session_id: string;
  recorded_at_ms: number;
  latitude: number;
  longitude: number;
  horizontal_accuracy_meters: number | null;
  speed_meters_per_second: number | null;
  heading_degrees: number | null;
};

export type TrackingSessionRow = {
  id: string;
  started_at_ms: number;
  stopped_at_ms: number | null;
  is_active: number;
  purpose: string;
  capture_outcome: string;
  review_disposition: string;
  last_sample_at_ms: number | null;
  background_permission_confirmed: number;
};

export type RouteRow = {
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
};

export type PlaceRow = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  /** Legacy single-radius column kept for NOT NULL compatibility; mirrors departure_radius_meters. */
  radius_meters: number;
  departure_radius_meters: number;
  arrival_radius_meters: number;
  status: string;
  created_at_ms: number;
};

export type AppSettingRow = {
  key: string;
  value: string;
};

export type RouteCheckpointRow = {
  id: string;
  route_id: string;
  name: string;
  progress_m: number;
};

export type RouteReferencePointRow = {
  route_id: string;
  seq: number;
  latitude: number;
  longitude: number;
};

export function mapLocationSampleRow(row: LocationSampleRow) {
  return {
    id: row.id,
    sessionId: row.session_id,
    recordedAtMs: row.recorded_at_ms,
    latitude: row.latitude,
    longitude: row.longitude,
    horizontalAccuracyMeters: row.horizontal_accuracy_meters,
    speedMetersPerSecond: row.speed_meters_per_second,
    headingDegrees: row.heading_degrees,
  };
}

export const SESSION_SELECT = `
SELECT
  s.id,
  s.started_at_ms,
  s.stopped_at_ms,
  s.is_active,
  s.purpose,
  s.capture_outcome,
  s.review_disposition,
  s.background_permission_confirmed,
  (
    SELECT MAX(p.recorded_at_ms)
    FROM location_sample p
    WHERE p.session_id = s.id
  ) AS last_sample_at_ms
FROM tracking_session s
`;

export type RecalcJobRow = {
  id: string;
  slot: number;
  status: string;
  places_fingerprint: string;
  created_at_ms: number;
  updated_at_ms: number;
  completed_at_ms: number | null;
  candidate_count: number;
  pre_skipped_missing_place: number;
  pre_skipped_no_trace: number;
  checkpoint_processed: number;
  message: string | null;
  /** 'history' | 'segments' (schema v15). */
  kind: string;
  scope_json: string | null;
};

export type RecalcJobItemRow = {
  job_id: string;
  attempt_id: string;
  seq: number;
  state: string;
  detail: string | null;
  base_started_at_ms: number | null;
  base_finished_at_ms: number | null;
  staged_json: string | null;
  staged_segments_json: string | null;
};

export type CompetitiveCheckpointConfigRow = {
  id: string;
  origin_place_id: string;
  destination_place_id: string;
  transportation_mode: string;
  version: number;
  status: string;
  created_at_ms: number;
};

export type CompetitiveCheckpointRow = {
  config_id: string;
  checkpoint_id: string;
  seq: number;
  name: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
};

export type AttemptSegmentResultRow = {
  id: string;
  attempt_id: string;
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

/** Post-run competitive start correction overlay (schema v16): one durable row per corrected attempt. */
export type AttemptStartCorrectionRow = {
  attempt_id: string;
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
