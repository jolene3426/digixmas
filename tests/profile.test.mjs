import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteCalendarStore } from "../src/storage/sqlite-store.ts";

test("saved names survive reopening, are isolated by account and are not replaced on return", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "digixmas-profile-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "test.sqlite");
  let store = new SqliteCalendarStore(path, "test-key");
  assert.equal(await store.createProfile("alice", "Alice"), "Alice");
  assert.equal(await store.createProfile("alice", "Other"), "Alice");
  assert.equal(await store.getProfile("bob"), null);
  await store.close();
  store = new SqliteCalendarStore(path, "test-key");
  assert.equal(await store.getProfile("alice"), "Alice");
  assert.equal(await store.createProfile("bob", "Bob"), "Bob");
  await store.close();
});

test("older database is refused before adding tables or changing its data", async (t) => {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(join(tmpdir(), "digixmas-old-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "old.sqlite");
  const old = new DatabaseSync(path);
  old.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO meta VALUES ('schema_version','2'); CREATE TABLE kept (value TEXT); INSERT INTO kept VALUES ('keep');");
  old.close();
  assert.throws(() => new SqliteCalendarStore(path, "test-key"), /schema version 2/);
  const check = new DatabaseSync(path, { readOnly: true });
  assert.equal(check.prepare("SELECT value FROM kept").get().value, "keep");
  assert.equal(check.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'profiles'").get().n, 0);
  check.close();
});
