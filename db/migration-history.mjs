/** Refuse mixed migration histories before applying any new migration. */
export function assertCompatibleMigrationHistory(applied, files, existingTables) {
  const local = new Map();
  for (const file of files) {
    const number = /^(\d+)_.*\.sql$/.exec(file)?.[1];
    if (!number || local.has(number)) throw new Error('Migration files have an invalid or duplicate number');
    local.set(number, file);
  }
  for (const file of applied) {
    const number = /^(\d+)_.*\.sql$/.exec(file)?.[1];
    if (number && local.has(number) && local.get(number) !== file) throw new Error(`Conflicting migration history for ${number}; stop and audit the database`);
  }
  for (const [file, present] of [
    ['017_event_consents.sql', existingTables.eventConsents],
    ['018_reminder_scheduler_checkpoint.sql', existingTables.schedulerCheckpoint],
  ]) {
    if (present && !applied.has(file)) throw new Error(`Existing table is not recorded by ${file}; stop and audit the database`);
  }
}
