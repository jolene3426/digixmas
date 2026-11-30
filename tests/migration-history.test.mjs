import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCompatibleMigrationHistory } from '../db/migration-history.mjs';
import { PGlite } from '@electric-sql/pglite';

test('incompatible migration numbers and pre-existing untracked tables stop before upgrades', () => {
  const files = ['001_init.sql', '004_allow_multiple_received_calendars.sql', '005_submission_state.sql', '017_event_consents.sql', '018_reminder_scheduler_checkpoint.sql'];
  const empty = { eventConsents: false, schedulerCheckpoint: false };
  assert.doesNotThrow(() => assertCompatibleMigrationHistory(new Set(['001_init.sql']), files, empty));
  assert.throws(() => assertCompatibleMigrationHistory(new Set(['001_init.sql', '004_email_log_and_event_consents.sql']), files, empty), /Conflicting migration history for 004/);
  assert.throws(() => assertCompatibleMigrationHistory(new Set(['005_email_log_attempts.sql']), files, empty), /Conflicting migration history for 005/);
  assert.throws(() => assertCompatibleMigrationHistory(new Set(['001_init.sql']), files, { ...empty, eventConsents: true }), /not recorded by 017/);
  assert.throws(() => assertCompatibleMigrationHistory(new Set(['001_init.sql']), files, { ...empty, schedulerCheckpoint: true }), /not recorded by 018/);
  assert.doesNotThrow(() => assertCompatibleMigrationHistory(new Set(['017_event_consents.sql', '018_reminder_scheduler_checkpoint.sql']), files, { eventConsents: true, schedulerCheckpoint: true }));
  assert.throws(() => assertCompatibleMigrationHistory(new Set(), [...files, '004_other.sql'], empty), /duplicate number/);
});

test('a synthetic legacy history is refused without modifying its gift or consent table', async t => {
  const db = new PGlite(); t.after(() => db.close());
  await db.exec("CREATE SCHEMA digixmas; CREATE TABLE digixmas.migrations(name text PRIMARY KEY); CREATE TABLE digixmas.gifts(gift_code text PRIMARY KEY); CREATE TABLE digixmas.event_consents(email text PRIMARY KEY); INSERT INTO digixmas.migrations VALUES ('001_init.sql'),('004_email_log_and_event_consents.sql'); INSERT INTO digixmas.gifts VALUES ('fake-gift'); INSERT INTO digixmas.event_consents VALUES ('fake@example.test');");
  const applied = new Set((await db.query('SELECT name FROM digixmas.migrations')).rows.map(row => row.name));
  const [existing] = (await db.query("SELECT to_regclass('digixmas.event_consents') AS event_consents, to_regclass('digixmas.reminder_scheduler_checkpoint') AS scheduler_checkpoint")).rows;
  assert.throws(() => assertCompatibleMigrationHistory(applied, ['001_init.sql', '004_allow_multiple_received_calendars.sql', '017_event_consents.sql', '018_reminder_scheduler_checkpoint.sql'], { eventConsents: Boolean(existing.event_consents), schedulerCheckpoint: Boolean(existing.scheduler_checkpoint) }), /Conflicting migration history for 004/);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gifts')).rows[0].n, 1);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.event_consents')).rows[0].n, 1);
  assert.equal((await db.query("SELECT to_regclass('digixmas.reminder_scheduler_checkpoint') AS name")).rows[0].name, null);
});
