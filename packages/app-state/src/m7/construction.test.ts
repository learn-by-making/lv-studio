// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { workStateFields, projectWithWorkState } from '../work-state.js';
import { loadExample } from '../examples.js';
import { STANDARD_LV_OPTIONS } from '../lv-actions.js';
import { useStack } from '../stack-store.js';
import { useStore } from '../store.js';
import { constructionEvaluation } from './construction.js';

const ROOT = fileURLToPath(new NodeURL('../../../../beispiele/', import.meta.url));
const s = () => useStore.getState();
function folder(dir: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const n of readdirSync(join(ROOT, dir))) if (!/^LIESMICH/i.test(n)) out[`${dir}/${n}`] = new Uint8Array(readFileSync(join(ROOT, dir, n)));
  return out;
}

beforeEach(async () => {
  localStorage.clear();
  useStack.setState({ stack: null, activeTrack: null, loaded: null });
  s().closeProject();
  await loadExample('nordtor', folder('feuerwache-nordtor'));
  const exp = useStack.getState().stack?.tracks.find((x) => x.phase === 'lv-erstellung');
  if (exp) useStack.getState().openTrack(exp.id);
  await s().generateLv();
});

describe('Abrechnung in the store', () => {
  it('Auftrag → Aufmaß (DA11 and table) → Prüfung → Nachtrag → Rechnung → Kostenverfolgung, and it travels with the Spur', async () => {
    expect(s().constructionContractFromBidComparison(0, '2026-11-02').ok).toBe(true);
    const v = s().construction.vertrag;
    expect(v?.positionen.length).toBeGreaterThan(0);
    // Positions with a contract quantity: since lvprojekt/4 the LV carries its Positionsarten (0047) here too.
    const [p1, p2] = (v?.positionen ?? []).filter((p) => (p.menge ?? 0) > 0);
    // An Aufmaß typed by hand, written as DA11, read back.
    const created = s().constructionMeasurementNew('Aufmaß 1', '2026-11-20');
    const id = created.ok ? (created.id as string) : '';
    s().constructionRateSet(id, { id: 'a1', oz: p1?.oz as string, v: '', kz: '', erlaeuterung: 'EG', abzug: false, faktor: null, fn: '91', ausdruck: `${String((p1?.menge ?? 10) * 1.2).replace('.', ',')} =`, adresse: null });
    const d11 = s().constructionMeasurementDa11(id);
    expect(d11.ok).toBe(true);
    const r = await s().constructionMeasurementLoad({ name: 'zurueck.d11', inhalt: d11.ok ? d11.inhalt : '' });
    expect(r.ok).toBe(true);
    expect(s().construction.aufmasse).toHaveLength(2);
    // A table waits for the column check.
    const csv = `OZ;Ort;Menge\n${p2?.oz};OG;5\n`;
    await s().constructionMeasurementLoad({ name: 'Aufmass.csv', inhalt: new TextEncoder().encode(csv) });
    expect(s().constructionTableOpen?.assignment).toMatchObject({ oz: expect.any(String), menge: expect.any(String) });
    expect(s().constructionTableAdopt().ok).toBe(true);
    // The band ships empty (0063); the planner sets the value.
    expect(constructionEvaluation(s().construction).pruefung?.zeilen.find((z) => z.oz === p1?.oz)?.befund).toBe('ok');
    s().constructionValuesSet({ quantitiesBand: { value: 10, source: 'planer', confirmed: false } });
    const a = constructionEvaluation(s().construction);
    expect(a.pruefung?.zeilen.find((z) => z.oz === p1?.oz)?.befund).toBe('mehrmenge');
    // The LV is untouched.
    expect(s().project?.positions.find((p) => p.oz === p1?.oz)?.source.quantity ?? null).toBe(p1?.menge ?? null);
    // A Nachtrag, approved with a reason.
    s().constructionChangeOrderSet({ id: 'nt1', nr: 'NT 01', titel: 'Zusatz', ursache: 'Planänderung', status: 'angeboten', datum: null, angebotssumme: null, historie: [], positionen: [{ oz: 'N.01.0010', kurztext: 'Zusatz', einheit: p1?.einheit ?? 'm²', menge: 2, ep: 100, bezugOz: p1?.oz ?? null, epGeprueft: null, grund: null }] });
    expect(s().constructionChangeOrderStatus('nt1', 'beauftragt', '').ok).toBe(false);
    expect(s().constructionChangeOrderStatus('nt1', 'beauftragt', 'AG-Schreiben 28.11.').ok).toBe(true);
    // An invoice over all Aufmaße, signed off.
    s().constructionInvoiceSet({ id: 'r1', nr: '1. AR', art: 'abschlag', datum: '2026-11-30', angefordertNetto: null, aufmassIds: s().construction.aufmasse.map((x) => x.id), abgehakt: {}, korrekturen: {}, geprueftNetto: null, status: 'offen' });
    expect(s().constructionInvoiceRelease('r1').ok).toBe(true);
    expect(s().construction.rechnungen[0]?.geprueftNetto).toBeGreaterThan(0);
    expect(s().constructionInvoiceRemove('r1').ok).toBe(false);
    expect(s().project?.log.some((l) => /Abrechnung: 1\. AR geprüft/.test(l.text))).toBe(true);
    // Cost tracking and prints.
    for (const f of ['xlsx', 'pdf', 'csv'] as const) expect(s().constructionCostTrackingFile(f).ok).toBe(true);
    expect(s().constructionMeasurementCheckFile('xlsx').ok).toBe(true);
    expect(s().constructionInvoiceFile('r1', 'pdf').ok).toBe(true);
    // Saved in the Spur's Arbeitsstand and read back.
    const project = projectWithWorkState(s());
    const fields = workStateFields(project as never, { checkRules: s().checkRules, lvOptions: STANDARD_LV_OPTIONS });
    expect(fields.construction?.rechnungen).toHaveLength(1);
    expect(fields.construction?.vertrag?.auftragnehmer).toBe(v?.auftragnehmer);
  });
});

