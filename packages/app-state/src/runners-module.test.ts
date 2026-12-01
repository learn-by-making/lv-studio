import { readFileSync } from 'node:fs';
import { importGaeb } from '@lv-studio/gaeb';
import { emptySelection, mark } from '@lv-studio/lv-vergleich';
import { runWorkflow, readConnections, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { buildRunners, checkResultsOf, type RunnerContext } from './runners.js';
import { bidderLabel, lvStateFromFile, type ModuleFile, moduleResultsOf } from './runners-module.js';

const file = (path: string): ModuleFile => ({
  name: path.split('/').at(-1) as string,
  inhalt: new Uint8Array(readFileSync(new URL(`../../../beispiele/${path}`, import.meta.url))),
});
const text = (d: ModuleFile) => new TextDecoder().decode(d.inhalt as Uint8Array);

const GLASS = 'atelierhaus-glashuette';
const NORD = 'feuerwache-nordtor';
const X83 = file(`${NORD}/01_LV_Trockenbau_Nordtor.X83`);
const X84 = file(`${NORD}/02_Angebot_Hanseklar_Trockenbau_Nordtor.X84`);
const NORD_LV = importGaeb(text(X83), X83.name);

/** A chain from definitions and wires; block ids are the definitions. */
function chain(
  defs: string[],
  wires: [string, string][] = [],
  config: Record<string, Record<string, unknown>> = {},
): Workflow {
  const blocks = defs.map((d) => ({ id: d, definition: d, config: config[d] ?? {} }));
  // Every kind both blocks share, as a connection without ports always carried (0058).
  const connections = readConnections(blocks, wires.map(([from, to]) => ({ from, to })));
  return { id: 'w', name: 't', blocks, connections };
}

function context(
  files: Record<string, ModuleFile[]>,
  extra: Partial<RunnerContext> = {},
): RunnerContext {
  return {
    existing: [],
    fileList: (id: string) => files[id] ?? [],
    ...extra,
  } as unknown as RunnerContext;
}

async function run(wf: Workflow, ctx: RunnerContext) {
  const report = await runWorkflow(wf, buildRunners(ctx));
  return { report, e: moduleResultsOf(report.outputs, report.ran) };
}

describe('a bidder’s name in the Preisspiegel', () => {
  it('is the planner’s, else Name1 of the X84’s <CTR> (entities resolved), else „Angebot n (file)“', () => {
    const sued = file('lindenhof/14_Angebot_Belag-und-Boden-Sued_Bodenbelag_Lindenhof.X84');
    expect(bidderLabel(sued, 1, {})).toBe('Belag & Boden Süd (fiktiv)');
    expect(bidderLabel({ ...sued, rolle: 'Bieter B' }, 1, {})).toBe('Bieter B');
    expect(bidderLabel(sued, 1, { [sued.name]: 'Süd GmbH' })).toBe('Süd GmbH');
    const bare = { name: 'ohne.X84', inhalt: '<GAEB><Award><DP>84</DP><BoQ/></Award></GAEB>' };
    expect(bidderLabel(bare, 2, {})).toBe('Angebot 3 (ohne.X84)');
  });
});

describe('Produkte blocks', () => {
  const texts = [
    file(`${GLASS}/04_Herstellertext_Farbwerk-Nordlicht_Silikatfarbe.txt`),
    file(`${GLASS}/04_Herstellertext_Teppichwerk-Hallig_Sauberlauf.txt`),
    file(`${GLASS}/04_Herstellertext_Weber-und-Sohn_Kautschuk.txt`),
  ];
  const list = file(`${GLASS}/06_Leitfabrikate_Glashuette.xlsx`);

  it('reads manufacturer texts and the Leitfabrikat list, and neutralises text in → text out', async () => {
    const { report, e } = await run(
      chain(
        ['herstellertexte', 'leitfabrikat-liste', 'neutralisieren'],
        [
          ['herstellertexte', 'neutralisieren'],
          ['leitfabrikat-liste', 'neutralisieren'],
        ],
      ),
      context({ herstellertexte: texts, 'leitfabrikat-liste': [list] }),
    );
    expect(report.skipped).toEqual([]);
    expect(e.herstellertexte).toHaveLength(3);
    expect(e.leitfabrikate[0]?.liste.length).toBeGreaterThan(0);
    expect(e.neutralisierungen).toHaveLength(3);
    // Nothing ticked: no name the texts' readers found survives in the proposal.
    for (const n of e.neutralisierungen) {
      for (const name of n.neutralisierung.namen) {
        expect(name.nennen).toBe(false);
        expect(n.neutralisierung.text).not.toContain(name.name);
      }
    }
  });

  it('a ticked name stays, and the missing office phrase is reported', async () => {
    const { e } = await run(
      chain(['herstellertexte', 'neutralisieren'], [['herstellertexte', 'neutralisieren']], {
        neutralisieren: { nennen: ['Weberflex'] },
      }),
      context({ herstellertexte: [texts[2] as ModuleFile] }),
    );
    const n = e.neutralisierungen[0]?.neutralisierung;
    const weber = n?.namen.find((x) => x.name === 'Weberflex');
    if (weber) {
      expect(weber.nennen).toBe(true);
      expect(n?.meldungen.some((m) => m.text.includes('Gleichwertigkeitsformulierung fehlt'))).toBe(
        true,
      );
    }
  });

  it('Produktcheck reports on the LV, never changes it, and is not a CheckResult', async () => {
    const before = JSON.stringify(NORD_LV.positions);
    const { report, e } = await run(
      chain(['lv', 'produktcheck'], [['lv', 'produktcheck']]),
      context({}, { existing: NORD_LV.positions, existingTitles: NORD_LV.titles }),
    );
    expect(e.produktchecks).toHaveLength(1);
    // Without a list the two list checks are „nicht geprüft", not silently empty.
    expect(e.produktchecks[0]?.notRun.length).toBe(2);
    expect(JSON.stringify(NORD_LV.positions)).toBe(before);
    expect(checkResultsOf(report.outputs, report.ran)).toEqual([]);
  });
});

describe('LV-Vergleich blocks', () => {
  const office = { ...file(`${GLASS}/02_Buero-Standard-LV_Maler.X81`), rolle: 'vorlage' };
  const foreign = { ...file(`${GLASS}/03_Fremd-LV_Bodenbelag_Glashuette.X81`), rolle: 'fremd' };

  it('compares two held files; three LVs without a choice is a question', async () => {
    const { e } = await run(chain(['lv-vergleich']), context({ 'lv-vergleich': [office, foreign] }));
    expect(e.vergleiche[0]?.left).toBe(office.name);
    expect(e.vergleiche[0]?.right).toBe(foreign.name);

    const three = await run(
      chain(['lv', 'lv-vergleich'], [['lv', 'lv-vergleich']]),
      context({ 'lv-vergleich': [office, foreign] }, { existing: NORD_LV.positions }),
    );
    expect(three.report.skipped.find((x) => x.id === 'lv-vergleich')?.reason).toMatch(
      /links und rechts wählen/,
    );
  });

  it('Übernehmen proposes the selection with an empty quantity into the LV', async () => {
    const state = lvStateFromFile(office);
    let selection = emptySelection();
    for (const p of state.positions.slice(0, 3))
      selection = mark(selection, state, p.key, 'uebernehmen');
    const { report, e } = await run(
      chain(['uebernehmen-bewerten', 'lv'], [['uebernehmen-bewerten', 'lv']], {
        'uebernehmen-bewerten': { auswahl: selection },
      }),
      context({}, { existing: [], moduleKey: 'vorlage' }),
    );
    expect(e.gliederungen[0]?.proposals).toHaveLength(3);
    const lv = report.outputs.get('lv')?.lv?.[0] as {
      positions: { quantityMissing?: boolean; source: { quantity: number } }[];
    };
    expect(lv.positions).toHaveLength(3);
    expect(lv.positions.every((p) => p.quantityMissing === true && p.source.quantity === 0)).toBe(true);
  });

  it('Übernehmen without a selection says so', async () => {
    const { report } = await run(chain(['uebernehmen-bewerten']), context({}));
    expect(report.skipped[0]?.reason).toMatch(/Noch keine Position markiert/);
  });
});

describe('Kosten blocks', () => {
  const costCalculation = file('grundschule-weidengrund/05_Kostenberechnung_Lose_Weidengrund.xlsx');

  it('reads the Kostenberechnung and compares the LV against it, reporting only', async () => {
    const { report, e } = await run(
      chain(
        ['kostenberechnung-lesen', 'lv', 'kostenabgleich'],
        [
          ['kostenberechnung-lesen', 'kostenabgleich'],
          ['lv', 'kostenabgleich'],
        ],
      ),
      context(
        { 'kostenberechnung-lesen': [costCalculation] },
        {
          existing: NORD_LV.positions,
          existingTitles: NORD_LV.titles,
          lvName: 'Trockenbau',
          trade: 'Trockenbau',
        },
      ),
    );
    expect(report.skipped).toEqual([]);
    expect(e.kostenberechnungen[0]?.kb.gruppen.length).toBeGreaterThan(0);
    expect(e.kostenabgleiche[0]?.abgleich.gewerke.length).toBeGreaterThan(0);
    // Mengen und Preise beside the money comparison: every row's two effects add up to its difference.
    const k = e.kostenabgleiche[0]?.kennwerte;
    expect(k).toBeDefined();
    for (const z of k?.zeilen ?? []) {
      if (z.differenz === null || z.mengenEffekt === null || z.preisEffekt === null) continue;
      expect(Math.abs(z.mengenEffekt + z.preisEffekt - z.differenz)).toBeLessThan(0.02);
    }
  });

  it('Kostenabgleich without a Kostenberechnung says what to wire', async () => {
    const { report } = await run(
      chain(['lv', 'kostenabgleich'], [['lv', 'kostenabgleich']]),
      context({}, { existing: NORD_LV.positions }),
    );
    expect(report.skipped[0]?.reason).toMatch(/Kostenberechnung lesen/);
  });

  it('Schätzpreise proposes and does not write a price', async () => {
    const withoutPrice = NORD_LV.positions.map((p) => ({ ...p, unitPrice: null }));
    const { e } = await run(
      chain(['lv', 'schaetzpreise'], [['lv', 'schaetzpreise']]),
      // The offer's prices as the price base: an own priced LV is a source too.
      context(
        {
          schaetzpreise: [
            {
              ...X83,
              name: 'Vergabe.X83',
              inhalt: text(X84).replace(/<DP>84<\/DP>/, '<DP>83</DP>'),
            },
          ],
        },
        { existing: withoutPrice },
      ),
    );
    expect(e.schaetzpreise).toHaveLength(1);
    expect(withoutPrice.every((p) => p.unitPrice === null)).toBe(true);
  });
});

describe('Preisauffächerung', () => {
  it('fans the LV out against a price table: one column per source, the own EP against the range', async () => {
    const p = { ...(NORD_LV.positions.find((q) => q.unit.trim() !== '') as (typeof NORD_LV.positions)[number]), unitPrice: 50 };
    const lv = NORD_LV.positions.map((q) => (q.key === p.key ? p : q));
    const short = p.source.shortText;
    const table = ['Kurztext;Einheit;EP;Quelle', `${short};${p.unit};40;Projekt A`, `${short};${p.unit};60;Projekt B`].join('\n');
    const { e } = await run(
      chain(['lv', 'schaetzpreise'], [['lv', 'schaetzpreise']]),
      context({ schaetzpreise: [{ name: 'Preise.csv', inhalt: table }] }, { existing: lv }),
    );
    const a = e.schaetzpreise[0]?.auffaecherung;
    expect(a?.quellen).toEqual(['Projekt A', 'Projekt B']);
    const z = a?.zeilen.find((r) => r.positionKey === p.key);
    expect(z?.anzahl).toBe(2);
    expect(z?.eigenerEp).toBe(50);
    expect(z?.lage).toBe('in');
  });
});

describe('Rückimport blocks', () => {
  it('compares the X84 with the LV; applying is a store action', async () => {
    const before = JSON.stringify(NORD_LV.positions);
    const { e } = await run(
      chain(
        ['lv', 'ava-rueckimport', 'preisspiegel'],
        [
          ['lv', 'ava-rueckimport'],
          ['lv', 'preisspiegel'],
        ],
      ),
      context(
        { 'ava-rueckimport': [X84], preisspiegel: [{ ...X84, rolle: 'Bieter A' }] },
        { existing: NORD_LV.positions },
      ),
    );
    const r = e.rueckimporte[0];
    expect(r?.vergleich.zahlen.beide).toBe(15);
    expect(r?.vorschau.operationen.filter((o) => o.art === 'preis')).toHaveLength(15);
    expect(JSON.stringify(NORD_LV.positions)).toBe(before);
    expect(e.preisspiegel[0]?.bieter).toEqual(['Bieter A']);
  });

  it('the Nordtor demo with four offers: an incomplete bid is unranked, a discount typed by hand counts (0063)', async () => {
    const bids = [
      { ...X84, rolle: 'Hanseklar Trockenbau' },
      { ...file(`${NORD}/09_Angebot_Brandschutzbau-Nord_Trockenbau_Nordtor.X84`), rolle: 'Brandschutzbau Nord' },
      { ...file(`${NORD}/10_Angebot_Kaiser-Innenausbau_Trockenbau_Nordtor.X84`), rolle: 'Kaiser Innenausbau' },
      { ...file(`${NORD}/11_Angebot_Deckenbau-Elbe_Trockenbau_Nordtor.X84`), rolle: 'Deckenbau Elbe' },
    ];
    const { e } = await run(
      chain(['lv', 'preisspiegel'], [['lv', 'preisspiegel']], {
        preisspiegel: { referenz: false, nachlaesse: { 'Deckenbau Elbe': { prozent: 3 } } },
      }),
      context({ preisspiegel: bids }, { existing: NORD_LV.positions }),
    );
    const w = e.preisspiegel[0]?.wertung;
    expect(e.preisspiegel[0]?.bieter).toHaveLength(4);
    const nord = w?.zeilen.find((z) => z.bieter === 'Brandschutzbau Nord');
    expect(nord).toMatchObject({ rang: null, ohnePreis: 1 });
    const elbe = w?.zeilen.find((z) => z.bieter === 'Deckenbau Elbe');
    expect(elbe?.nachlass).toBeGreaterThan(0);
    expect(elbe?.wertungssumme).toBeCloseTo((elbe?.summe as number) * 0.97, 1);
    expect(w?.zeilen.filter((z) => z.rang !== null).map((z) => z.bieter)).toHaveLength(3);
  });

  it('two files and none chosen is a question, not a pick', async () => {
    const x86 = file(`${NORD}/03_Auftrag_Trockenbau_Nordtor.X86`);
    const { report } = await run(
      chain(['lv', 'ava-rueckimport'], [['lv', 'ava-rueckimport']]),
      context({ 'ava-rueckimport': [X84, x86] }, { existing: NORD_LV.positions }),
    );
    expect(report.skipped[0]?.reason).toMatch(/Mehrere Dateien/);
  });
});

describe('Lese-LV blocks', () => {
  it('comments from the annotation list → Hinweistabelle → Einarbeiten targets', async () => {
    const csv = file(`${NORD}/06_Kommentare_Lese-LV_Nordtor.csv`);
    const { report, e } = await run(
      chain(
        ['pdf-kommentare', 'hinweistabelle', 'einarbeiten'],
        [
          ['pdf-kommentare', 'hinweistabelle'],
          ['hinweistabelle', 'einarbeiten'],
        ],
      ),
      context({ 'pdf-kommentare': [csv] }, { existing: NORD_LV.positions }),
    );
    expect(report.skipped).toEqual([]);
    expect(e.kommentare[0]?.kommentare).toHaveLength(8);
    expect(e.hinweistabellen[0]?.zeilen).toHaveLength(8);
    expect(e.einarbeiten[0]?.ziele).toHaveLength(8);
  });

  it('reads the annotated PDF', async () => {
    const pdf = file(`${NORD}/05_Lese-LV_Trockenbau_Nordtor_mit_Kommentaren.pdf`);
    const { e } = await run(chain(['pdf-kommentare']), context({ 'pdf-kommentare': [pdf] }));
    expect(e.kommentare[0]?.kommentare).toHaveLength(8);
  });
});
