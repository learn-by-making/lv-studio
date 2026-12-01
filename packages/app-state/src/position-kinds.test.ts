// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { executionLikeText, type Position } from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it } from 'vitest';
import { lvSums, sumsRuleNow } from './lv-actions.js';
import { positionKindNotExportiert, useStore } from './store.js';

/** The store actions for the Positionsarten as an AVA knows them (0047). */

beforeEach(() => {
  useStore.getState().newProject();
  useStore.setState({ clipboard: null });
});

const s = () => useStore.getState();
const live = () => (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
const byKey = (key: string) => s().project?.positions.find((p) => p.key === key) as Position;
const ok = (r: { ok: true; keys: string[] } | { ok: false; grund: string }) => {
  if (!r.ok) throw new Error(r.grund);
  return r;
};

describe('store: Ausführungsbeschreibung, Dokument, Zulage zu', () => {
  it('inserts an AB, points two positions to it, and keeps that through a regeneration', async () => {
    await s().startDemo();
    const [a, b] = live() as [Position, Position];
    const executionDescription = ok(
      s().insertAusfuehrungsbeschreibung({ title: a.title, before: a.key }, { shortText: 'AB Boden' }),
    ).keys[0] as string;
    ok(s().setAusfuehrungWie([a.key, b.key], executionDescription));
    await s().generateLv();
    expect(byKey(a.key).executionAs).toBe(executionDescription);
    expect(executionLikeText(byKey(b.key), live())).toBe(`Ausführung wie AB ${byKey(executionDescription).oz}`);
    const log = s().project?.log.map((e) => e.text) ?? [];
    expect(log.some((t) => t.startsWith('Ausführungsbeschreibung'))).toBe(true);
    expect(log.some((t) => t.startsWith('Ausführung wie AB'))).toBe(true);
    // Undo takes the reference back.
    ok(s().undoLv());
    expect(byKey(a.key).executionAs).toBeUndefined();
  });

  it('inserts a Dokument and sets a Zulage with its base; the GAEB report lists them by kind', async () => {
    await s().startDemo();
    const [a, b] = live() as [Position, Position];
    ok(s().insertDoc({ title: a.title, index: 0 }, 'Vortext\nIm Bestand.'));
    ok(s().setPositionKind([b.key], 'zulage'));
    ok(s().setAddOnTo([b.key], a.key));
    expect(byKey(b.key).addOnTo).toBe(a.key);
    const report = positionKindNotExportiert(s().project?.positions ?? []);
    expect(report).toContain('nicht in GAEB geschrieben');
    expect(report).toContain(`Zulageposition: ${b.oz}`);
    expect(report).toMatch(/Dokument \(Vortext\): \d\.\d\d\.\d{4}/);
  });
});

describe('store: sums under the project rule', () => {
  it('shows Bedarf ohne GP and Wahl alternativ beside the total, not in it', async () => {
    await s().startDemo();
    const [a, b, c] = live() as [Position, Position, Position];
    for (const p of [a, b, c]) {
      useStore.setState({
        project: {
          ...(s().project as NonNullable<ReturnType<typeof s>['project']>),
          positions: (s().project?.positions ?? []).map((x) =>
            x.key === p.key ? { ...x, unitPrice: 10 } : x,
          ),
        },
      });
    }
    const before = lvSums(s()).net;
    ok(s().setPositionKind([a.key], 'bedarf', { mitGp: false }));
    ok(s().setPositionKind([b.key], 'wahl', { wahlGruppe: 'A', wahlRolle: 'alternativ' }));
    const on = lvSums(s());
    expect(on.notInSum).toMatch(
      /^nicht in der Summe: Bedarf ohne GP \(rechnerisch\) .*Wahl alternativ/,
    );
    expect(on.net).toBeLessThan(before);
    expect(lvSums(s(), a.title).rows.some((z) => z.share === 'bedarfOhneGp')).toBe(true);
  });

  it('sets the sum rule per project and logs it', async () => {
    await s().startDemo();
    const [a] = live() as [Position];
    ok(s().setPositionKind([a.key], 'bedarf', { mitGp: true }));
    useStore.setState({
      project: {
        ...(s().project as NonNullable<ReturnType<typeof s>['project']>),
        positions: (s().project?.positions ?? []).map((x) =>
          x.key === a.key ? { ...x, unitPrice: 50 } : x,
        ),
      },
    });
    // Default (J, 2026-10-28): Bedarf mit GP forms its GP but stays out of the total.
    expect(sumsRuleNow(s())).toEqual({ bedarfMitGp: false, zulage: true });
    const without = lvSums(s()).net;
    expect(lvSums(s()).notInSum).toContain('Bedarf mit GP');
    s().setSumsRule({ bedarfMitGp: true });
    expect(sumsRuleNow(s())).toEqual({ bedarfMitGp: true, zulage: true });
    expect(lvSums(s()).net).toBeGreaterThan(without);
    expect(s().project?.log.map((e) => e.text)).toContain(
      'Summenregel: Bedarf mit GP in der Summe, Zulagen in der Summe',
    );
  });
});
