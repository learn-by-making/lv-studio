// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { defaultCheckRules } from '@lv-studio/check';
import { referenceProductsFromExcel } from '@lv-studio/produkte';
import { beforeEach, describe, expect, it } from 'vitest';
import { workStateFields, projectWithWorkState } from '../work-state.js';
import { STANDARD_LV_OPTIONS } from '../lv-actions.js';
import { useStore } from '../store.js';

const bytes = (path: string) =>
  new Uint8Array(
    readFileSync(fileURLToPath(new NodeURL(`../../../../beispiele/${path}`, import.meta.url))),
  );
const GLASS = 'atelierhaus-glashuette';
const LIST = referenceProductsFromExcel(bytes(`${GLASS}/06_Leitfabrikate_Glashuette.xlsx`)).liste;
const RESEARCH = {
  name: '07_Recherche_Bodenbelag_Glashuette.json',
  inhalt: bytes(`${GLASS}/07_Recherche_Bodenbelag_Glashuette.json`),
};

const s = () => useStore.getState();

beforeEach(() => {
  s().newProject();
});

async function build() {
  const k = s().matrixCriteriaFromReferenceProduct('Weberflex Atelier 3.0', LIST);
  expect(k.ok).toBe(true);
  const c = await s().matrixCandidatesFromResearch(RESEARCH);
  expect(c.ok).toBe(true);
}

describe('Produktmatrix im Store', () => {
  it('criteria from the Leitfabrikat row, candidates from the research file — all unconfirmed, no ranking', async () => {
    await build();
    const now = s().productMatrixNow();
    expect(now?.matrix.kandidaten).toHaveLength(3);
    expect(now?.matrix.kriterien.length).toBeGreaterThanOrEqual(4);
    expect(now?.matrix.kriterien.every((k) => k.pflicht && k.gewicht === null)).toBe(true);
    const cells = now?.matrix.zellen.flat() ?? [];
    expect(cells.some((z) => z.urteil === 'unklar')).toBe(true);
    expect(cells.every((z) => !z.bestaetigt)).toBe(true);
    expect(now?.rangfolge.angewendet).toBe(false);
    // The same file again adds no candidate.
    const again = await s().matrixCandidatesFromResearch(RESEARCH);
    expect(again.ok && again.text).toContain('0 Kandidat');
    expect(s().productMatrixNow()?.matrix.kandidaten).toHaveLength(3);
  });

  it('an unknown or ambiguous product is refused, not guessed', () => {
    expect(s().matrixCriteriaFromReferenceProduct('Gibt es nicht', LIST).ok).toBe(false);
    expect(s().matrixCriteriaFromReferenceProduct('Farbwerk Nordlicht', LIST).ok).toBe(false);
    expect(s().matrixCriteriaFromReferenceProduct('Weberflex Atelier 3.0').ok).toBe(false);
  });

  it('weights make a ranking; the planner confirms and decides cells (append-only)', async () => {
    await build();
    const k = s().productMatrixState.kriterien[0];
    const candidate = s().productMatrixState.kandidaten[0]?.kandidat.id as string;
    expect(s().matrixWeightSet(k?.id as string, 3).ok).toBe(true);
    expect(s().productMatrixNow()?.rangfolge.angewendet).toBe(true);
    expect(s().matrixWeightSet(k?.id as string, -1).ok).toBe(false);
    expect(s().matrixCellConfirm(candidate, k?.id as string).ok).toBe(true);
    expect(s().matrixCellSet(candidate, k?.id as string, { urteil: 'nicht-erfuellt' }).ok).toBe(
      true,
    );
    expect(s().matrixCellSet(candidate, k?.id as string, { wert: ' ' }).ok).toBe(false);
    expect(s().productMatrixState.planer).toHaveLength(2);
    const cell = s().productMatrixNow()?.matrix.zellen[0]?.[0];
    expect(cell?.urteil).toBe('nicht-erfuellt');
    expect(cell?.vomPlaner).toBe(true);
    expect(s().matrixClassOrderSet('Rutschhemmung', ['R9']).ok).toBe(false);
    expect(s().matrixClassOrderSet('Rutschhemmung', ['R9', 'R10', 'R11']).ok).toBe(true);
  });

  it('is kept with the Spur and comes back', async () => {
    await build();
    s().matrixWeightSet(s().productMatrixState.kriterien[0]?.id as string, 2);
    const project = projectWithWorkState(s());
    expect(project).not.toBeNull();
    s().newProject();
    expect(s().productMatrixState.kandidaten).toHaveLength(0);
    useStore.setState(
      workStateFields(project as NonNullable<typeof project>, {
        checkRules: defaultCheckRules(),
        lvOptions: STANDARD_LV_OPTIONS,
      }),
    );
    expect(s().productMatrixState.kandidaten).toHaveLength(3);
    expect(s().productMatrixState.kriterien[0]?.gewicht).toBe(2);
  });

  it('the choice goes to the block „Herstellertexte neutralisieren“, reports open Pflicht criteria, and is logged', async () => {
    await build();
    const id = s().productMatrixState.kandidaten[1]?.kandidat.id as string;
    const r = s().matrixChoice(id);
    expect(r.ok).toBe(true);
    expect(r.ok && (r.meldungen ?? []).length).toBeGreaterThan(0);
    const block = s().workflow.blocks.find((b) => b.definition === 'herstellertexte-neutralisieren');
    const choice = block?.config.matrixWahl as { leitfabrikat: { produkt: string } } | undefined;
    expect(choice?.leitfabrikat.produkt).toBe(s().productMatrixState.wahl?.produkt);
    expect(block?.config.nennen).toEqual([]);
    expect(s().project?.log.at(-1)?.text ?? '').toContain('Produktmatrix gewählt');
    expect(s().matrixChoice(id, true).ok).toBe(true);
    expect(
      s().workflow.blocks.find((b) => b.definition === 'herstellertexte-neutralisieren')?.config.nennen,
    ).toEqual([s().productMatrixState.wahl?.produkt]);
  });

  it('writes the matrix as xlsx and reads the returned sheet', async () => {
    await build();
    const file = s().matrixXlsx();
    expect(file?.name).toMatch(/\.xlsx$/);
    const r = s().matrixFromXlsxRead(file?.bytes as Uint8Array);
    expect(r.ok).toBe(true);
    expect(s().matrixFromXlsxRead(new Uint8Array([1, 2, 3])).ok).toBe(false);
  });

  it('a data sheet becomes a candidate with located values', async () => {
    const r = await s().matrixCandidateFromDatasheet(
      { name: 'Datenblatt_Test.txt', inhalt: 'Dicke: 3,0 mm\nBrandverhalten: Cfl-s1\n' },
      { hersteller: 'Testwerk', product: 'Test 3' },
    );
    expect(r.ok).toBe(true);
    const c = s().productMatrixState.kandidaten[0];
    expect(c?.kandidat.produkt).toBe('Test 3');
    expect(c?.werte.every((w) => w.quelle.datei === 'Datenblatt_Test.txt' && !w.bestaetigt)).toBe(
      true,
    );
  });
});
