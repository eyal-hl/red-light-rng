import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { attemptKind, competitiveElapsedMs, isJourneyCompetitive, officialTimeMs, storedAttemptKind, type Attempt } from '../src/domain/attempt';
import { sha256Hex } from '../src/domain/sha256';
import type { AttemptStartCorrection } from '../src/domain/start-correction';
import type { AttemptStore } from '../src/persistence/attempt-store';
import { StartCorrectionConflictError } from '../src/persistence/attempt-store';
import {
  BackupError,
  BACKUP_MIGRATIONS,
  canonicalStringify,
  CURRENT_BACKUP_FORMAT_VERSION,
  parseBackup,
} from '../src/persistence/backup-format';
import { BACKUP_SCHEMA_COVERAGE, exportBackup } from '../src/persistence/backup-snapshot';
import { MemoryAttemptStore } from '../src/persistence/memory-attempt-store';
import { applyMigrations, MIGRATIONS } from '../src/persistence/migrations';
import { CURRENT_SCHEMA_VERSION, LOCATION_SPIKE_SCHEMA } from '../src/persistence/schema';
import { SqliteAttemptStore } from '../src/persistence/sqlite-attempt-store';
import { restoreBackupPayload } from '../src/product/backup-restore';
import {
  BASE_MS,
  dumpDatabase,
  openMigratedDb,
  seedRepresentativeHistory,
} from './helpers/backup-fixtures';
import { createMemorySqlExecutor } from './helpers/node-sql-executor';
import { DESTINATION, fullAttempt, ORIGIN, partialAttempt, T0 } from './helpers/segments';
import { SqlitePlaceStore } from '../src/persistence/sqlite-place-store';

const NOW = BASE_MS + 9_000_000;

export function correctionFor(attemptId: string, overrides: Partial<AttemptStartCorrection> = {}): AttemptStartCorrection {
  return {
    attemptId,
    checkpointId: 'b',
    checkpointName: 'B',
    checkpointLatitude: 32.0813,
    checkpointLongitude: 34.78,
    checkpointRadiusMeters: 20,
    configVersion: 1,
    derivationVersion: 1,
    crossingAtMs: T0 + 25_000,
    createdAtMs: T0 + 100_000,
    ...overrides,
  };
}

async function makeStore(kind: 'memory' | 'sqlite'): Promise<{ store: AttemptStore; seed(attempt: Attempt): Promise<void> }> {
  if (kind === 'memory') {
    const store = new MemoryAttemptStore();
    return { store, seed: (attempt) => store.saveAttempt(attempt) };
  }
  const sql = createMemorySqlExecutor();
  await applyMigrations(sql, T0);
  const places = new SqlitePlaceStore(async () => sql);
  await places.createPlace(ORIGIN);
  await places.createPlace(DESTINATION);
  const store = new SqliteAttemptStore(async () => sql);
  return {
    store,
    async seed(attempt) {
      await sql.run(
        `INSERT OR IGNORE INTO tracking_session (id, started_at_ms, stopped_at_ms, is_active, purpose, capture_outcome, review_disposition)
         VALUES (?, 1, 2, 0, 'attempt', 'finished', 'saved')`,
        [attempt.sessionId],
      );
      await store.saveAttempt(attempt);
    },
  };
}

