// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { BETA_02_FORMAT_REFUSAL, isOldLvKind, STANDS_FORMAT_REFUSAL, LVPROJEKT3_RENAMES, OLDER_FORMAT_REFUSAL, parse, serialize, workflowNodesOf } from '@lv-studio/stapel';
import { SCHEMA_VERSION } from '@lv-studio/lv-model';
import { allBlocks, blockById, blockFingerprints, blockOf, mainLvBlock, readPlugs, reportId, workflowIssues, type WorkflowKind } from '@lv-studio/workflow';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inFilesInto } from './ablage.js';
import { LINDENHOF_IDS } from './example-lindenhof.js';
import { rowsFrom } from './examples-sources.js';
import { confirmEstimatedPrices, estimatedPricesOf, estimateRows } from './estimates.js';
import { base64ToBytes, type ExampleId, exampleFilesFromBase64, loadExample } from './examples.js';
import { lvDateForTrack } from './fahrplan.js';
import { registerFrom } from './areas/index.js';
import { nodeStations } from './navigation.js';
import { projectFrom, trackLastRun, useStack } from './stack-store.js';
import { runMarksNow } from './refresh.js';
import { useStore } from './store.js';

const ROOT = fileURLToPath(new NodeURL('../../../beispiele/', import.meta.url));

