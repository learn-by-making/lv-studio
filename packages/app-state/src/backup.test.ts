import { createStack } from '@lv-studio/stapel';
import { describe, expect, it } from 'vitest';
import { BACKUP_KIND, backupOf, readBackup } from './backup.js';

/** NB2: the backup record and reading it back, whole or not at all. Fictional data. */
const stack = createStack({ name: 'Wohnhaus Birkenweg', template: '2d', trades: ['Maler', 'Bodenbelag'], now: '2026-12-09T10:00:00.000Z', who: 'Test' });

describe('the backup record', () => {
  it('carries the project file as saving writes it, its name and the time', () => {
    const b = backupOf(stack, '2026-12-09T11:30:00.000Z');
    expect(b).toMatchObject({ kind: BACKUP_KIND, projectId: stack.id, name: 'Wohnhaus Birkenweg', at: '2026-12-09T11:30:00.000Z' });
    const r = readBackup(b);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.stack.trades.map((t) => t.name)).toEqual(['Maler', 'Bodenbelag']);
  });

  it('reads nothing that is not a whole, readable backup', () => {
    const b = backupOf(stack, '2026-12-09T11:30:00.000Z');
    for (const raw of [
      null,
      'text',
      { ...b, kind: 'etwas-anderes' },
      { ...b, at: 'gestern' },
      { ...b, text: 42 },
      { ...b, text: '{ "format": ' },
      { ...b, text: JSON.stringify({ format: 'lvstudio/99' }) },
    ]) {
      expect(readBackup(raw)).toEqual({ ok: false });
    }
  });
});