for (const kind of ['memory', 'sqlite'] as const) {
  describe(`start correction attempt store [${kind}] (#81)`, () => {
    it('overlays the effective kind: corrected leaves the full list, joins partial, stays recorded_full, all', async () => {
      const { store, seed } = await makeStore(kind);
      await seed(fullAttempt({ id: 'plain', sessionId: 's-plain' }));
      await seed(fullAttempt({ id: 'fixed', sessionId: 's-fixed', armedAtMs: T0 }));
      await seed(partialAttempt('b', T0 + 1000, T0 + 9000, { id: 'real-partial', sessionId: 's-partial' }));
      await store.saveStartCorrection(correctionFor('fixed'));

      const ids = async (filter?: 'full' | 'partial' | 'recorded_full' | 'all') =>
        (await store.listAttempts(filter ? { kind: filter } : undefined)).map((a) => a.id).sort();
      assert.deepEqual(await ids(), ['plain'], 'default (full-route) list excludes the corrected attempt');
      assert.deepEqual(await ids('full'), ['plain']);
      assert.deepEqual(await ids('partial'), ['fixed', 'real-partial']);
      assert.deepEqual(await ids('recorded_full'), ['fixed', 'plain']);
      assert.deepEqual(await ids('all'), ['fixed', 'plain', 'real-partial']);
      const journey = await store.listAttemptsForJourney('a', 'c', 'scooter');
      assert.deepEqual(journey.map((a) => a.id), ['plain']);

      const fixed = (await store.getAttempt('fixed'))!;
      assert.equal(storedAttemptKind(fixed), 'full', 'stored kind is untouched');
      assert.equal(attemptKind(fixed), 'partial', 'the one canonical effective kind');
      assert.equal(isJourneyCompetitive(fixed), false);
      assert.equal(fixed.startCorrection!.checkpointId, 'b');
      assert.equal(officialTimeMs(fixed), 65_000, 'official full elapsed time is preserved');
      assert.equal(competitiveElapsedMs(fixed), 70_000 - 25_000);
      assert.equal(fixed.startedAtMs, T0 + 5000, 'observed start is preserved');
    });

    it('saveAttempt never writes or clears the correction (no silent revert by a stale copy)', async () => {
      const { store, seed } = await makeStore(kind);
      await seed(fullAttempt({ id: 'fixed', sessionId: 's-fixed' }));
      const before = (await store.getAttempt('fixed'))!;
      await store.saveStartCorrection(correctionFor('fixed'));
      await store.saveAttempt({ ...before, resultAcknowledged: false, startCorrection: null });
      assert.ok((await store.getAttempt('fixed'))!.startCorrection, 'correction survived a stale save');
      await store.saveAttempt({ ...before, startCorrection: correctionFor('fixed', { checkpointId: 'zzz' }) });
      assert.equal((await store.getAttempt('fixed'))!.startCorrection!.checkpointId, 'b', 'a save cannot write one either');
    });

    it('keeps one correction per attempt, refuses ineligible attempts and reverts losslessly', async () => {
      const { store, seed } = await makeStore(kind);
      await seed(fullAttempt({ id: 'fixed', sessionId: 's-fixed' }));
      await seed(fullAttempt({ id: 'dnf', sessionId: 's-dnf', lifecycle: 'ended', validity: 'unranked', finishedAtMs: null }));
      await seed(partialAttempt('b', T0 + 1000, T0 + 9000, { id: 'real-partial', sessionId: 's-partial' }));
      await store.saveStartCorrection(correctionFor('fixed'));
      await assert.rejects(() => store.saveStartCorrection(correctionFor('fixed')), StartCorrectionConflictError);
      await assert.rejects(() => store.saveStartCorrection(correctionFor('dnf')), StartCorrectionConflictError);
      await assert.rejects(() => store.saveStartCorrection(correctionFor('real-partial')), StartCorrectionConflictError);
      await assert.rejects(() => store.saveStartCorrection(correctionFor('missing')), StartCorrectionConflictError);
      assert.deepEqual(await store.getStartCorrection('fixed'), correctionFor('fixed'));

      assert.equal(await store.clearStartCorrection('fixed'), true);
      assert.equal(await store.clearStartCorrection('fixed'), false, 'second revert is a no-op');
      const restored = (await store.getAttempt('fixed'))!;
      assert.equal(restored.startCorrection ?? null, null);
      assert.equal(attemptKind(restored), 'full');
      assert.equal(officialTimeMs(restored), 65_000);
      assert.equal((await store.listAttempts({ kind: 'all' })).filter((a) => a.id === 'fixed').length, 1, 'no duplicates');
    });

    it('deleting an attempt deletes its correction', async () => {
      const { store, seed } = await makeStore(kind);
      await seed(fullAttempt({ id: 'fixed', sessionId: 's-fixed' }));
      await store.saveStartCorrection(correctionFor('fixed'));
      await store.deleteAttempt('fixed');
      assert.equal(await store.getStartCorrection('fixed'), null);
    });

    it('reconciliation queries still see a corrected attempt (it is a recorded full run)', async () => {
      const { store, seed } = await makeStore(kind);
      await seed(fullAttempt({ id: 'fixed', sessionId: 's-fixed', reconciliationStatus: 'pending', reconciliationVersion: 0 }));
      await store.saveStartCorrection(correctionFor('fixed'));
      assert.deepEqual((await store.listAttemptsNeedingReconciliation(99)).map((a) => a.id), ['fixed']);
    });
  });
}