/** The same layout the bundler writes: `ordner/datei`, Sonnenhof under `sonnenhof/`. */
function allFiles(): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const dir of readdirSync(ROOT)) {
    if (dir.startsWith('_') || !statSync(join(ROOT, dir)).isDirectory()) continue;
    for (const name of readdirSync(join(ROOT, dir))) {
      // One level of subfolders (the Kranhafen post folder), as the bundler does.
      if (statSync(join(ROOT, dir, name)).isDirectory()) {
        for (const sub of readdirSync(join(ROOT, dir, name))) {
          if (!/\.(eml|msg|json|pdf|xlsx|txt)$/i.test(sub) || /^LIESMICH/i.test(sub)) continue;
          out[`${dir}/${name}/${sub}`] = new Uint8Array(readFileSync(join(ROOT, dir, name, sub)));
        }
        continue;
      }
      if (
        !/\.(xlsx|x8[1-6]|ifc|ids|csv|txt|md|pdf|json|eml|msg)$/i.test(name) ||
        /^LIESMICH/i.test(name)
      )
        continue;
      out[`${dir}/${name}`] = new Uint8Array(readFileSync(join(ROOT, dir, name)));
    }
  }
  for (const name of [
    'Raumliste_Sonnenhof.csv',
    'Tuerliste_Sonnenhof_EG.csv',
    'Einbauten_Sonnenhof_EG.csv',
  ]) {
    out[`sonnenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
  }
  return out;
}

const FILES = allFiles();

// As the apps do: each run of the engine is remembered in its Spur, so the stations have a state.
const stopRunMemory = trackLastRun();
afterAll(() => stopRunMemory());

beforeEach(() => {
  useStack.setState({
    stack: null,
    activeTrack: null,
    activeTrade: null,
    loaded: null,
    message: null,
  });
  useStore.getState().newProject();
});

/** Live positions of a Spur as stored in the stack (after write-back). */
function positionsIn(trackId: string): number {
  const track = useStack.getState().stack?.tracks.find((s) => s.id === trackId);
  if (!track?.content) return 0;
  return projectFrom(track.content).positions.filter((p) => !p.flags.isRemoved).length;
}

function trackContent(trackId: string): unknown {
  return useStack.getState().stack?.tracks.find((s) => s.id === trackId)?.content;
}

function step(trackId: string, id: string) {
  return useStack
    .getState()
    .stack?.tracks.find((s) => s.id === trackId)
    ?.steps.find((x) => x.id === id);
}

/** A station of the LV track: the block of `definition` in the Workflow node of `kind`. */
function station(trackId: string, kind: WorkflowKind, definition: string) {
  const track = useStack.getState().stack?.tracks.find((s) => s.id === trackId);
  const node = track ? workflowNodesOf(track).find((n) => n.kind === kind) : undefined;
  if (!track || !node) return undefined;
  return nodeStations(track, node, track.trade ?? null).find((x) => x.definition === definition);
}

/** A station that ran: done, or done with something to look at (warnings) — not waiting, not failed. */
function ran(s: { state: string } | undefined): boolean {
  return s?.state === 'erledigt' || s?.state === 'offen';
}

function tradeNames(): string[] {
  return useStack.getState().stack?.trades.map((g) => g.name) ?? [];
}

describe('beispielDateienAusBase64', () => {
  it('decodes like Buffer, without atob', () => {
    const bytes = FILES['sonnenhof/Raumliste_Sonnenhof.csv'] as Uint8Array;
    const b64 = Buffer.from(bytes).toString('base64');
    expect(base64ToBytes(b64)).toEqual(bytes);
    expect(
      exampleFilesFromBase64({ 'a/b.txt': Buffer.from('Grüße').toString('base64') })['a/b.txt'],
    ).toEqual(new Uint8Array(Buffer.from('Grüße')));
  });
});

describe('ladeBeispiel', () => {
  it('Weidengrund: 15 lots from the Kostenberechnung, surface and door Spuren filled, Terminplan', async () => {
    const report = await loadExample('weidengrund', FILES);
    expect(report.ok).toBe(true);
    const stack = useStack.getState().stack!;
    expect(stack.trades).toHaveLength(15);
    expect(stack.trades.find((g) => g.name === 'Maler')?.lot).toBe('09');
    expect(stack.trades.find((g) => g.name === 'Rohbau')?.costGroup).toBe('300');
    for (const g of ['bodenbelag', 'maler', 'estrich', 'fliesen']) {
      expect(positionsIn(`${g}/lv-erstellung`), g).toBeGreaterThan(0);
    }
    const joiner = report.trades.find((g) => g.trade.startsWith('Tischler'));
    expect(joiner?.loaded).toEqual(['02_Tuerliste_Weidengrund.xlsx']);
    expect(joiner?.positions).toBeGreaterThan(0);
    // List Spur: no room list wire from the Grundlagen.
    expect(
      stack.inflows.some((z) => z.to.track === joiner?.track && z.from.output === 'raeume'),
    ).toBe(false);
    // Rohbau has no planning file. Its Leistungsfächer is postponed since B5.24 („in Vorbereitung“): it
    // stays in the LV-Erstellung, planned and visible, runs not and gives no position; nothing pretends.
    const shell = report.trades.find((g) => g.trade === 'Rohbau');
    expect(shell?.notLoaded[0]).toMatch(/Keine Planungsdatei für Los 01 Rohbau: der Leistungsfächer ist in Vorbereitung/);
    const shellLv = projectFrom(trackContent('rohbau/lv-erstellung')).positions.filter((p) => !p.flags.isRemoved);
    expect(shellLv).toEqual([]);
    expect(shell?.positions).toBe(0);
    const shellTrack = stack.tracks.find((t) => t.id === 'rohbau/lv-erstellung');
    const shellBlocks = shellTrack ? allBlocks(shellTrack.workflow).map((f) => f.block.definition) : [];
    expect(shellBlocks).toContain('leistungsfaecher');
    for (const retired of ['baustelleneinrichtung', 'geruest', 'stundenlohn']) expect(shellBlocks).not.toContain(retired);
    expect(shellTrack ? workflowNodesOf(shellTrack).map((n) => n.kind) : []).not.toContain('overarching');
    const dates = stack.tools.dates as
      | { lose: unknown[]; vorgaenge: unknown[] }
      | undefined;
    expect(dates?.vorgaenge.length).toBe(15);
    expect(dates?.lose.length).toBe(15);
    // Fahrplan derived, not set by hand.
    const painter = stack.tracks.find((s) => s.id === 'maler/lv-erstellung');
    expect(painter?.steps.find((s) => s.id === 'quellen')?.state).not.toBe('fehlt');
    expect(painter?.steps.find((s) => s.id === 'abgleich-kb')?.state).not.toBe('wartet');
    // The Vergabeterminplan block: LV deadlines as a fact.
    expect(positionsIn('rohbau/lv-erstellung')).toBe(0);
    expect(lvDateForTrack(stack, 'maler/lv-erstellung')?.text).toMatch(/LV fertig bis/);
  }, 60_000);

  it('Kranhafen: Bodenbelag, Maler, Trockenbau, Türen; rooms and doors from the model', async () => {
    const report = await loadExample('kranhafen', FILES);
    expect(tradeNames()).toEqual(['Bodenbelag', 'Maler', 'Trockenbau', 'Türen']);
    expect(positionsIn('bodenbelag/lv-erstellung')).toBeGreaterThan(0);
    expect(report.trades.find((g) => g.trade === 'Türen')?.positions).toBeGreaterThan(0);
    expect(
      report.trades.find((g) => g.trade === 'Trockenbau')?.notLoaded.length,
    ).toBeGreaterThan(0);
    // Trockenbau from the PDF takeoff, the register, post.
    expect(report.trades.map((g) => g.trade)).toEqual([
      'Bodenbelag',
      'Maler',
      'Trockenbau',
      'Türen',
    ]);
    expect(positionsIn('trockenbau/lv-erstellung')).toBeGreaterThan(0);
    expect(report.trades.find((g) => g.trade === 'Trockenbau')?.positions).toBeGreaterThan(0);
    const stack = useStack.getState().stack!;
    expect(registerFrom(stack)?.eintraege.length).toBeGreaterThan(0);
    expect(positionsIn('maler/lv-erstellung')).toBeGreaterThan(0);
    // The Bausteine of „Übergeordnete Positionen“ are retired: no Gerüst, no node of the kind.
    const painter = stack.tracks.find((s) => s.id === 'maler/lv-erstellung');
    expect(painter ? workflowNodesOf(painter).map((n) => n.kind) : []).not.toContain('overarching');
    for (const retired of ['baustelleneinrichtung', 'geruest', 'stundenlohn']) expect(painter ? blockOf(painter.workflow, retired) : undefined).toBeUndefined();
    // The model's rooms in Planung, the Kostenabgleich in its own workflow; nothing beside the nodes.
    expect(painter?.workflow.blocks.every((b) => b.definition === 'workflow')).toBe(true);
    const fromModel = allBlocks(painter?.workflow ?? { id: '', name: '', blocks: [], connections: [] }).find((f) => f.block.definition === 'modell-liste');
    expect(fromModel?.path).toEqual(['wf-planning']);
    // „Modell → Liste“ of Räume (KA2.3).
    expect(fromModel?.block.config.rows).toBe('raeume');
    expect(station('maler/lv-erstellung', 'cost-check', 'kostenabgleich')?.state).not.toBe('wartet');
    expect(stack.tools.mailbox).toBeDefined();
    expect(report.hints.some((h) => h.startsWith('Post'))).toBe(true);
    // Kostenberechnung in the Grundlagen, Abgleich KB in the surface Gewerke.
    expect(step('grundlagen', 'kostenberechnung')?.state).toBe('erledigt');
    expect(step('bodenbelag/lv-erstellung', 'abgleich-kb')?.state).not.toBe('wartet');
  }, 60_000);

  it('Glashütte: Maler and Bodenbelag, templates in Vorlagen, rooms in Mengen', async () => {
    const report = await loadExample('glashuette', FILES);
    expect(tradeNames()).toEqual(['Maler', 'Bodenbelag']);
    expect(positionsIn('bodenbelag/lv-erstellung')).toBeGreaterThan(0);
    expect(report.hints.some((h) => h.startsWith('Texte Maler'))).toBe(true);
    // One LV per Gewerk: the 12 positions of the office's template (quantities missing, from
    // „Referenz-LVs“ through „Positionen“) beside the surface positions of the room list (Mengen).
    const painter = projectFrom(trackContent('maler/lv-erstellung')).positions.filter((p) => !p.flags.isRemoved);
    const adopted = painter.filter((p) => p.key.startsWith('vorlage:'));
    expect(adopted).toHaveLength(12);
    expect(adopted.every((p) => p.quantityMissing === true)).toBe(true);
    expect(painter.filter((p) => p.key.startsWith('flaechen:')).length).toBeGreaterThan(0);
    // Vergleich and Produkte (Herstellertexte neutralisieren) as stations of their Workflow nodes.
    expect(ran(station('maler/lv-erstellung', 'reference-lvs', 'lv-vergleich'))).toBe(true);
    expect(ran(station('maler/lv-erstellung', 'products', 'herstellertexte-neutralisieren'))).toBe(true);
    expect(ran(station('maler/lv-erstellung', 'products', 'liste'))).toBe(true);
  }, 60_000);

  it('Nordtor: X83 as hand positions; Rückimport X84/X86 and Preisspiegel in Export; Lese-LV comments', async () => {
    const report = await loadExample('nordtor', FILES);
    expect(tradeNames()).toEqual(['Trockenbau']);
    // 15 from the X83, plus the Ausführungsbeschreibung; no Vortext, no Wahl pair.
    expect(positionsIn('trockenbau/lv-erstellung')).toBe(16);
    // The issued LV in the Export Spur carries the offer's prices as manual EPs.
    const exp = projectFrom(trackContent('trockenbau/lv-erstellung'));
    expect(
      exp.positions.filter((p) => p.manualPrice?.reason.startsWith('Rückimport')).length,
    ).toBe(15);
    expect(report.hints.some((h) => h.includes('X86') && h.includes('Konflikt'))).toBe(true);
    // Rückimport in „Ausgabe“, the comments in „Lese-LV“: stations of their Workflow nodes.
    expect(ran(station('trockenbau/lv-erstellung', 'output', 'ava-rueckimport'))).toBe(true);
    expect(ran(station('trockenbau/lv-erstellung', 'proof-lv', 'pdf-kommentare'))).toBe(true);
    // Lese-LV: 8 comments, 7 answered from sheet 07, one left to work in.
    expect(report.hints).toContainEqual(expect.stringMatching(/^Lese-LV Trockenbau: 8 Kommentar\(e\).*; 1 offen zum Einarbeiten\.$/));
    // The issued LV is the LV: no Planung and no Mengen in this LV-Erstellung.
    const track = useStack.getState().stack?.tracks.find((s) => s.id === 'trockenbau/lv-erstellung');
    expect(track ? workflowNodesOf(track).map((n) => n.kind) : []).not.toContain('planning');
    // NE14.4: the four offers come in at IN, each on a plug with the Rolle Angebot; the Preisspiegel holds
    // none itself, and compares as before (the same bidders, sums and empty prices).
    const s = useStore.getState();
    const mirrorBlock = allBlocks(s.workflow).find((f) => f.block.definition === 'preisspiegel')?.block;
    expect(s.blockFiles[mirrorBlock?.id ?? ''] ?? []).toEqual([]);
    const plugs = allBlocks(s.workflow).filter((f) => f.block.definition === 'eingang').flatMap((f) => readPlugs(f.block.config));
    expect(plugs.filter((p) => p.role === 'angebot').map((p) => p.source?.file.slice(0, 2)).sort()).toEqual(['02', '09', '10', '11']);
    expect(plugs.filter((p) => p.role === 'ausschreibung').map((p) => [p.kind, p.source ?? null])).toEqual([['lv', null]]);
    // Every wire fits its plug's Rolle: nothing reported.
    expect(workflowIssues(s.workflow).filter((i) => i.text.includes('passt nicht'))).toEqual([]);
    const mirror = s.moduleResults.preisspiegel.at(-1);
    expect(mirror?.bieter).toEqual(['Hanseklar Trockenbau', 'Brandschutzbau Nord', 'Kaiser Innenausbau', 'Deckenbau Elbe']);
    expect(mirror?.summen.map((x) => [x.summe, x.ohnePreis])).toEqual([
      [174108.51, 1],
      [123948.98, 2],
      [188246.56, 1],
      [177164.08, 1],
    ]);
    expect(mirror?.zeilen.find((z) => z.oz === '1.01.0030')?.eps).toEqual([96.8, null, 105.51, 99.7]);
    expect(mirror?.nachlaesse[3]?.prozent).toBe(3);
  }, 60_000);

  it('Nordtor: the Positionsarten as an AVA knows them in the Trockenbau LV (0047)', async () => {
    const report = await loadExample('nordtor', FILES);
    expect(report.hints).toContain(
      'Positionsarten Trockenbau: Ausführungsbeschreibung (3 Verweise), Bedarf ohne GP, Zulage zu 01.0010, Stundenlohn als Bedarf mit GP.',
    );
    const lv = projectFrom(trackContent('trockenbau/lv-erstellung')).positions.filter(
      (p) => !p.flags.isRemoved,
    );
    const kind = (a: string) => lv.filter((p) => (p.kind ?? 'normal') === a);
    const executionDescription = kind('ausfuehrungsbeschreibung');
    expect(executionDescription).toHaveLength(1);
    expect(lv.filter((p) => p.executionAs === executionDescription[0]?.key).map((p) => p.oz.slice(-7))).toEqual([
      '01.0010',
      '01.0020',
      '01.0030',
    ]);
    expect(kind('text')).toHaveLength(0);
    expect(
      kind('bedarf')
        .filter((p) => p.withTotal === false)
        .map((p) => p.oz.slice(-7)),
    ).toEqual(['02.0030']);
    // Stundenlohn is no kind of its own (gbn/12): the demo makes it Bedarf mit GP.
    expect(kind('bedarf').filter((p) => p.withTotal === true).length).toBeGreaterThan(0);
    expect(kind('wahl')).toHaveLength(0);
    const addOn = kind('zulage')[0];
    expect(lv.find((p) => p.key === addOn?.addOnTo)?.oz.slice(-7)).toBe('01.0010');
  }, 60_000);

  it('Sonnenhof: rooms, doors and fixtures for the surface Gewerke, doors as a list', async () => {
    const report = await loadExample('sonnenhof', FILES);
    expect(tradeNames()).toEqual(['Bodenbelag', 'Maler', 'Türen']);
    expect(report.trades.find((g) => g.trade === 'Bodenbelag')?.loaded).toHaveLength(3);
    expect(positionsIn('tueren/lv-erstellung')).toBeGreaterThan(0);
  }, 60_000);

  it('Lindenhof (Fassung 2): one Gewerk, four LVZ, MZU, two priced LV parts, gaps reported, no price invented', async () => {
    const report = await loadExample('lindenhof', FILES);
    expect(report.ok).toBe(true);
    expect(report.missingFiles).toEqual([]);
    expect(tradeNames()).toEqual(['Bodenbelag']);
    const track = useStack.getState().stack?.tracks.find((t) => t.id === 'bodenbelag/lv-erstellung');
    if (!track) throw new Error('keine LV-Erstellung Bodenbelag');
    // Workflow nodes only, in the order of the sketch.
    expect(workflowNodesOf(track).map((n) => n.label)).toEqual([
      'Planung auswerten',
      'Positionen',
      'Mengen',
      'Teil-LV Böden',
      'Teil-LV Türen',
      'Texte',
      'LV zusammenstellen',
      'Ausgabe',
    ]);
    expect(track.workflow.blocks.every((b) => b.definition === 'workflow')).toBe(true);
    // LVZ × 4: the Positionsliste, two parts, the whole; MZU in Mengen with the planner's assignment.
    const lvzs = allBlocks(track.workflow).filter((f) => f.block.definition === 'lv');
    expect(lvzs.map((f) => [f.path[0], f.block.id])).toEqual([
      ['wf-positions', LINDENHOF_IDS.positionList],
      ['wf-part-floors', LINDENHOF_IDS.floors],
      ['wf-part-doors', LINDENHOF_IDS.doors],
      ['wf-lv-assembly', LINDENHOF_IDS.main],
    ]);
    const mzu = allBlocks(track.workflow).find((f) => f.block.definition === 'assign-quantities');
    expect(mzu?.path).toEqual(['wf-quantities']);
    const assignments = mzu?.block.config.assignments as Record<string, string | string[]>;
    expect(Object.values(assignments).map((v) => [v].flat().join(' + ')).sort()).toEqual([
      'flaechen:carpet',
      'flaechen:linoleum',
      'flaechen:linoleum + flaechen:carpet',
      'flaechen:linoleum + flaechen:carpet',
      'flaechen:linoleum + flaechen:carpet',
      'flaechen:woodSkirting',
    ]);
    expect(Object.keys(mzu?.block.config.open as Record<string, string>)).toHaveLength(5);
    expect(report.hints).toContainEqual(
      expect.stringMatching(/^Mengen Bodenbelag: 6 von 11 Positionen .* 6 gerechnete Menge\(n\) ohne Position gemeldet; ohne Menge, mit Grund: .*Stundenlohnarbeiten Helfer: Menge offen — /),
    );
    // The main LV is the project's LV.
    expect(mainLvBlock(track.workflow)?.block.id).toBe(LINDENHOF_IDS.main);
    const lv = projectFrom(track.content).positions.filter((p) => !p.flags.isRemoved);
    const out = useStore.getState().runReport?.outputs.get(`wf-lv-assembly/${LINDENHOF_IDS.main}`)?.lv?.[0] as
      | { positions: { key: string }[] }
      | undefined;
    expect(lv.map((p) => p.key).sort()).toEqual((out?.positions ?? []).map((p) => p.key).sort());
    // Every quantity of the Positionsliste comes from the room list 01, room by room; what no planning
    // document gives stays „fehlt“, with its reason in the calculation path — never 0, never guessed.
    // The cover of the LV names its own Gewerk, not the shared demo's.
    expect(projectFrom(track.content).info.gewerk).toBe('Bodenbelagarbeiten');
    const fromRooms = lv.filter((p) => !p.key.startsWith('list2lv:'));
    expect(Object.fromEntries(fromRooms.map((p) => [p.source.shortText, p.quantityMissing ? 'fehlt' : p.source.quantity]))).toEqual({
      'Belegreife prüfen, CM-Messung': 'fehlt',
      'Untergrund grundieren, Dispersionsvorstrich': 1125.5,
      'Untergrund spachteln, bis 3 mm': 1125.5,
      'Linoleum 2,5 mm, Bahnenware, verschweißt': 468,
      'Teppichboden Bahnenware, Schlingenpol, verklebt': 657.5,
      'Sauberlaufzone Ripsfaser, im Rahmen': 'fehlt',
      'Sockelleiste Holz 60 × 16 mm, weiß lackiert': 437.79,
      'Linoleum-Hohlkehle, h = 100 mm': 'fehlt',
      'Bodenbelag schützen, Abdeckung': 1125.5,
      'Stundenlohnarbeiten Bodenleger': 'fehlt',
      'Stundenlohnarbeiten Helfer': 'fehlt',
    });
    for (const p of fromRooms) {
      if (p.quantityMissing) expect(p.formula, p.oz).toMatch(/^Menge offen: /);
      else {
        expect(p.contributions.every((c) => /^\d\.\d\d$/.test(c.roomId)), p.oz).toBe(true);
        expect(Math.round(p.contributions.reduce((n, c) => n + c.quantity, 0) * 100) / 100, p.oz).toBe(p.source.quantity);
      }
    }
    expect(fromRooms.find((p) => p.source.shortText.startsWith('Untergrund grundieren'))?.contributions).toHaveLength(22);
    // The 41 doors of the IFC model in the threshold positions, each traceable to its door.
    const doors = lv.filter((p) => p.key.startsWith('list2lv:'));
    expect(doors.reduce((n, p) => n + p.source.quantity, 0)).toBe(41);
    expect(doors.flatMap((p) => p.contributions.map((c) => c.roomId)).every((id) => /^T-\d\.\d\d-\d$/.test(id))).toBe(true);
    // Prices: from the price list 08 (the same Kurztext, the same unit) …
    const list = rowsFrom({ name: '08.xlsx', bytes: FILES['lindenhof/08_Preisliste_Bodenbelag_Lindenhof.xlsx'] as Uint8Array });
    const listed = new Map(
      list.filter((r) => (r[3] ?? '').trim() !== '' && /^\d/.test(r[3] ?? '')).map((r) => [`${(r[1] ?? '').trim().toLowerCase()}|${(r[2] ?? '').trim()}`, Number((r[3] ?? '').replace(',', '.'))]),
    );
    const keyOf = (p: (typeof lv)[number]) => `${p.source.shortText.toLowerCase()}|${p.unit}`;
    const fromList = lv.filter((p) => listed.has(keyOf(p)));
    expect(fromList.length).toBeGreaterThan(10);
    for (const p of fromList) expect(p.unitPrice, p.oz).toBe(listed.get(keyOf(p)));
    // … one gap filled from the Kalkulationsansätze 06 by the Schätzpreise in „LV zusammenstellen“ …
    const gapFilled = lv.filter((p) => p.unitPrice !== null && !fromList.includes(p));
    expect(gapFilled.map((p) => [p.source.shortText, p.unitPrice])).toEqual([['Linoleum-Hohlkehle, h = 100 mm', 22]]);
    // … and the gaps stay empty and are said: never 0, never a neighbour's price.
    const open = lv.filter((p) => p.unitPrice === null).map((p) => p.source.shortText);
    expect(open.sort()).toEqual([
      'Anpassungsprofil Betonwerkstein/Linoleum, Edelstahl',
      'Sauberlaufzone Ripsfaser, im Rahmen',
      'Stundenlohnarbeiten Bodenleger',
      'Stundenlohnarbeiten Helfer',
    ]);
    const prices = report.hints.find((h) => h.startsWith('Preise Bodenbelag')) ?? '';
    for (const text of open) expect(prices).toContain(text);
    expect(blockOf(track.workflow, 'preise-lesen')).toBeDefined();
    // KA3.1 (NB5.5): loaded through IN — no retired block (no „LV lesen“), and the room list, the door
    // list and the reference LV are files of the Ablage on plugs wired into their blocks; NE14: the reference
    // LV is Übernehmen's template by the Rolle Vorlage of its plug. A block holds only what no block takes on a
    // wire yet (the price lists, Listen).
    expect(allBlocks(track.workflow).filter((f) => blockById(f.block.definition)?.status === 'retired').map((f) => f.block.id)).toEqual([]);
    const s = useStore.getState();
    const ins = allBlocks(track.workflow).filter((f) => f.block.definition === 'eingang');
    const ablage = ins.flatMap((f) => (s.blockFiles[f.block.id] ?? []).map((d) => d.name)).sort();
    expect(ablage).toEqual(['01_Raumliste_Lindenhof_Stand-2026-10-01.xlsx', '09_Referenz-LV_Bodenbelag_Lindenhof.X82', '11_Tuerliste_Lindenhof_Stand-2026-10-01.xlsx']);
    expect(inFilesInto(track.workflow, 'liste-raeume')).toEqual(['01_Raumliste_Lindenhof_Stand-2026-10-01.xlsx']);
    expect(inFilesInto(track.workflow, 'liste-tueren')).toEqual(['11_Tuerliste_Lindenhof_Stand-2026-10-01.xlsx']);
    expect(inFilesInto(track.workflow, 'uebernehmen-bewerten')).toEqual(['09_Referenz-LV_Bodenbelag_Lindenhof.X82']);
    const roles = ins.flatMap((f) => readPlugs(f.block.config).flatMap((p) => (p.role ? [`${p.source?.file}: ${p.role}`] : [])));
    expect(roles).toEqual(['09_Referenz-LV_Bodenbelag_Lindenhof.X82: vorlage']);
    const held = Object.entries(s.blockFiles)
      .filter(([id, files]) => files.length > 0 && !ins.some((f) => f.block.id === id))
      .map(([id, files]) => `${id}: ${files.map((d) => `${d.name}${d.rolle ? ` (${d.rolle})` : ''}`).join(', ')}`)
      .sort();
    expect(held).toEqual([
      'preise-lesen: 08_Preisliste_Bodenbelag_Lindenhof.xlsx',
      'schaetzpreise-2: 06_Preisansaetze_Lindenhof.xlsx',
      'schaetzpreise: 08_Preisliste_Bodenbelag_Lindenhof.xlsx',
    ]);
  }, 60_000);

  it('says so when a demo’s files are missing', async () => {
    const report = await loadExample('nordtor', {});
    expect(report.ok).toBe(false);
    expect(report.hints[0]).toMatch(/nicht enthalten/);
  });
});

describe('the examples save in the current formats (format step)', () => {
  const ids: ExampleId[] = ['lindenhof', 'kiebitzhang', 'sonnenhof', 'kranhafen', 'weidengrund', 'glashuette', 'nordtor'];
  const oldStackNames = Object.keys(LVPROJEKT3_RENAMES.ProjectStack);
  it.each(ids)('%s: lvstudio/8 without an old field name, one LV-Erstellung per Gewerk, every content in the current gbn version, and it reads back', async (id) => {
    await loadExample(id, FILES);
    const stack = useStack.getState().stack;
    if (!stack) throw new Error(`${id}: kein Stapel`);
    const text = serialize(stack);
    const raw = JSON.parse(text) as Record<string, unknown> & { tracks: { content?: { schemaVersion?: string } }[] };
    expect(raw.format).toBe('lvstudio/9');
    // Since lvprojekt/4: no Gewerk has a workflow of an old LV kind, and none has two LV-Erstellungen.
    expect(stack.tracks.filter((t) => isOldLvKind(t.phase))).toEqual([]);
    for (const g of stack.trades) expect(stack.tracks.filter((t) => t.trade === g.id && t.phase === 'lv-erstellung').length, g.id).toBeLessThanOrEqual(1);
    expect(Object.keys(raw).filter((k) => oldStackNames.includes(k))).toEqual([]);
    for (const t of raw.tracks) if (t.content !== undefined) expect(t.content.schemaVersion).toBe(SCHEMA_VERSION);
    expect(raw.tracks.some((t) => t.content !== undefined)).toBe(true);
    expect(serialize(parse(text))).toBe(text);
  });

  it('Lindenhof as Beta 0.2 wrote it (lvstudio/7, contents gbn/22) does not open, and says why in one sentence (decision 0070)', async () => {
    await loadExample('lindenhof', FILES);
    const current = useStack.getState().stack;
    if (!current) throw new Error('kein Stapel');
    const raw = JSON.parse(serialize(current)) as { format: string; tracks: { id: string; content?: { schemaVersion?: string } }[] };
    raw.format = 'lvstudio/7';
    for (const t of raw.tracks) if (t.content) t.content.schemaVersion = 'gbn/22';
    useStore.getState().newProject();
    const r = useStack.getState().loadStack(JSON.stringify(raw), 'Lindenhof.lvstudio');
    expect(r).toEqual({ ok: false, reason: BETA_02_FORMAT_REFUSAL });
  });

  it('Lindenhof as the version before the Stände wrote it (lvstudio/8, contents gbn/23) does not open, and says why (decision 0071)', async () => {
    await loadExample('lindenhof', FILES);
    const current = useStack.getState().stack;
    if (!current) throw new Error('kein Stapel');
    const raw = JSON.parse(serialize(current)) as { format: string; tracks: { id: string; content?: { schemaVersion?: string } }[] };
    raw.format = 'lvstudio/8';
    for (const t of raw.tracks) if (t.content) t.content.schemaVersion = 'gbn/23';
    useStore.getState().newProject();
    const r = useStack.getState().loadStack(JSON.stringify(raw), 'Lindenhof.lvstudio');
    expect(r).toEqual({ ok: false, reason: STANDS_FORMAT_REFUSAL });
  });
});

describe('a Lindenhof file whose Eingänge and Ausgänge hold kinds, not plugs, opens with plugs', () => {
  type Raw = Record<string, unknown>;
  const ALL = ['list', 'positions', 'lv', 'text', 'findings', 'prices', 'notes', 'register', 'model', 'pdf', 'gaeb', 'termine'];
  /** Every Eingang and Ausgang, wherever it is in the file, as lvprojekt/4 wrote it: a list of kinds, no plugs. */
  const asKinds = (v: unknown, widen: (b: Raw) => boolean): unknown => {
    if (Array.isArray(v)) return v.map((x) => asKinds(x, widen));
    if (typeof v !== 'object' || v === null) return v;
    const o = v as Raw;
    const config = o.config as Raw | undefined;
    if ((o.definition === 'eingang' || o.definition === 'ausgang') && config && Array.isArray(config.plugs)) {
      const { plugs, ...rest } = config;
      const kinds = (plugs as Raw[]).flatMap((p) => (typeof p.kind === 'string' ? [p.kind] : []));
      return { ...o, config: { ...rest, kinds: widen(o) ? ALL : kinds } };
    }
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, asKinds(x, widen)]));
  };

  it('keeps the kinds with a cable, names them from their source, drops the rest, keeps the fingerprints; saves as lvstudio/8', async () => {
    await loadExample('lindenhof', FILES);
    const stack = useStack.getState().stack;
    if (!stack) throw new Error('kein Stapel');
    const now = JSON.parse(serialize(stack)) as Raw & { tracks: Raw[] };
    // The file as lvprojekt/4 wrote it; the Ausgang of „Planung auswerten“ with every kind,
    // as a hand-placed Ausgang had them.
    const before = {
      ...now,
      format: 'lvprojekt/4',
      tracks: asKinds(now.tracks, (b) => b.id === 'ausgang'),
    };
    // A file of lvprojekt/4 itself is refused since lvstudio/7 (KA2) …
    expect(() => parse(JSON.stringify(before))).toThrow(OLDER_FORMAT_REFUSAL);
    // … the plugs still come from kinds on reading every file (`plugsFromKinds` in `validate`).
    const text = JSON.stringify({ ...before, format: 'lvstudio/9' });
    expect(text).not.toContain('"plugs"');
    const read = parse(text);
    expect(read.format).toBe('lvstudio/9');
    const lv = read.tracks.find((t) => t.phase === 'lv-erstellung');
    if (!lv) throw new Error('keine LV-Erstellung');
    const at = (node: string, id: string) => {
      const n = lv.workflow.blocks.find((b) => b.id === node);
      const inside = n?.config.workflow as { blocks: { id: string; config: Raw }[] } | undefined;
      return inside?.blocks.find((b) => b.id === id)?.config;
    };
    // Planung auswerten: of every kind only Liste has a cable.
    expect(at('wf-planning', 'ausgang')).toEqual({ plugs: [{ kind: 'list' }] });
    // A plug fed by a port with its own name keeps the kind name.
    const named = JSON.stringify(lv.workflow);
    expect(named).not.toContain('"name":"LV mit Preisen"');
    expect(named).not.toContain('"kinds"');
    // Same runs: the fingerprints do not see the plugs, so confirmed Prüfpunkte stay confirmed.
    const original = stack.tracks.find((t) => t.phase === 'lv-erstellung');
    if (!original) throw new Error('keine LV-Erstellung');
    expect(blockFingerprints(lv.workflow)).toEqual(blockFingerprints(original.workflow));
    // Saved again it is a .lvstudio of lvstudio/8, and reads back the same.
    expect(JSON.parse(serialize(read)).format).toBe('lvstudio/9');
    expect(parse(serialize(read))).toEqual(read);
  });
});

describe('Lindenhof saved and opened again keeps its Schätzpreise proposals', () => {
  it('the SCH page lists the proposals before any run, the confirmations beside them hold', async () => {
    await loadExample('lindenhof', FILES);
    const track = useStack.getState().stack?.tracks.find((t) => t.id === 'bodenbelag/lv-erstellung');
    const sch = track ? allBlocks(track.workflow).find((f) => f.block.id === LINDENHOF_IDS.floorPrices) : undefined;
    if (!track || !sch) throw new Error('keine Schätzpreise Böden');
    const rid = reportId(sch.path, sch.block.id);
    useStack.getState().openTrack(track.id);
    const ran = estimatedPricesOf(useStore.getState(), rid);
    expect(ran?.vorschlaege.length).toBeGreaterThan(0);
    const first = ran?.vorschlaege.find((v) => v.vorschlag !== null)?.positionKey ?? '';
    expect(confirmEstimatedPrices(rid, [first])).toBe(1);
    const text = useStack.getState().saveStack();
    expect(useStack.getState().loadStack(text, 'lindenhof.lvstudio').ok).toBe(true);
    useStack.getState().openTrack(track.id);
    const s = useStore.getState();
    // Opened again: no run yet, still the same proposals and the fan-out, the confirmation holds.
    expect(estimatedPricesOf({ ...s, runReport: null, moduleResults: { ...s.moduleResults, schaetzpreise: [] } }, rid)?.vorschlaege).toEqual(ran?.vorschlaege);
    const opened = estimatedPricesOf({ ...s, runReport: null }, rid);
    expect(opened?.auffaecherung).toEqual(ran?.auffaecherung);
    expect(estimateRows(s.workflow, opened).find((r) => r.positionKey === first)?.state).toBe('confirmed');
    // The same object each time: a store selector stays stable.
    expect(estimatedPricesOf({ ...s, runReport: null }, rid)).toBe(opened);
  }, 60_000);
});

describe('the examples have Stände, and their checksums make no block „veraltet“', () => {
  it('Lindenhof: Stände with checksums in the Spuren; no node is stale after loading, nor after saving and opening again', async () => {
    await loadExample('lindenhof', FILES);
    const stack = useStack.getState().stack;
    if (!stack) throw new Error('kein Stapel');
    // Every Spur's last run as the Fahrplan keeps it: nothing out of date.
    const stale = (tracks: typeof stack.tracks) =>
      tracks.flatMap((t) => Object.entries(t.lastRun?.nodes ?? {}).filter(([, n]) => n.state === 'veraltet').map(([id]) => `${t.id}: ${id}`));
    expect(stale(stack.tracks)).toEqual([]);
    expect(runMarksNow().changed.size).toBe(0);
    const stands = stack.tracks.flatMap((t) => (t.content === undefined ? [] : projectFrom(t.content).stands));
    expect(stands.length).toBeGreaterThan(0);
    expect(stands.filter((x) => x.checksum).length).toBeGreaterThan(0);
    // KA3.1: the room list is loaded at IN, so its Stand is the IN's file.
    expect(stands.some((x) => x.source.kind === 'bausteindatei' && x.source.block === 'eingang-6' && x.source.file?.startsWith('01_Raumliste') && x.checksum)).toBe(true);
    // Saved and opened again: the Stände come back, and nothing is stale.
    const text = useStack.getState().saveStack();
    expect(useStack.getState().loadStack(text, 'lindenhof.lvstudio').ok).toBe(true);
    const again = useStack.getState().stack;
    if (!again) throw new Error('kein Stapel');
    expect(again.tracks.flatMap((t) => (t.content === undefined ? [] : projectFrom(t.content).stands))).toEqual(stands);
    expect(stale(again.tracks)).toEqual([]);
    const lv = again.tracks.find((t) => t.phase === 'lv-erstellung');
    if (!lv) throw new Error('keine LV-Erstellung');
    useStack.getState().openTrack(lv.id);
    expect(runMarksNow().changed.size).toBe(0);
    await useStore.getState().generateLv();
    expect(runMarksNow().changed.size).toBe(0);
  }, 90_000);
});
