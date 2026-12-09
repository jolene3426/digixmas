/** Apply a migration and its tracking record in one database transaction. */
export async function applyMigration(sql, file, body) {
  const statements = body.split('\n').filter(line => !line.trim().startsWith('--')).join('\n')
    .split(';').map(statement => statement.trim()).filter(Boolean);
  await sql.transaction(tx => [
    ...statements.map(statement => tx.query(statement)),
    tx.query('insert into digixmas.migrations (name) values ($1)', [file]),
  ]);
}
