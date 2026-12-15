// @vitest-environment jsdom
/**
 * NE11.1 · The reference in a position's text on the demo (fictional): „Ausführung wie Pos. …“ written by
 * hand into a long text points to another position by its key. The LV grid, the PDF, the GAEB file and the
 * tables show the OZ the target has now, through a move into a new Gliederungspunkt, a move across levels,
 * a renumbering by the mask and a new run; a deleted target is said in words in the text and listed by the
 * check; a Stand holds the text as it read at its moment.
 */
import 'fake-indexeddb/auto';
import { exportGaeb } from '@lv-studio/gaeb';
import {
  longTextOf,
  type Position,
  type Project,
  resolveTextRefs,
  TEXT_REF_MISSING,
  textRefToken,
} from '@lv-studio/lv-model';
import { buildLvPdf } from '@lv-studio/pdf';
import { lvRows, qualityCheck } from '@lv-studio/qualitaet';
import { beforeAll, describe, expect, it } from 'vitest';
import { lvStandsOf, standBlockOf } from './lv-stands.js';
import { checkInput, editorValue, positionsRow, sumsRuleTheTable } from './lv-table.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const s = () => useStore.getState();
const project = () => s().project as Project;
const all = () => project().positions;
const byKey = (key: string) => all().find((p) => p.key === key) as Position;

let target: Position;
let referring: Position;

/** What the LV grid shows as the referring position's long text now. */
const shown = () => positionsRow(byKey(referring.key), 0, all(), sumsRuleTheTable({ lvOptions: s().lvOptions })).longText;
const wording = (oz: string) => `Ausführung wie Pos. ${oz}, jedoch fiktiv in Eiche.`;

beforeAll(async () => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  await s().startDemo();
  await s().generateLv();
  const live = all().filter((p) => !p.flags.isRemoved && p.contributions.length > 0);
  target = live[0] as Position;
  referring = live.find((p) => p.title !== target.title) ?? (live[1] as Position);
  s().requestUnlock({ positionKey: referring.key, field: 'longText' });
  s().applyManualValue(`Ausführung wie Pos. ${textRefToken(target.key)}, jedoch fiktiv in Eiche.`, 'Bezug von Hand (fiktiv)');
  expect(longTextOf(byKey(referring.key))).toContain('{{Pos:');
}, 60_000);

describe('NE11.1: a reference in a text keeps pointing to the same position', () => {
  it('the grid shows the OZ the target has now', () => {
    expect(shown()).toBe(wording(target.oz));
  });

  it('a Gliederungspunkt inserted above the target: its new OZ', () => {
    const before = byKey(target.key).oz;
    const r = s().insertOutline({ kind: 'sub', title: byKey(target.key).title, name: 'Erdgeschoss (fiktiv)' });
    expect(r.ok, r.ok ? '' : r.grund).toBe(true);
    expect(byKey(target.key).oz).not.toBe(before);
    expect(shown()).toBe(wording(byKey(target.key).oz));
  });

  it('the mask renumbers: the text follows', () => {
    const before = byKey(target.key).oz;
    const mask = s().lvOptions.mask;
    const r = s().setOutlineMask({ ...mask, position: mask.position + 1 });
    expect(r.ok, r.ok ? '' : r.grund).toBe(true);
    expect(byKey(target.key).oz).not.toBe(before);
    expect(shown()).toBe(wording(byKey(target.key).oz));
  });

  it('a new run keeps the text with its link (carryManual)', async () => {
    await s().generateLv();
    expect(String(byKey(referring.key).overrides.longText?.value)).toContain(textRefToken(target.key));
    expect(shown()).toBe(wording(byKey(target.key).oz));
  });

  it('PDF, GAEB and the tables write the OZ, never the stored link', () => {
    const oz = byKey(target.key).oz;
    const titles = project().titles.map((t) => ({ oz: t.key, name: t.name }));
    const pdf = new TextDecoder('latin1').decode(
      buildLvPdf(titles, all(), { projectName: 'Demo (fiktiv)', withPrices: false, vat: 19, date: new Date('2026-12-10'), producer: 'Test' }).bytes,
    );
    expect(pdf).toContain(oz);
    expect(pdf).not.toContain('{{Pos:');
    const x83 = exportGaeb(all(), project().titles, { phase: '83', version: '3.3', projectName: 'Demo (fiktiv)', mask: s().lvOptions.mask });
    expect(x83.xml).toContain(`Pos. ${oz}, jedoch`);
    expect(x83.xml).not.toContain('{{Pos:');
    const row = lvRows({ titles: project().titles, positions: all() } as never).find((r) => r.oz === byKey(referring.key).oz);
    expect(row?.langtext).toBe(wording(oz));
  });

  it('the editor shows a mark with the OZ and writes the link back', () => {
    const p = byKey(referring.key);
    const value = editorValue(p, 'longText', String, all());
    expect(value).toBe(wording(`⟦${byKey(target.key).oz}⟧`));
    const same = checkInput(p, 'longText', value, '', () => null, { quantityReason: '', priceReason: '' }, all());
    expect(same).toEqual({ ok: true, change: false });
    const changed = checkInput(p, 'longText', value.replace('Eiche', 'Buche'), '', () => null, { quantityReason: '', priceReason: '' }, all());
    expect(changed.ok && changed.change && String(changed.value)).toBe(
      `Ausführung wie Pos. ${textRefToken(target.key)}, jedoch fiktiv in Buche.`,
    );
  });

  it('a Stand holds the text as it read at that moment', () => {
    const r = s().lvStandSave('Vor dem Löschen (fiktiv)');
    expect(r.ok).toBe(true);
    const stand = lvStandsOf(project(), standBlockOf(s().workflow)).at(-1);
    expect(stand?.positions.find((p) => p.key === referring.key)?.longText).toBe(wording(byKey(target.key).oz));
  });

  it('a deleted target is said in words in the text and listed by the check, never dropped', () => {
    const ozBefore = byKey(target.key).oz;
    const r = s().deletePositions([target.key], 'entfällt (fiktiv)');
    expect(r.ok, r.ok ? '' : r.grund).toBe(true);
    expect(shown()).toBe(wording(`[${TEXT_REF_MISSING}]`));
    expect(resolveTextRefs(longTextOf(byKey(referring.key)), all())).toContain(TEXT_REF_MISSING);
    const report = qualityCheck({ positions: all(), titles: project().titles });
    const finding = report.befunde.find((f) => f.check === 'bezugOhneZiel');
    expect(finding?.at.positionKey).toBe(referring.key);
    expect(finding?.evidence[0]?.value).toBe(`${ozBefore} (gelöscht)`);
    const x83 = exportGaeb(all(), project().titles, { phase: '83', version: '3.3', projectName: 'Demo (fiktiv)', mask: s().lvOptions.mask });
    expect(x83.xml).toContain(TEXT_REF_MISSING);
    expect(x83.warnings.some((w) => w.includes('Bezugsposition'))).toBe(true);
    // The Stand taken before still reads the OZ the target had then.
    const stand = lvStandsOf(project(), standBlockOf(s().workflow)).at(-1);
    expect(stand?.positions.find((p) => p.key === referring.key)?.longText).toBe(wording(ozBefore));
  });
});
