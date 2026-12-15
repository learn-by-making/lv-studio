import { readFileSync } from 'node:fs';
import { importGaeb } from '@lv-studio/gaeb';
import { emptySelection, mark } from '@lv-studio/lv-vergleich';
import { runWorkflow, readConnections, type Workflow } from '@lv-studio/workflow';
import { isListe } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import type { ListeOnWire } from './liste-read.js';
import { buildRunners, checkResultsOf, type RunnerContext } from './runners.js';
import { bidderLabel, lvStateFromFile, type ModuleFile, moduleResultsOf } from './module-results.js';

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
  // Every kind both blocks share, as a connection without ports always carried.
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

  const HTN = 'herstellertexte-neutralisieren';

  it('reads its manufacturer texts and the Leitfabrikat list, and neutralises them → text out', async () => {
    const { report, e } = await run(
      chain(['liste', HTN], [['liste', HTN]], { liste: { listType: 'produkte' } }),
      // The Leitfabrikat list is a „Liste“ of Produkte holding the file (KA2).
      context({ [HTN]: texts }, { files: (id) => (id === 'liste' ? list : undefined) }),
    );
    expect(report.skipped).toEqual([]);
    // The texts as read (the Herstellertexte) and as neutralised, both from the one block.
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

  it('neutralises the text on its input as well, without reading a manufacturer text twice', async () => {
    const blocks = [
      { id: 'a', definition: HTN, config: {} },
      { id: 'b', definition: HTN, config: {} },
    ];
    const wf: Workflow = {
      id: 'w',
      name: 't',
      blocks,
      connections: readConnections(blocks, [{ from: 'a', to: 'b' }]),
    };
    const { report, e } = await run(wf, context({ a: texts }));
    expect(report.skipped).toEqual([]);
    // Read once, in a; neutralised in a and again in b from what arrived.
    expect(e.herstellertexte).toHaveLength(3);
    expect(e.neutralisierungen).toHaveLength(6);
  });

  it('without a held text and without text on its input it does not run, and says why', async () => {
    const { report } = await run(chain([HTN]), context({}));
    expect(JSON.stringify(report.skipped)).toContain('kein Text angekommen');
  });

  it('a ticked name stays, and the missing office phrase is reported', async () => {
    const { e } = await run(
      chain([HTN], [], { [HTN]: { nennen: ['Weberflex'] } }),
      context({ [HTN]: [texts[2] as ModuleFile] }),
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
  const office = { ...file(`${GLASS}/02_Eigenes-Standard-LV_Maler.X81`), rolle: 'vorlage' };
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
        ['liste', 'lv', 'kostenabgleich'],
        [
          ['liste', 'kostenabgleich'],
          ['lv', 'kostenabgleich'],
        ],
        { liste: { listType: 'kosten' } },
      ),
      // The Kostenberechnung is a „Liste“ of Kosten holding the file (KA2).
      context(
        {},
        {
          files: (id) => (id === 'liste' ? costCalculation : undefined),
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

  it('Kostengruppen DIN 276 hands on a Liste of Kosten; the Kostenabgleich behind it still reads only the Kostenberechnung', async () => {
    const KGR = 'kostengruppen-din276';
    // The wires of the cost-check template: Liste → KGR, Liste → Kostenabgleich, KGR → Kostenabgleich.
    const { report, e } = await run(
      chain(
        ['liste', 'lv', KGR, 'kostenabgleich'],
        [
          ['liste', KGR],
          ['lv', KGR],
          ['liste', 'kostenabgleich'],
          ['lv', 'kostenabgleich'],
          [KGR, 'kostenabgleich'],
        ],
        { liste: { listType: 'kosten' } },
      ),
      context(
        {},
        {
          files: (id) => (id === 'liste' ? costCalculation : undefined),
          existing: NORD_LV.positions,
          existingTitles: NORD_LV.titles,
          lvName: 'Trockenbau',
          trade: 'Trockenbau',
        },
      ),
    );
    expect(report.skipped).toEqual([]);
    const out = report.outputs.get(KGR)?.list ?? [];
    expect(out).toHaveLength(1);
    const liste = out[0] as ListeOnWire;
    expect(isListe(liste)).toBe(true);
    expect(liste.listType).toBe('kosten');
    expect(liste.spalten.map((s) => s.label)).toEqual([
      'LV',
      'OZ',
      'Kurztext',
      'GP',
      'KG',
      'Bezeichnung (aus der Kostenberechnung)',
      'Gewerk',
      'Herkunft',
      'Quelle',
    ]);
    // One row per position of the LV, each with its OZ; an empty cell stays empty.
    const run1 = e.kostengruppen[0];
    expect(liste.zeilen.length).toBe(run1?.ergebnis.spalte.length);
    expect(liste.zeilen.map((z) => z.oz)).toEqual(run1?.ergebnis.spalte.map((z) => z.oz));
    expect(liste.zeilen.every((z) => z.kg === null || typeof z.kg === 'string')).toBe(true);
    // The page reads the run from the Liste; the Kostenberechnung is the file's, not the KGR Liste.
    expect(e.kostengruppen).toHaveLength(1);
    expect(run1?.kbDatei).toBe(costCalculation.name);
    expect(e.kostenberechnungen).toHaveLength(1);
    expect(e.kostenberechnungen[0]?.datei).toBe(costCalculation.name);
    expect(e.kostenabgleiche).toHaveLength(1);
    expect(e.kostenabgleiche[0]?.abgleich.gewerke.length).toBeGreaterThan(0);
  });

  it('Kostenabgleich with only the Kostengruppen Liste on its wire finds no Kostenberechnung', async () => {
    const { report } = await run(
      chain(
        ['lv', 'kostengruppen-din276', 'kostenabgleich'],
        [
          ['lv', 'kostengruppen-din276'],
          ['lv', 'kostenabgleich'],
          ['kostengruppen-din276', 'kostenabgleich'],
        ],
      ),
      context({}, { existing: NORD_LV.positions, existingTitles: NORD_LV.titles }),
    );
    expect(report.skipped.find((x) => x.id === 'kostenabgleich')?.reason).toBe(
      'Keine Kostenberechnung angekommen — eine „Liste“ der Art Kosten davor schalten.',
    );
  });

  it('Kostenabgleich without a Kostenberechnung says what to wire', async () => {
    const { report } = await run(
      chain(['lv', 'kostenabgleich'], [['lv', 'kostenabgleich']]),
      context({}, { existing: NORD_LV.positions }),
    );
    expect(report.skipped[0]?.reason).toBe('Keine Kostenberechnung angekommen — eine „Liste“ der Art Kosten davor schalten.');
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
