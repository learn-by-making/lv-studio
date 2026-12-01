import { sha256Text } from '@lv-studio/archive';
import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import type { AvaProtocolData, NewProcess } from './index.js';
import {
  changesSinceDispatch,
  avaFingerprint,
  lvVersion,
  newProtocol,
  readFeedback,
  SYNC_STATUS,
  SYNC_WORD,
  syncState,
  textHash,
} from './index.js';
import { create, nordtorLv, pos, text, dispatch, X83, X84, X86 } from './test-helpers.js';

const when = '2026-11-05T10:00:00.000Z';

function withPrice(p: Position, ep: number, reason: string): Position {
  return {
    ...p,
    unitPrice: ep,
    manualPrice: { value: ep, original: null, date: when, reason: reason },
  };
}

async function returnFlow(name: string, lv: readonly Position[], at: string): Promise<NewProcess> {
  const r = readFeedback(text(name), name, lv);
  if (!r.ok) throw new Error(r.fehler);
  return {
    richtung: 'ein',
    programm: null,
    datei: name,
    phase: r.phase,
    gaebVersion: '3.3',
    lvFassung: await lvVersion(lv),
    pruefsumme: await sha256Text(text(name)),
    bytes: text(name).length,
    am: at,
    wer: 'planer',
    anlass: 'Rücklauf',
    gewerk: 'Trockenbau',
    spur: null,
    lvName: r.datei.name,
    rueckmeldung: r.rueckmeldung,
    dateiOz: r.oz,
  };
}

describe('Fingerabdruck', () => {
  it('hashes the normalised text: line ends and blanks do not count, a word does', () => {
    expect(textHash('Wand\r\n  Gips ')).toBe(textHash('Wand\nGips'));
    expect(textHash('Wand Gips')).not.toBe(textHash('Wand Gibs'));
    expect(textHash('x')).toMatch(/^[0-9a-f]{14}$/);
  });

  it('extends archive’s fingerprint by Positionsart, long text and a missing quantity', () => {
    const f = avaFingerprint([
      pos('1.01.0010', { kind: 'bedarf' }),
      pos('1.01.0020', {
        quantityMissing: true,
        source: { shortText: 'a', longText: 'b', quantity: 0 },
      }),
      pos('1.01.0030', { flags: { isRemoved: true } }),
    ]);
    expect(f.map((x) => x.oz)).toEqual(['1.01.0010', '1.01.0020']);
    expect(f[0]?.art).toBe('bedarf');
    expect(f[1]?.mengeFehlt).toBe(true);
    expect(f[0]).toHaveProperty('shortText');
  });

  it('a Fassung checksum ignores order and moves with a long text', async () => {
    const a = [pos('1.01.0010'), pos('1.01.0020')];
    const b = [...a].reverse();
    expect((await lvVersion(a)).pruefsumme).toBe((await lvVersion(b)).pruefsumme);
    const c = [
      pos('1.01.0010', {
        source: { shortText: 'Kurztext 1.01.0010', longText: 'neu', quantity: 10 },
      }),
      pos('1.01.0020'),
    ];
    expect((await lvVersion(c)).pruefsumme).not.toBe((await lvVersion(a)).pruefsumme);
  });
});