describe('schema v16 start correction migration (#81)', () => {
  it('is the latest migration and is additive: no existing row is rewritten', async () => {
    assert.equal(CURRENT_SCHEMA_VERSION, 16);
    assert.equal(MIGRATIONS[MIGRATIONS.length - 1]!.version, 16);
    const sql = createMemorySqlExecutor();
    await sql.exec('PRAGMA foreign_keys = ON;');
    await sql.exec(LOCATION_SPIKE_SCHEMA);
    await sql.exec('PRAGMA user_version = 0');
    for (const migration of MIGRATIONS.filter((item) => item.version <= 15)) {
      await migration.up(sql, 1_000);
    }
    await sql.exec('PRAGMA user_version = 15');
    await sql.run(
      `INSERT INTO place (id, name, latitude, longitude, radius_meters, departure_radius_meters, arrival_radius_meters, status, created_at_ms)
       VALUES ('home', 'Home', 32.08, 34.78, 30, 30, 30, 'active', 1)`,
    );
    const before = await dumpDatabase(sql);
    await applyMigrations(sql, 5_000);
    assert.equal((await sql.getFirst<{ user_version: number }>('PRAGMA user_version'))!.user_version, 16);
    const after = await dumpDatabase(sql);
    for (const table of Object.keys(before)) {
      assert.deepEqual(after[table], before[table], `${table} untouched`);
    }
    assert.deepEqual(await sql.getAll('SELECT * FROM attempt_start_correction'), []);
    // The attempt FK cascades.
    await sql.run(`INSERT INTO tracking_session (id, started_at_ms, is_active, purpose) VALUES ('s', 1, 0, 'attempt')`);
    await sql.run(
      `INSERT INTO attempt (id, origin_place_id, destination_place_id, transportation_mode, session_id, lifecycle, validity, armed_at_ms)
       VALUES ('x', 'home', 'home', 'scooter', 's', 'completed', 'valid', 1)`,
    );
    await sql.run(
      `INSERT INTO attempt_start_correction VALUES ('x', 'b', 'B', 1, 2, 20, 1, 1, 5.5, 9)`,
    );
    await sql.run(`DELETE FROM attempt WHERE id = 'x'`);
    assert.deepEqual(await sql.getAll('SELECT * FROM attempt_start_correction'), []);
  });
});

function resign(document: Record<string, unknown>): string {
  const { integrity: _ignored, ...body } = document;
  return canonicalStringify({
    ...body,
    integrity: { algorithm: 'sha256', digest: sha256Hex(canonicalStringify(body)) },
  });
}

