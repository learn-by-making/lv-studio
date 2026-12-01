import { describe, expect, it } from 'vitest';
import * as paket from './index.js';
import {
  AVA_PROGRAMS,
  findReference,
  setReference,
  recordExperience,
  lastFeedback,
  lastDispatch,
  newProtocol,
  PROTOCOL_COLUMNS,
  profilesFile,
  readProfiles,
  setProfile,
  protocolCsv,
  readProtocol,
  createProcess,
  effectiveReference,
} from './index.js';
import { create, pos, dispatch } from './test-helpers.js';

const lv = ['1.01.0010', '1.01.0020', '1.02.0010', '1.02.0020'].map((oz) => pos(oz));
const when = { jetzt: '2026-10-22T10:00:00.000Z', wer: 'planer' };

describe('AVA-Profile', () => {
  it('ships one profile per program name, all settings empty and no experiences', () => {
    const p = newProtocol();
    expect(p.profile.map((x) => x.name)).toEqual([...AVA_PROGRAMS]);
    for (const x of p.profile) {
      expect(x.erfahrungen).toEqual([]);
      expect(x.gaebVersion).toBeNull();
      expect(x.phasen).toEqual([]);
      expect(x.ozMaske).toBeNull();
      expect(x.notizen).toBe('');
    }
  });

  it('claims nothing about import behaviour: a profile has settings and the office’s lines only', () => {
    const keys = Object.keys(newProtocol().profile[0] ?? {}).sort();
    expect(keys).toEqual(
      [
        'erfahrungen',
        'gaebVersion',
        'id',
        'name',
        'notizen',
        'ozMaske',
        'phasen',
        'programm',
      ].sort(),
    );
    // No character set field: the exporter has no choice (always UTF-8).
    expect(keys).not.toContain('zeichensatz');
  });

  it('accepts only GAEB versions the exporter writes, known phases and a sane mask', () => {
    const p = newProtocol();
    const orca = p.profile[0] as paket.AvaProgramProfile;
    expect(setProfile(p, { ...orca, gaebVersion: '3.1' as never }).ok).toBe(false);
    expect(setProfile(p, { ...orca, phasen: ['X99' as never] }).ok).toBe(false);
    expect(
      setProfile(p, { ...orca, ozMaske: { lot: 0, title: 2, position: 4, step: 10 } }).ok,
    ).toBe(false);
    const r = setProfile(p, {
      ...orca,
      gaebVersion: '3.3',
      phasen: ['X83', 'X84'],
      ozMaske: { lot: 1, title: 2, position: 4, step: 10 },
    });
    expect(r.ok && r.wert.profile[0]?.gaebVersion).toBe('3.3');
  });

  it('appends experiences and keeps them when the settings change', () => {
    const p = newProtocol();
    const r = recordExperience(
      p,
      'california',
      {
        text: 'Import am 20.10. mit Version 3.3: Langtexte kamen an',
        phase: 'X83',
        gaebVersion: '3.3',
      },
      when,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const cal = r.wert.profile.find((x) => x.id === 'california') as paket.AvaProgramProfile;
    expect(cal.erfahrungen).toHaveLength(1);
    expect(cal.erfahrungen[0]?.wer).toBe('planer');
    const fresh = setProfile(r.wert, { ...cal, notizen: 'Büro-Notiz', erfahrungen: [] });
    expect(fresh.ok && fresh.wert.profile.find((x) => x.id === 'california')?.erfahrungen).toHaveLength(
      1,
    );
    expect(recordExperience(p, 'california', { text: '  ' }, when).ok).toBe(false);
    expect(recordExperience(p, 'gibtsnicht', { text: 'x' }, when).ok).toBe(false);
  });

  it('a profile file carries experiences; differing settings are reported, never taken', () => {
    let p = newProtocol();
    const r1 = recordExperience(p, 'nevaris', { text: 'OZ-Maske musste angepasst werden' }, when);
    if (!r1.ok) throw new Error(r1.grund);
    const file = profilesFile(r1.wert);
    const nev = p.profile.find((x) => x.id === 'nevaris') as paket.AvaProgramProfile;
    const r2 = setProfile(p, { ...nev, gaebVersion: '3.2' });
    if (!r2.ok) throw new Error(r2.grund);
    p = r2.wert;
    const r = readProfiles(p, file.text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const after = r.wert.protokoll.profile.find((x) => x.id === 'nevaris');
    expect(after?.gaebVersion).toBe('3.2');
    expect(after?.erfahrungen.map((e) => e.text)).toEqual(['OZ-Maske musste angepasst werden']);
    expect(r.wert.meldungen.some((m) => m.includes('nicht übernommen'))).toBe(true);
    expect(readProfiles(p, '{"format":"x"}').ok).toBe(false);
  });
});

describe('Austauschvorgänge', () => {
  it('numbers records and refuses the same file a second time, naming the first record', async () => {
    let p = newProtocol();
    const v1 = await dispatch(lv);
    ({ p } = create(p, v1));
    const r2 = create(p, await dispatch(lv, { datei: 'LV2.X83', am: '2026-10-13T09:00:00.000Z' }));
    expect(r2.v.id).toBe('ava-2');
    const again = createProcess(r2.p, v1);
    expect(again.ok).toBe(false);
    expect(!again.ok && again.grund).toContain('ava-1');
  });

  it('is append-only: the package has no function that deletes or edits a record', () => {
    const names = Object.keys(paket).filter((k) =>
      /loesch|lösch|entfern|delete|remove|vorgangAendern|vorgangSetzen/i.test(k),
    );
    expect(names).toEqual([]);
  });

  it('refuses an unknown profile', async () => {
    const r = createProcess(newProtocol(), await dispatch(lv, { programm: 'gibtsnicht' }));
    expect(r.ok).toBe(false);
  });

  it('finds the dispatch an import answers by name and OZ set', async () => {
    let { p } = create(newProtocol(), await dispatch(lv));
    const on = create(p, {
      ...(await dispatch(lv, { datei: 'Angebot.X84', am: '2026-11-03T09:00:00.000Z' })),
      richtung: 'ein',
      phase: 'X84',
      dateiOz: lv.map((x) => x.oz),
    });
    p = on.p;
    expect(on.v.bezug?.exportId).toBe('ava-1');
    expect(on.v.bezug?.sicherheit).toBe('eindeutig');
  });

  it('chooses the latest of two equally good dispatches and says so', async () => {
    let { p } = create(newProtocol(), await dispatch(lv));
    ({ p } = create(
      p,
      await dispatch(lv, { datei: 'LV_neu.X83', am: '2026-10-20T09:00:00.000Z' }),
    ));
    const b = findReference(p, {
      am: '2026-11-03T09:00:00.000Z',
      gewerk: 'Trockenbau',
      lvName: 'Feuerwache Nordtor',
      dateiOz: lv.map((x) => x.oz),
    });
    expect(b.exportId).toBe('ava-2');
    expect(b.sicherheit).toBe('nach Datum');
    // Named as the planner knows them, never by the internal id.
    expect(b.grund).toContain('Vorgang 1: LV.X83');
    expect(b.grund).toContain('gewählt: Vorgang 2: LV_neu.X83');
    expect(b.grund).not.toContain('ava-');
    expect(b.kandidaten).toHaveLength(2);
  });

  it('reports an ambiguity the date cannot settle, and assigns nothing', async () => {
    let { p } = create(newProtocol(), await dispatch(lv));
    ({ p } = create(p, await dispatch(lv, { datei: 'Kopie.X83', pruefsumme: 'andere' })));
    const b = findReference(p, {
      am: '2026-11-03T09:00:00.000Z',
      gewerk: 'Trockenbau',
      lvName: 'Feuerwache Nordtor',
      dateiOz: lv.map((x) => x.oz),
    });
    expect(b.exportId).toBeNull();
    expect(b.sicherheit).toBe('mehrdeutig');
  });

  it('finds none when the OZ do not match or the dispatch is later than the file', async () => {
    const { p } = create(newProtocol(), await dispatch(lv));
    const foreign = findReference(p, {
      am: '2026-11-03T09:00:00.000Z',
      gewerk: 'Trockenbau',
      lvName: 'x',
      dateiOz: ['1.09.0010', '1.09.0020'],
    });
    expect(foreign.sicherheit).toBe('keiner');
    const early = findReference(p, {
      am: '2026-10-01T09:00:00.000Z',
      gewerk: 'Trockenbau',
      lvName: 'Feuerwache Nordtor',
      dateiOz: lv.map((x) => x.oz),
    });
    expect(early.exportId).toBeNull();
    expect(early.grund).toContain('später');
  });

  it('an assignment by hand is appended and wins; the automatic one stays in the record', async () => {
    let { p } = create(newProtocol(), await dispatch(lv));
    const on = create(p, {
      ...(await dispatch(lv, { datei: 'A.X84', am: '2026-11-03T09:00:00.000Z' })),
      richtung: 'ein',
      phase: 'X84',
      dateiOz: lv.map((x) => x.oz),
    });
    p = on.p;
    expect(setReference(p, on.v.id, 'ava-1', '', when).ok).toBe(false);
    expect(setReference(p, on.v.id, 'ava-9', 'x', when).ok).toBe(false);
    const r = setReference(p, on.v.id, null, 'gehört zu einem anderen LV', when);
    if (!r.ok) throw new Error(r.grund);
    expect(effectiveReference(r.wert, on.v.id)?.sicherheit).toBe('von Hand');
    expect(effectiveReference(r.wert, on.v.id)?.exportId).toBeNull();
    expect(r.wert.vorgaenge[1]?.bezug?.exportId).toBe('ava-1');
  });

  it('counts only imports after the last dispatch as the last answer', async () => {
    let { p } = create(newProtocol(), await dispatch(lv));
    ({ p } = create(p, {
      ...(await dispatch(lv, { datei: 'A.X84', am: '2026-10-15T09:00:00.000Z' })),
      richtung: 'ein',
      phase: 'X84',
    }));
    expect(lastFeedback(p)?.datei).toBe('A.X84');
    ({ p } = create(p, await dispatch(lv, { datei: 'LV2.X83', am: '2026-10-20T09:00:00.000Z' })));
    expect(lastDispatch(p)?.datei).toBe('LV2.X83');
    expect(lastFeedback(p)).toBeNull();
  });

  it('reads a stored log tolerantly and refuses another format', () => {
    expect(readProtocol(undefined).ok).toBe(true);
    expect(readProtocol({ format: 'anders/1' }).ok).toBe(false);
    const r = readProtocol({ format: 'lvstudio-ava/1', vorgaenge: [] });
    expect(r.ok && r.wert.profile).toHaveLength(AVA_PROGRAMS.length);
    expect(r.ok && r.wert.zuordnungen).toEqual([]);
  });

  it('writes the log as CSV for German Excel: BOM, `;`, CRLF, formula starts defused', async () => {
    const { p } = create(newProtocol(), await dispatch(lv, { anlass: '=SUMME(A1)' }));
    const csv = protocolCsv(p);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('\r\n');
    expect(csv.split('\r\n')[0]).toBe(`﻿${PROTOCOL_COLUMNS.join(';')}`);
    expect(csv).toContain("'=SUMME(A1)");
    // The file's SHA-256 is headed „Datei-ID“ and says once what it is.
    expect(PROTOCOL_COLUMNS).toContain('Datei-ID (SHA-256 des Dateiinhalts)');
    expect(csv).not.toContain('Prüfsumme');
    expect(csv).toContain('an AVA');
  });
});