describe('DA11 in the code page of the AVA (0063)', () => {
  it('reads the CP850 example with its umlauts and says which code page it took', async () => {
    const bytes = new Uint8Array(readFileSync(new NodeURL('../../../../beispiele/feuerwache-nordtor/12_Aufmass_Trockenbau_Nordtor_CP850.d11', import.meta.url)));
    const before = s().construction.aufmasse.length;
    const r = await s().constructionMeasurementLoad({ name: '12_Aufmass_Trockenbau_Nordtor_CP850.d11', inhalt: bytes });
    expect(r.ok).toBe(true);
    const a = s().construction.aufmasse[before];
    expect(a?.ansaetze.map((x) => x.erlaeuterung)).toEqual(['Flur Süd', 'Büro Öst', 'Ruheräume', 'Umkl. Süd', 'Fahrz.häl']);
    expect(a?.meldungen[0]).toContain('DOS-Codepage 850');
  });

  it('writes the bytes of the chosen code page, not UTF-8', async () => {
    const bytes = new Uint8Array(readFileSync(new NodeURL('../../../../beispiele/feuerwache-nordtor/12_Aufmass_Trockenbau_Nordtor_CP850.d11', import.meta.url)));
    await s().constructionMeasurementLoad({ name: 'a.d11', inhalt: bytes });
    const id = s().construction.aufmasse.at(-1)?.id as string;
    const ansi = s().constructionMeasurementDa11(id);
    const oem = s().constructionMeasurementDa11(id, 'cp850');
    if (!ansi.ok || !oem.ok) throw new Error('kein DA11');
    expect([...(ansi.inhalt as Uint8Array)]).toContain(0xfc); // ü in Windows-1252
    expect([...(oem.inhalt as Uint8Array)]).toContain(0x81); // ü in CP850
    expect(ansi.mime).toBe('text/plain;charset=windows-1252');
    expect(oem.mime).toBe('text/plain;charset=ibm850');
  });
});
