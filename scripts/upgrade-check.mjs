/** Used by the Windows build to see that a library survives an upgrade: "mark" renames one song in the old library, "check" looks for it afterwards. */
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const TITLE = 'Kept from Chancel';
const mode = process.argv[2];
if (mode !== 'mark' && mode !== 'check') throw new Error('Use: node scripts/upgrade-check.mjs mark|check');

const db = new DatabaseSync(join(process.env.APPDATA, 'Chancel', 'chancel.db'));
const count = mode === 'mark'
  ? db.prepare('UPDATE songs SET title = ? WHERE id = (SELECT id FROM songs LIMIT 1)').run(TITLE).changes
  : db.prepare('SELECT count(*) AS n FROM songs WHERE title = ?').get(TITLE).n;
db.close();
console.log(`songs ${mode === 'mark' ? 'marked' : 'kept'}: ${count}`);
if (count !== 1) process.exitCode = 1;
