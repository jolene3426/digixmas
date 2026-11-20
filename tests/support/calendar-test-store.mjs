// Test fixture only: synthetic users, no authentication or production access.
import { DatabaseSync } from 'node:sqlite';
import { isGiftAvailable } from '../../src/lib/calendar-rules.mjs';

export function openTestStore(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS calendars (id TEXT PRIMARY KEY, sender TEXT NOT NULL, recipient TEXT);
    CREATE TABLE IF NOT EXISTS gifts (calendar_id TEXT NOT NULL REFERENCES calendars(id), day INTEGER NOT NULL CHECK(day BETWEEN 19 AND 25), content TEXT NOT NULL, PRIMARY KEY(calendar_id, day));
    CREATE TABLE IF NOT EXISTS progress (calendar_id TEXT NOT NULL, day INTEGER NOT NULL, opened INTEGER NOT NULL CHECK(opened IN (0,1)), hung INTEGER NOT NULL CHECK(hung IN (0,1) AND hung <= opened), PRIMARY KEY(calendar_id, day), FOREIGN KEY(calendar_id, day) REFERENCES gifts(calendar_id, day));`);
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = action(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  return {
    close: () => db.close(),
    create(id, sender, gifts) {
      if (!id || !sender || !Array.isArray(gifts) || gifts.length !== 7 || gifts.some((g, i) => !g || g.day !== 19 + i || typeof g.content !== 'string' || !g.content)) throw new Error('Invalid test calendar');
      transaction(() => {
        db.prepare('INSERT INTO calendars (id,sender) VALUES (?,?)').run(id, sender);
        const insert = db.prepare('INSERT INTO gifts VALUES (?,?,?)');
        for (const gift of gifts) insert.run(id, gift.day, gift.content);
      });
    },
    bind(id, recipient) {
      if (!recipient) throw new Error('Missing recipient');
      const result = db.prepare('UPDATE calendars SET recipient=? WHERE id=? AND (recipient IS NULL OR recipient=?)').run(recipient, id, recipient);
      if (result.changes !== 1) throw new Error('Binding rejected');
    },
    readGift(id, recipient, day, serverNow, timeZone) {
      if (!db.prepare('SELECT 1 FROM calendars WHERE id=? AND recipient=?').get(id, recipient)) throw new Error('Access denied');
      if (!isGiftAvailable(`2026-12-${day}`, serverNow, timeZone)) throw new Error('Not available');
      const gift = db.prepare('SELECT content FROM gifts WHERE calendar_id=? AND day=?').get(id, day);
      if (!gift) throw new Error('Gift not found');
      return gift.content;
    },
    record(id, recipient, day, serverNow, timeZone, hung = false) {
      this.readGift(id, recipient, day, serverNow, timeZone);
      db.prepare('INSERT INTO progress VALUES (?,?,1,?) ON CONFLICT(calendar_id,day) DO UPDATE SET opened=1, hung=MAX(hung,excluded.hung)').run(id, day, Number(hung));
    },
    reset(id, sender) {
      transaction(() => {
        const result = db.prepare('UPDATE calendars SET recipient=NULL WHERE id=? AND sender=?').run(id, sender);
        if (result.changes !== 1) throw new Error('Access denied');
        db.prepare('DELETE FROM progress WHERE calendar_id=?').run(id);
      });
    },
    inspect(id) {
      return {calendar: db.prepare('SELECT * FROM calendars WHERE id=?').get(id), gifts: db.prepare('SELECT day,content FROM gifts WHERE calendar_id=? ORDER BY day').all(id), progress: db.prepare('SELECT day,opened,hung FROM progress WHERE calendar_id=? ORDER BY day').all(id)};
    },
  };
}
