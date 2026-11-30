import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCompatibleMigrationHistory } from '../db/migration-history.mjs';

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
