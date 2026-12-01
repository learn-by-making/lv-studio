import { describe, expect, it } from 'vitest';
import { execute } from './dispatcher.js';
import { commandById } from './register.js';
import { testContext } from './test-data.js';

/** The commands for Prüfmarken (gbn/21): set one on the cursor's position or an OZ, set it done. Planner only. */

describe('Prüfmarken as commands', () => {
  it('are change commands an AI may not run, in the LV group', () => {
    for (const id of ['pruefmarke_setzen', 'pruefmarke_erledigen']) {
      expect(commandById(id)).toMatchObject({ klasse: 'aendern', ki: 'verboten', bereich: 'lv' });
    }
  });

  it('set on a value with a note, then done; the log says so; nothing else changes', async () => {
    const ctx = testContext();
    const position = JSON.stringify(ctx.daten.lvs);
    const set = await execute('pruefmarke_setzen', { oz: '01.0010', feld: 'menge', notiz: 'Aufmaß prüfen' }, { aufrufer: 'mensch', ctx });
    expect(set).toMatchObject({ ok: true });
    expect(ctx.daten.pruefmarken).toEqual([
      { spur: ctx.daten.offeneSpur ?? '', oz: '01.0010', id: 'm1', feld: 'menge', notiz: 'Aufmaß prüfen', erledigt: false },
    ]);
    expect(ctx.protokollEintraege[0]?.was).toBe('Prüfmarke gesetzt: 01.0010 menge · „Aufmaß prüfen“');
    const done = await execute('pruefmarke_erledigen', { oz: '01.0010' }, { aufrufer: 'mensch', ctx });
    expect(done).toMatchObject({ ok: true });
    expect(ctx.daten.pruefmarken?.[0]?.erledigt).toBe(true);
    const again = await execute('pruefmarke_erledigen', { oz: '01.0010' }, { aufrufer: 'mensch', ctx });
    expect(again.ok).toBe(false);
    // A mark is not a value: the LV is as it was.
    expect(JSON.stringify(ctx.daten.lvs)).toBe(position);
  });

  it('a field that is not a value is refused by the inputs; no OZ and no cursor is refused with a reason', async () => {
    const ctx = testContext();
    const wrong = await execute('pruefmarke_setzen', { oz: '01.0010', feld: 'rechenweg' }, { aufrufer: 'mensch', ctx });
    expect(wrong).toMatchObject({ ok: false, art: 'eingabe' });
    const noCursor = await execute('pruefmarke_setzen', {}, { aufrufer: 'mensch', ctx });
    expect(noCursor.ok).toBe(false);
    if (!noCursor.ok) expect(noCursor.grund).toMatch(/Cursor/);
  });

  it('an AI path is refused and nothing is set', async () => {
    const ctx = testContext();
    const r = await execute('pruefmarke_setzen', { oz: '01.0010' }, { aufrufer: 'claude-mcp', ctx, modell: 'x' });
    expect(r).toMatchObject({ ok: false, art: 'leitplanke' });
    expect(ctx.daten.pruefmarken).toBeUndefined();
  });
});

describe('„Alle entfallenen Positionen entfernen“ as a command (E2)', () => {
  it('is a change command an AI may not run, in the LV group', () => {
    expect(commandById('entfallene_entfernen')).toMatchObject({ klasse: 'aendern', ki: 'verboten', bereich: 'lv' });
  });

  it('counts first without changing anything, then removes; with none it says so', async () => {
    const ctx = testContext();
    const lv = ctx.daten.lvs[ctx.daten.offeneSpur ?? '']?.lv;
    if (!lv?.positionen[0]) throw new Error('kein LV');
    lv.positionen[0].entfallen = true;
    const n = lv.positionen.length;
    expect(await execute('entfallene_entfernen', { nur_zaehlen: true }, { aufrufer: 'mensch', ctx })).toEqual({ ok: true, text: '1 entfallene Position(en).' });
    expect(lv.positionen.length).toBe(n);
    expect(await execute('entfallene_entfernen', {}, { aufrufer: 'mensch', ctx })).toMatchObject({ ok: true });
    expect(lv.positionen.length).toBe(n - 1);
    expect((await execute('entfallene_entfernen', {}, { aufrufer: 'mensch', ctx })).ok).toBe(false);
  });
});