describe('backup format 4: start correction (#81)', () => {
  it('declares format 4, adapts 3 -> 4 and covers the new table column by column', () => {
    assert.equal(CURRENT_BACKUP_FORMAT_VERSION, 4);
    assert.ok(BACKUP_MIGRATIONS[3]);
    const covered = BACKUP_SCHEMA_COVERAGE.attempt_start_correction!;
    for (const column of [
      'attempt_id',
      'checkpoint_id',
      'checkpoint_name',
      'checkpoint_latitude',
      'checkpoint_longitude',
      'checkpoint_radius_meters',
      'config_version',
      'derivation_version',
      'crossing_at_ms',
      'created_at_ms',
    ]) {
      assert.ok(covered[column], `${column} must be covered (DEC-013)`);
    }
  });

  it('round-trips a correction byte-for-byte through export and restore, and restore replaces it', async () => {
    const source = await openMigratedDb();
    await seedRepresentativeHistory(source);
    await new SqliteAttemptStore(async () => source).saveStartCorrection(
      correctionFor('attempt-complete', { crossingAtMs: BASE_MS + 100_000.5 }),
    );
    const exported = await exportBackup(source, { nowMs: NOW, appVersion: '0.1.0' });
    const document = JSON.parse(exported.text);
    assert.equal(document.counts.attempt_start_corrections, 1);
    assert.equal(
      document.payload.attempts.find((a: any) => a.id === 'attempt-complete').start_correction.crossing_at_ms,
      BASE_MS + 100_000.5,
    );
    assert.equal(document.payload.attempts.find((a: any) => a.id === 'attempt-tz').start_correction, null);

    const target = await openMigratedDb();
    await restoreBackupPayload(target, parseBackup(exported.text).payload);
    assert.deepEqual((await dumpDatabase(target)).attempt_start_correction, (await dumpDatabase(source)).attempt_start_correction);
    assert.equal((await exportBackup(target, { nowMs: NOW, appVersion: '0.1.0' })).text, exported.text);

    const clean = await openMigratedDb();
    await seedRepresentativeHistory(clean);
    const plain = parseBackup((await exportBackup(clean, { nowMs: NOW, appVersion: '0.1.0' })).text);
    await restoreBackupPayload(target, plain.payload);
    assert.deepEqual((await dumpDatabase(target)).attempt_start_correction, [], 'restore replaced, not merged');
  });

  it('imports a format 3 backup with every attempt on its original start', async () => {
    const source = await openMigratedDb();
    await seedRepresentativeHistory(source);
    const current = JSON.parse((await exportBackup(source, { nowMs: NOW, appVersion: '0.1.0' })).text);
    const legacy = structuredClone(current);
    legacy.backup_format_version = 3;
    legacy.source.schema_version = 15;
    legacy.payload.attempts = legacy.payload.attempts.map((attempt: Record<string, unknown>) => {
      const { start_correction: _removed, ...rest } = attempt;
      return rest;
    });
    delete legacy.counts.attempt_start_corrections;
    const parsed = parseBackup(resign(legacy));
    assert.equal(parsed.preview.migratedFromVersion, 3);
    assert.ok(parsed.payload.attempts.every((a) => a.start_correction === null));
    assert.deepEqual(parsed.payload.attempts, current.payload.attempts);
  });

  it('rejects a correction on a partial attempt but never rejects stale evidence', async () => {
    const source = await openMigratedDb();
    await seedRepresentativeHistory(source);
    await new SqliteAttemptStore(async () => source).saveStartCorrection(correctionFor('attempt-complete'));
    const current = JSON.parse((await exportBackup(source, { nowMs: NOW, appVersion: '0.1.0' })).text);

    const bad = structuredClone(current);
    bad.payload.attempts.find((a: any) => a.id === 'attempt-complete').kind = 'partial';
    bad.payload.attempts.find((a: any) => a.id === 'attempt-complete').start_checkpoint_id = 'b';
    bad.payload.attempts.find((a: any) => a.id === 'attempt-complete').checkpoint_config_version = 1;
    assert.throws(() => parseBackup(resign(bad)), BackupError);

    const malformed = structuredClone(current);
    malformed.payload.attempts.find((a: any) => a.id === 'attempt-complete').start_correction.crossing_at_ms = 'soon';
    assert.throws(() => parseBackup(resign(malformed)), BackupError);

    // Evidence naming a checkpoint that no configuration has is still importable (judged at read time).
    const stale = structuredClone(current);
    stale.payload.attempts.find((a: any) => a.id === 'attempt-complete').start_correction.checkpoint_id = 'gone';
    assert.doesNotThrow(() => parseBackup(resign(stale)));
  });
});
