import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

// Only a test-created directory and its synthetic SQLite file can be read.
export function readLocalLegacyFixture(directory,calendarId) {
  const root=resolve(directory),prefix=join(tmpdir(),'digixmas-legacy-rehearsal-');
  if(!root.startsWith(prefix)||root.slice(prefix.length).includes('/')||!existsSync(join(root,'test-only-marker'))) throw new Error('invalid rehearsal directory');
  const source=join(root,'fake-source.sqlite');
  if(!existsSync(source)||lstatSync(source).isSymbolicLink())throw new Error('invalid synthetic source');
  const db=new DatabaseSync(source,{readOnly:true});
  try {
    const calendar=db.prepare('SELECT * FROM calendars WHERE id=?').get(calendarId);
    if(!calendar)throw new Error('calendar not found');
    const gifts=db.prepare('SELECT * FROM gifts WHERE calendar_id=? ORDER BY gift_id').all(calendarId);
    const progress=db.prepare('SELECT * FROM progress WHERE calendar_id=? ORDER BY gift_id').all(calendarId);
    const media=db.prepare('SELECT * FROM media WHERE calendar_id=? ORDER BY id').all(calendarId).map(row=>({...row,bytes:Buffer.from(row.bytes)}));
    const consents=db.prepare('SELECT * FROM reminder_consents WHERE calendar_id=? ORDER BY receiver_id').all(calendarId);
    return {calendar:{...calendar},gifts:gifts.map(row=>({...row})),progress:progress.map(row=>({...row})),media,consents:consents.map(row=>({...row}))};
  } finally {db.close();}
}