describe('Änderungen seit Versand', () => {
  const lv = ['1.01.0010', '1.01.0020', '1.01.0030'].map((oz) => pos(oz));

  it('says plainly when nothing was sent yet', () => {
    const a = changesSinceDispatch(lv, null);
    expect(a.versand).toBeNull();
    expect(a.zusammenfassung).toContain('Noch nicht an eine AVA versandt');
  });

  it('finds changed quantity, unit, short text, long text and Positionsart, plus new and removed', async () => {
    const { v } = create(newProtocol(), await dispatch(lv));
    expect(changesSinceDispatch(lv, v).zusammenfassung).toContain('Unverändert');
    const now: Position[] = [
      pos('1.01.0010', {
        unit: 'm',
        kind: 'wahl',
        overrides: { quantity: { value: 12, original: 10, date: when, reason: 'Aufmaß' } },
      }),
      pos('1.01.0020', { source: { shortText: 'Neu', longText: 'Anders', quantity: 10 } }),
      pos('1.01.0040'),
    ];
    const a = changesSinceDispatch(now, v);
    expect(a.geaendert.map((x) => [x.oz, x.felder.sort()])).toEqual([
      ['1.01.0010', ['Einheit', 'Menge', 'Positionsart']],
      ['1.01.0020', ['Kurztext', 'Langtext']],
    ]);
    expect(a.neu.map((x) => x.oz)).toEqual(['1.01.0040']);
    expect(a.entfallen.map((x) => x.oz)).toEqual(['1.01.0030']);
    expect(a.geaendert[0]?.vorher.Menge).toBe('10');
    expect(a.geaendert[0]?.nachher.Menge).toBe('12');
    expect(a.zusammenfassung).toContain('die AVA kennt das noch nicht');
  });

  it('a quantity that went missing is a change of the quantity (not 0 = 0)', async () => {
    const empty = [
      pos('1.01.0010', {
        quantityMissing: true,
        source: { shortText: 'Kurztext 1.01.0010', longText: 'Langtext 1.01.0010', quantity: 0 },
      }),
    ];
    const { v } = create(newProtocol(), await dispatch(empty));
    const isSet = [
      pos('1.01.0010', {
        source: { shortText: 'Kurztext 1.01.0010', longText: 'Langtext 1.01.0010', quantity: 0 },
      }),
    ];
    const a = changesSinceDispatch(isSet, v);
    expect(a.geaendert[0]?.felder).toEqual(['Menge']);
    expect(a.geaendert[0]?.vorher.Menge).toBe('fehlt');
  });
});

describe('Rückmeldung (Nordtor demo files)', () => {
  const lv = nordtorLv().positions;

  it('reads the X84 against the issued LV: 15 positions, 15 prices new, 1 quantity', () => {
    const r = readFeedback(text(X84), X84, lv);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.phase).toBe('X84');
    expect(r.rueckmeldung.werte).toHaveLength(15);
    expect(r.rueckmeldung.werte.filter((w) => w.felder.includes('EP'))).toHaveLength(15);
    expect(r.rueckmeldung.werte.filter((w) => w.felder.includes('Menge')).map((w) => w.oz)).toEqual(
      ['1.01.0030'],
    );
    expect(r.rueckmeldung.werte.filter((w) => w.bieterkommentar)).toHaveLength(1);
  });

  it('refuses an X83 (no prices) through the re-import reader', () => {
    const r = readFeedback(text(X83), X83, lv);
    expect(r.ok).toBe(false);
  });
});

describe('Synchronstatus', () => {
  const lv = nordtorLv().positions;

  it('without any exchange every position is „nur in LV-Studio“', () => {
    const s = syncState(lv, newProtocol(), 'Trockenbau');
    expect(s.zahlen['nur-lv-studio']).toBe(15);
    expect(s.zeilen[0]?.wort).toBe('nur in LV-Studio (noch nicht versandt)');
  });

  it('after the dispatch: versandt; then changed, new and removed positions show up', async () => {
    const { p } = create(newProtocol(), await dispatch(lv));
    expect(syncState(lv, p, 'Trockenbau').zahlen.versandt).toBe(15);
    const [first, second, ...rest] = lv as [Position, Position, ...Position[]];
    const now = [
      {
        ...first,
        overrides: { quantity: { value: 300, original: 286.4, date: when, reason: 'Aufmaß' } },
      },
      { ...second, flags: { isRemoved: true } },
      ...rest,
      pos('1.04.0090'),
    ];
    const s = syncState(now, p, 'Trockenbau');
    expect(s.zeilen.find((z) => z.oz === first.oz)?.status).toBe('geaendert');
    expect(s.zeilen.find((z) => z.oz === first.oz)?.seitVersand).toEqual(['Menge']);
    expect(s.zeilen.find((z) => z.oz === '1.04.0090')?.status).toBe('nur-lv-studio');
    expect(s.entfallen.map((e) => e.oz)).toEqual([second.oz]);
    expect(s.zusammenfassung).toContain('seit Versand entfallen');
  });

  it('an X84 not yet applied: every position is back with a deviation (EP)', async () => {
    let p: AvaProtocolData;
    ({ p } = create(newProtocol(), await dispatch(lv)));
    ({ p } = create(p, await returnFlow(X84, lv, '2026-11-03T09:00:00.000Z')));
    const s = syncState(lv, p, 'Trockenbau');
    expect(s.zahlen.abweichung).toBe(15);
    const z = s.zeilen.find((x) => x.oz === '1.01.0030');
    expect(z?.felder.map((f) => f.feld)).toEqual(['EP', 'Menge']);
    expect(z?.wort).toBe('von der AVA zurück mit Abweichung');
  });

  it('prices taken with „Rückimport …“ read „übernommen“; the X86 renegotiated price is a conflict', async () => {
    let p: AvaProtocolData;
    ({ p } = create(newProtocol(), await dispatch(lv)));
    const x84 = readFeedback(text(X84), X84, lv);
    if (!x84.ok) throw new Error(x84.fehler);
    const reason = `Rückimport ${X84} (X84 Angebot)`;
    const priced = lv.map((x) => {
      const w = x84.rueckmeldung.werte.find((v) => v.positionKey === x.key);
      return w?.ep != null ? withPrice(x, w.ep, reason) : x;
    });
    ({ p } = create(p, await returnFlow(X84, lv, '2026-11-03T09:00:00.000Z')));
    let s = syncState(priced, p, 'Trockenbau');
    // The X84 quantity of 01.0030 was not taken (prices only): still a deviation there.
    expect(s.zahlen.uebernommen).toBe(14);
    expect(s.zeilen.find((z) => z.oz === '1.01.0030')?.status).toBe('abweichung');
    expect(s.zeilen.find((z) => z.status === 'uebernommen')?.grund).toBe(reason);

    ({ p } = create(p, await returnFlow(X86, priced, '2026-11-20T09:00:00.000Z')));
    s = syncState(priced, p, 'Trockenbau');
    const k = s.zeilen.find((z) => z.oz === '1.03.0020');
    expect(k?.status).toBe('konflikt');
    expect(k?.felder[0]).toMatchObject({ feld: 'EP', lv: '79,00 €', ava: '74,50 €' });
    expect(k?.felder[0]?.sperre?.art).toBe('manuell');
    expect(s.zahlen.konflikt).toBe(1);
    expect(s.zahlen.uebernommen).toBe(14);
  });

  it('a value the file does not carry is no deviation', async () => {
    let p: AvaProtocolData;
    ({ p } = create(newProtocol(), await dispatch(lv)));
    const r = await returnFlow(X84, lv, '2026-11-03T09:00:00.000Z');
    const without = {
      ...r,
      rueckmeldung: r.rueckmeldung
        ? {
            ...r.rueckmeldung,
            werte: r.rueckmeldung.werte.map((w) => ({
              ...w,
              ep: null,
              menge: null,
              kurztext: null,
              langtext: null,
              einheit: '',
            })),
          }
        : undefined,
    } as NewProcess;
    ({ p } = create(p, without));
    expect(syncState(lv, p, 'Trockenbau').zahlen.versandt).toBe(15);
  });

  it('every status has its own word, short word and sign — never colour alone', () => {
    const words = SYNC_STATUS.map((s) => SYNC_WORD[s].wort);
    expect(new Set(words).size).toBe(SYNC_STATUS.length);
    for (const s of SYNC_STATUS) {
      expect(SYNC_WORD[s].kurz.length).toBeGreaterThan(0);
      expect(SYNC_WORD[s].zeichen.length).toBeGreaterThan(0);
      expect(SYNC_WORD[s].erklaerung.length).toBeGreaterThan(20);
    }
  });
});
